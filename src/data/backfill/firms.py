"""Penarikan histori hotspot NASA FIRMS untuk backfill bronze.

Catatan penting hasil preflight 2026-12-01:
    `/api/data_availability/csv/{key}/{sensor}` mengembalikan RENTANG
    (`data_id,min_date,max_date`), bukan status per tanggal. Contoh nyata:
    MODIS_SP  = 2000-11-01 .. 2026-08-31
    MODIS_NRT = 2026-09-01 .. 2026-11-30
Satu sensor tidak pernah menutup seluruh rentang, jadi backfill memakai
beberapa segmen sensor yang saling melengkapi tanpa tumpang tindih.
"""

from __future__ import annotations

import time
from dataclasses import dataclass
from datetime import date, timedelta
from io import StringIO
from typing import Any

import pandas as pd
import requests

from src.shared.http import build_session, get_with_retry

FIRMS_BASE = "https://firms.modaps.eosdis.nasa.gov/api"

DEFAULT_SENSORS = (
    "MODIS_SP",
    "VIIRS_SNPP_SP",
    "VIIRS_NOAA20_SP",
    "MODIS_NRT",
    "VIIRS_SNPP_NRT",
    "VIIRS_NOAA20_NRT",
    "VIIRS_NOAA21_NRT",
)

HOTSPOT_COLUMNS = (
    "sensor",
    "latitude",
    "longitude",
    "brightness",
    "acq_date",
    "acq_time",
    "satellite",
    "instrument",
    "confidence",
    "frp",
    "daynight",
)


@dataclass(frozen=True)
class AvailabilitySpan:
    sensor: str
    start: date
    end: date


@dataclass(frozen=True)
class Segment:
    sensor: str
    start: date
    end: date

    @property
    def days(self) -> int:
        return (self.end - self.start).days + 1


@dataclass(frozen=True)
class CoveragePlan:
    segments: tuple[Segment, ...]
    gaps: tuple[tuple[date, date], ...]
    start: date
    end: date

    @property
    def total_days(self) -> int:
        return (self.end - self.start).days + 1

    @property
    def covered_days(self) -> int:
        return sum(segment.days for segment in self.segments)

    @property
    def coverage(self) -> float:
        return self.covered_days / self.total_days if self.total_days else 0.0

    @property
    def exact(self) -> bool:
        return not self.gaps and bool(self.segments)


def _truthy(value: Any) -> bool:
    return str(value).strip().lower() in {"true", "1", "yes", "y", "t"}


def parse_availability(text: str, sensor: str) -> list[AvailabilitySpan]:
    """Parse dua format respons FIRMS: rentang (`min_date,max_date`) atau per tanggal."""
    if not text.strip():
        return []

    frame = pd.read_csv(StringIO(text))
    frame.columns = [str(column).strip().lower() for column in frame.columns]

    if {"min_date", "max_date"}.issubset(frame.columns):
        spans: list[AvailabilitySpan] = []
        for record in frame.to_dict("records"):
            start = pd.to_datetime(record.get("min_date"), errors="coerce")
            end = pd.to_datetime(record.get("max_date"), errors="coerce")
            if pd.isna(start) or pd.isna(end):
                continue
            spans.append(AvailabilitySpan(sensor=sensor, start=start.date(), end=end.date()))
        return spans

    if "date" in frame.columns:
        available = []
        for record in frame.to_dict("records"):
            if not (_truthy(record.get("sp", False)) or _truthy(record.get("nrt", False))):
                continue
            day = pd.to_datetime(record.get("date"), errors="coerce")
            if not pd.isna(day):
                available.append(day.date())
        return _merge_days(sensor, sorted(set(available)))

    raise ValueError(f"Format availability FIRMS tidak dikenali untuk {sensor}")


def _merge_days(sensor: str, days: list[date]) -> list[AvailabilitySpan]:
    if not days:
        return []
    spans: list[AvailabilitySpan] = []
    start = previous = days[0]
    for day in days[1:]:
        if day == previous + timedelta(days=1):
            previous = day
            continue
        spans.append(AvailabilitySpan(sensor=sensor, start=start, end=previous))
        start = previous = day
    spans.append(AvailabilitySpan(sensor=sensor, start=start, end=previous))
    return spans


