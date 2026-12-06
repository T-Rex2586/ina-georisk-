"""Agregasi Open-Meteo hourly menjadi daily per provinsi."""

from __future__ import annotations

import logging
from pathlib import Path
from typing import Any

import pandas as pd

from src.shared.io import ensure_dir, utc_now_iso, write_json

LOGGER = logging.getLogger("openmeteo_daily")


def _prepare(raw: pd.DataFrame) -> pd.DataFrame:
    frame = raw.copy()
    frame["timestamp_utc"] = pd.to_datetime(frame["timestamp_utc"], errors="coerce")
    frame = frame[frame["timestamp_utc"].notna()].copy()
    frame["date"] = frame["timestamp_utc"].dt.normalize()
    return frame


def build_weather_daily(raw: pd.DataFrame, *, output_dir: Path) -> dict[str, Any]:
    frame = _prepare(raw)
    grouped = (
        frame.groupby(["province", "date"], as_index=False)
        .agg(
            temp_max=("temperature_2m", "max"),
            temp_min=("temperature_2m", "min"),
            temp_mean=("temperature_2m", "mean"),
            rh_min=("relative_humidity_2m", "min"),
            rh_mean=("relative_humidity_2m", "mean"),
            precip_sum=("precipitation", "sum"),
            wind_speed_max=("wind_speed_10m", "max"),
            wind_direction_mean=("wind_direction_10m", "mean"),
            pressure_mean=("surface_pressure", "mean"),
            weather_hours=("temperature_2m", "size"),
        )
        .sort_values(["province", "date"])
        .reset_index(drop=True)
    )
    grouped["weather_complete"] = grouped["weather_hours"] >= 20
    output = ensure_dir(Path(output_dir))
    path = output / "weather_daily.parquet"
    grouped.to_parquet(path, index=False, engine="pyarrow")
    manifest = {
        "generated_at": utc_now_iso(),
        "source": "Open-Meteo Weather hourly",
        "rows": int(len(grouped)),
        "provinces": int(grouped["province"].nunique()),
        "date_range": {
            "start": str(grouped["date"].min().date()),
            "end": str(grouped["date"].max().date()),
        },
        "complete_rate": round(float(grouped["weather_complete"].mean()), 4),
        "hours": grouped["weather_hours"].describe().round(1).to_dict(),
        "output": str(path),
    }
    write_json(output / "manifest.json", manifest)
    LOGGER.info(
        "Weather daily: %d baris, %d provinsi, complete %.1f%%",
        manifest["rows"],
        manifest["provinces"],
        manifest["complete_rate"] * 100,
    )
    return manifest


def build_air_quality_daily(raw: pd.DataFrame, *, output_dir: Path) -> dict[str, Any]:
    frame = _prepare(raw)
    grouped = (
        frame.groupby(["province", "date"], as_index=False)
        .agg(
            pm25_mean=("pm2_5", "mean"),
            pm25_max=("pm2_5", "max"),
            pm10_mean=("pm10", "mean"),
            pm10_max=("pm10", "max"),
            co_mean=("carbon_monoxide", "mean"),
            us_aqi_max=("us_aqi", "max"),
            aq_hours=("pm2_5", "size"),
        )
        .sort_values(["province", "date"])
        .reset_index(drop=True)
    )
    grouped["aq_complete"] = grouped["aq_hours"] >= 20
    output = ensure_dir(Path(output_dir))
    path = output / "air_quality_daily.parquet"
    grouped.to_parquet(path, index=False, engine="pyarrow")
    manifest = {
        "generated_at": utc_now_iso(),
        "source": "Open-Meteo Air Quality hourly",
        "rows": int(len(grouped)),
        "provinces": int(grouped["province"].nunique()),
        "date_range": {
            "start": str(grouped["date"].min().date()),
            "end": str(grouped["date"].max().date()),
        },
        "complete_rate": round(float(grouped["aq_complete"].mean()), 4),
        "hours": grouped["aq_hours"].describe().round(1).to_dict(),
        "output": str(path),
    }
    write_json(output / "manifest.json", manifest)
    LOGGER.info(
        "AQ daily: %d baris, %d provinsi, complete %.1f%%",
        manifest["rows"],
        manifest["provinces"],
        manifest["complete_rate"] * 100,
    )
    return manifest
