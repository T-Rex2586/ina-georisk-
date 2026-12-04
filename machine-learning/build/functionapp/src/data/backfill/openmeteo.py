"""Penarikan data Open-Meteo (kualitas udara dan cuaca) untuk backfill."""

from __future__ import annotations

from collections.abc import Iterable, Sequence
from datetime import date, timedelta
from typing import Any

import pandas as pd
import requests

from src.shared.configs import City
from src.shared.http import build_session, get_with_retry

AIR_QUALITY_URL = "https://air-quality-api.open-meteo.com/v1/air-quality"
WEATHER_ARCHIVE_URL = "https://archive-api.open-meteo.com/v1/archive"
WEATHER_FORECAST_URL = "https://api.open-meteo.com/v1/forecast"

AIR_QUALITY_VARIABLES = (
    "pm10",
    "pm2_5",
    "carbon_monoxide",
    "nitrogen_dioxide",
    "sulphur_dioxide",
    "ozone",
    "us_aqi",
)

WEATHER_VARIABLES = (
    "temperature_2m",
    "relative_humidity_2m",
    "precipitation",
    "wind_speed_10m",
    "wind_direction_10m",
    "surface_pressure",
)

MAX_CHUNK_DAYS = 31


def month_chunks(start: date, end: date) -> list[tuple[date, date]]:
    """Pecah rentang per bulan kalender (chunk terakhir dipotong di `end`)."""
    chunks: list[tuple[date, date]] = []
    cursor = start
    while cursor <= end:
        if cursor.month == 12:
            next_month = date(cursor.year + 1, 1, 1)
        else:
            next_month = date(cursor.year, cursor.month + 1, 1)
        chunk_end = min(end, next_month - timedelta(days=1))
        chunks.append((cursor, chunk_end))
        cursor = chunk_end + timedelta(days=1)
    return chunks


def _payload_list(payload: Any) -> list[dict[str, Any]]:
    if isinstance(payload, dict):
        return [payload]
    if isinstance(payload, list):
        return payload
    raise ValueError("Respons Open-Meteo bukan objek/list")


def _series_to_frame(
    item: dict[str, Any],
    city: City,
    variables: Sequence[str],
    ingested_at: pd.Timestamp,
) -> pd.DataFrame:
    hourly = item.get("hourly") or {}
    times = hourly.get("time") or []
    if not times:
        raise ValueError(f"Respons Open-Meteo kosong untuk {city.name}")

    frame = pd.DataFrame({"timestamp_utc": pd.to_datetime(times, utc=True, errors="coerce")})
    for variable in variables:
        values = hourly.get(variable)
        if values is None:
            values = [None] * len(times)
        frame[variable] = pd.to_numeric(pd.Series(values), errors="coerce")

    frame.insert(0, "location", city.name)
    frame.insert(1, "province", city.province)
    # Koordinat yang disimpan adalah koordinat yang dikembalikan API (grid model),
    # bukan koordinat permintaan. Ini menjaga konsistensi dengan bronze existing.
    frame.insert(2, "latitude", float(item.get("latitude", city.lat)))
    frame.insert(3, "longitude", float(item.get("longitude", city.lon)))
    frame["ingested_at_utc"] = ingested_at
    return frame


def _request_range(
    session: requests.Session,
    url: str,
    variables: Sequence[str],
    cities: Sequence[City],
    start: date,
    end: date,
    ingested_at: pd.Timestamp,
    *,
    timeout: int = 60,
) -> pd.DataFrame:
    if (end - start).days + 1 > MAX_CHUNK_DAYS:
        raise ValueError("Rentang chunk melebihi batas")

    params = {
        "latitude": ",".join(str(city.lat) for city in cities),
        "longitude": ",".join(str(city.lon) for city in cities),
        "hourly": ",".join(variables),
        "start_date": start.isoformat(),
        "end_date": end.isoformat(),
        "timezone": "UTC",
    }
    response = get_with_retry(session, url, params=params, timeout=timeout)
    try:
        raw_payload = response.json()
    except ValueError as error:
        body = (response.text or "").strip().replace("\n", " ")[:160]
        raise ValueError(f"Respons bukan JSON: {body!r}") from error
    payload = _payload_list(raw_payload)

    if len(payload) != len(cities):
        raise ValueError(f"Jumlah lokasi respons ({len(payload)}) != jumlah kota ({len(cities)})")

    frames = [
        _series_to_frame(item, city, variables, ingested_at)
        for city, item in zip(cities, payload, strict=True)
    ]
    return pd.concat(frames, ignore_index=True)