def fetch_availability(
    sensor: str,
    map_key: str,
    *,
    session: requests.Session | None = None,
    timeout: int = 60,
) -> list[AvailabilitySpan]:
    owns = session is None
    session = session or build_session()
    try:
        url = f"{FIRMS_BASE}/data_availability/csv/{map_key}/{sensor}"
        response = get_with_retry(session, url, timeout=timeout)
    finally:
        if owns:
            session.close()
    return parse_availability(response.text, sensor)


def plan_coverage(
    spans: list[AvailabilitySpan],
    start: date,
    end: date,
    *,
    preference: tuple[str, ...] | None = None,
) -> CoveragePlan:
    """Pilih segmen sensor yang menutup [start, end] tanpa tumpang tindih.

    Greedy: pada posisi cursor, pilih span yang mulai <= cursor dan berakhir paling jauh.
    Bila beberapa span berakhir sama, urutan `preference` (mis. dari config) menentukan.
    Lekukan (gap) dicatat agar CLI bisa memperingatkan.
    """
    order = preference or ()

    def rank(sensor: str) -> int:
        return order.index(sensor) if sensor in order else len(order)

    clipped: list[Segment] = []
    for span in spans:
        left = max(span.start, start)
        right = min(span.end, end)
        if left <= right:
            clipped.append(Segment(sensor=span.sensor, start=left, end=right))

    clipped.sort(key=lambda item: (item.start, -item.days, rank(item.sensor)))

    segments: list[Segment] = []
    gaps: list[tuple[date, date]] = []
    cursor = start

    while cursor <= end:
        candidates = [item for item in clipped if item.start <= cursor <= item.end]
        if not candidates:
            next_start = min((item.start for item in clipped if item.start > cursor), default=None)
            gap_end = (next_start - timedelta(days=1)) if next_start else end
            gaps.append((cursor, gap_end))
            if next_start is None:
                break
            cursor = next_start
            continue

        best = max(candidates, key=lambda item: (item.end, -rank(item.sensor)))
        segments.append(best)
        cursor = best.end + timedelta(days=1)

    return CoveragePlan(segments=tuple(segments), gaps=tuple(gaps), start=start, end=end)


def build_coverage_plan(
    start: date,
    end: date,
    *,
    map_key: str,
    candidates: tuple[str, ...] = DEFAULT_SENSORS,
    session: requests.Session | None = None,
) -> CoveragePlan:
    """Ambil availability semua kandidat lalu susun rencana segmen."""
    owns = session is None
    session = session or build_session()
    spans: list[AvailabilitySpan] = []
    try:
        for sensor in candidates:
            try:
                spans.extend(fetch_availability(sensor, map_key, session=session))
            except (RuntimeError, ValueError):
                continue
    finally:
        if owns:
            session.close()
    return plan_coverage(spans, start, end, preference=candidates)


def _numeric(frame: pd.DataFrame, column: str) -> pd.Series:
    if column in frame.columns:
        return pd.to_numeric(frame[column], errors="coerce")
    return pd.Series(pd.NA, index=frame.index, dtype="float64")


def parse_hotspots_csv(text: str, sensor: str) -> pd.DataFrame:
    """Parse CSV area FIRMS. Header-only berarti tidak ada hotspot (bukan error)."""
    if not text.strip():
        return pd.DataFrame(columns=HOTSPOT_COLUMNS)

    try:
        frame = pd.read_csv(StringIO(text))
    except pd.errors.EmptyDataError:
        return pd.DataFrame(columns=HOTSPOT_COLUMNS)

    if "latitude" not in frame.columns or "longitude" not in frame.columns:
        return pd.DataFrame(columns=HOTSPOT_COLUMNS)

    frame = frame.copy()
    frame["sensor"] = sensor
    # VIIRS memakai kolom `bright_ti4`, MODIS memakai `brightness`.
    if "brightness" not in frame.columns and "bright_ti4" in frame.columns:
        frame["brightness"] = frame["bright_ti4"]
    frame["latitude"] = _numeric(frame, "latitude")
    frame["longitude"] = _numeric(frame, "longitude")
    frame["brightness"] = _numeric(frame, "brightness")
    frame["frp"] = _numeric(frame, "frp")
    frame["acq_time"] = _numeric(frame, "acq_time")
    # MODIS: persen (66). VIIRS: kategori (n/l/h) -> jadi null, tetap nullable.
    frame["confidence"] = _numeric(frame, "confidence")
    frame["acq_date"] = pd.to_datetime(frame.get("acq_date"), errors="coerce").dt.strftime(
        "%Y-%m-%d"
    )

    frame = frame.dropna(subset=["latitude", "longitude", "acq_date"])
    # Buang kolom tambahan dari FIRMS (scan, track, version, type, ...).
    return frame.reindex(columns=list(HOTSPOT_COLUMNS))


def _windows(start: date, end: date, days: int) -> list[tuple[date, date]]:
    windows: list[tuple[date, date]] = []
    cursor = start
    while cursor <= end:
        window_end = min(end, cursor + timedelta(days=days - 1))
        windows.append((cursor, window_end))
        cursor = window_end + timedelta(days=1)
    return windows


def fetch_hotspots(
    sensor: str,
    bbox: str,
    start: date,
    end: date,
    *,
    map_key: str,
    ingested_at: pd.Timestamp | str,
    window_days: int = 5,
    pause_seconds: float = 1.0,
    session: requests.Session | None = None,
) -> pd.DataFrame:
    """Tarik hotspot per jendela 5 hari. `ingested_at` ditambahkan di kolom akhir."""
    stamp = pd.Timestamp(ingested_at)
    if stamp.tzinfo is None:
        stamp = stamp.tz_localize("UTC")

    owns = session is None
    session = session or build_session()
    frames: list[pd.DataFrame] = []
    windows = _windows(start, end, window_days)
    try:
        for index, (window_start, _window_end) in enumerate(windows):
            url = (
                f"{FIRMS_BASE}/area/csv/{map_key}/{sensor}/{bbox}/"
                f"{window_days}/{window_start.isoformat()}"
            )
            response = get_with_retry(session, url)
            frame = parse_hotspots_csv(response.text, sensor)
            if not frame.empty:
                frames.append(frame)
            if pause_seconds and index < len(windows) - 1:
                time.sleep(pause_seconds)
    finally:
        if owns:
            session.close()

    columns = list(HOTSPOT_COLUMNS)
    if not frames:
        empty = pd.DataFrame(columns=[*columns, "ingested_at_utc"])
        empty["ingested_at_utc"] = pd.Series(dtype="datetime64[ns, UTC]")
        return empty

    return combine_hotspots(frames, stamp)


def combine_hotspots(frames: list[pd.DataFrame], ingested_at: pd.Timestamp | str) -> pd.DataFrame:
    """Gabung beberapa segmen sensor lalu deduplikasi berdasarkan titik & waktu."""
    stamp = pd.Timestamp(ingested_at)
    if stamp.tzinfo is None:
        stamp = stamp.tz_localize("UTC")

    non_empty = [frame for frame in frames if frame is not None and not frame.empty]
    if not non_empty:
        empty = pd.DataFrame(columns=[*HOTSPOT_COLUMNS, "ingested_at_utc"])
        empty["ingested_at_utc"] = pd.Series(dtype="datetime64[ns, UTC]")
        return empty

    combined = pd.concat(non_empty, ignore_index=True)
    combined["ingested_at_utc"] = stamp
    combined = combined.drop_duplicates(
        subset=["sensor", "latitude", "longitude", "acq_date", "acq_time"], keep="last"
    )
    return combined.sort_values(
        ["acq_date", "acq_time", "latitude"], na_position="last"
    ).reset_index(drop=True)