def fetch_range(
    url: str,
    variables: Sequence[str],
    cities: Sequence[City],
    start: date,
    end: date,
    ingested_at: pd.Timestamp | str,
    *,
    chunk_days: int | None = None,
    session: requests.Session | None = None,
) -> pd.DataFrame:
    """Tarik data per bulan; bila gagal (400), ulangi dengan chunk lebih kecil."""
    owns_session = session is None
    session = session or build_session()
    stamp = pd.Timestamp(ingested_at)
    if stamp.tzinfo is None:
        stamp = stamp.tz_localize("UTC")

    chunks = (
        month_chunks(start, end) if chunk_days is None else _fixed_chunks(start, end, chunk_days)
    )
    frames: list[pd.DataFrame] = []

    try:
        for chunk_start, chunk_end in chunks:
            try:
                frames.append(
                    _request_range(session, url, variables, cities, chunk_start, chunk_end, stamp)
                )
            except (requests.HTTPError, RuntimeError, ValueError):
                if (chunk_end - chunk_start).days < 1:
                    raise
                # Pecah chunk menjadi harian lalu ulangi.
                for day in _daily(chunk_start, chunk_end):
                    frames.append(_request_range(session, url, variables, cities, day, day, stamp))
    finally:
        if owns_session:
            session.close()

    frame = pd.concat(frames, ignore_index=True)
    frame = frame.drop_duplicates(subset=["location", "timestamp_utc"], keep="last")
    frame = frame[(frame["timestamp_utc"] >= pd.Timestamp(start, tz="UTC"))]
    frame = frame[frame["timestamp_utc"] < pd.Timestamp(end + timedelta(days=1), tz="UTC")]
    return frame.sort_values(["location", "timestamp_utc"]).reset_index(drop=True)


def _daily(start: date, end: date) -> Iterable[date]:
    cursor = start
    while cursor <= end:
        yield cursor
        cursor += timedelta(days=1)


def _fixed_chunks(start: date, end: date, days: int) -> list[tuple[date, date]]:
    chunks: list[tuple[date, date]] = []
    cursor = start
    while cursor <= end:
        chunk_end = min(end, cursor + timedelta(days=days - 1))
        chunks.append((cursor, chunk_end))
        cursor = chunk_end + timedelta(days=1)
    return chunks


def fetch_air_quality(
    cities: Sequence[City],
    start: date,
    end: date,
    ingested_at: pd.Timestamp | str,
    *,
    url: str = AIR_QUALITY_URL,
    variables: Sequence[str] = AIR_QUALITY_VARIABLES,
    session: requests.Session | None = None,
) -> pd.DataFrame:
    return fetch_range(url, variables, cities, start, end, ingested_at, session=session)


def fetch_weather_archive(
    cities: Sequence[City],
    start: date,
    end: date,
    ingested_at: pd.Timestamp | str,
    *,
    url: str = WEATHER_ARCHIVE_URL,
    variables: Sequence[str] = WEATHER_VARIABLES,
    session: requests.Session | None = None,
) -> pd.DataFrame:
    return fetch_range(url, variables, cities, start, end, ingested_at, session=session)


def fetch_weather_recent(
    cities: Sequence[City],
    start: date,
    end: date,
    ingested_at: pd.Timestamp | str,
    *,
    url: str = WEATHER_FORECAST_URL,
    variables: Sequence[str] = WEATHER_VARIABLES,
    session: requests.Session | None = None,
) -> pd.DataFrame:
    """Ambil hari-hari terakhir lewat endpoint forecast (`past_days`)."""
    owns_session = session is None
    session = session or build_session()
    try:
        today = date.today()
        needed = (today - start).days + 1
        if needed > 92:
            raise ValueError(
                f"Jendela forecast {needed} hari melebihi batas 92; "
                "geser batas arsip weather lebih dekat."
            )
        past_days = max(needed, 1)
        past_days = min(past_days, 92)
        params = {
            "latitude": ",".join(str(city.lat) for city in cities),
            "longitude": ",".join(str(city.lon) for city in cities),
            "hourly": ",".join(variables),
            "past_days": past_days,
            "forecast_days": 1,
            "timezone": "UTC",
        }
        response = get_with_retry(session, url, params=params)
        payload = _payload_list(response.json())
        if len(payload) != len(cities):
            raise ValueError("Jumlah lokasi respons forecast tidak sesuai")

        stamp = pd.Timestamp(ingested_at)
        if stamp.tzinfo is None:
            stamp = stamp.tz_localize("UTC")
        frames = [
            _series_to_frame(item, city, variables, stamp)
            for city, item in zip(cities, payload, strict=True)
        ]
    finally:
        if owns_session:
            session.close()

    frame = pd.concat(frames, ignore_index=True)
    frame = frame[frame["timestamp_utc"] >= pd.Timestamp(start, tz="UTC")]
    frame = frame[frame["timestamp_utc"] < pd.Timestamp(end + timedelta(days=1), tz="UTC")]
    return frame.sort_values(["location", "timestamp_utc"]).reset_index(drop=True)
