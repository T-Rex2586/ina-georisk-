"""Pembentukan gold lokal: ml_georisk_features (per provinsi per hari).

Mengikuti logika `silver_to_gold` di Synapse. Satu implementasi dipakai lokal
dan nanti di Azure ML (retraining).
"""

from __future__ import annotations

import logging
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

from src.shared.io import ensure_dir, utc_now_iso, write_json

LOGGER = logging.getLogger("gold")

EARTH_RADIUS_KM = 6371.0
FINAL_COLUMNS = (
    "location",
    "date",
    "province",
    "latitude",
    "longitude",
    "temp_mean",
    "temp_max",
    "humidity_mean",
    "humidity_min",
    "precip_sum",
    "wind_speed_mean",
    "wind_speed_max",
    "wind_direction_mean",
    "pressure_mean",
    "pm2_5_mean",
    "pm2_5_max",
    "pm10_mean",
    "co_mean",
    "us_aqi_max",
    "is_dry_day",
    "hotspot_count_50km",
    "frp_sum_50km",
    "brightness_max_50km",
    "mcd_burned_scar_tiles_count",
    "mcd_latest_tile_date",
    "hotspot_lag_1d",
    "hotspot_lag_3d",
    "frp_lag_1d",
    "dry_days_3d",
    "pm2_5_3d_avg",
    "has_hotspot_today",
    "target_hotspot_count_next_day",
    "target_fire_risk_next_day",
    "day_of_year",
)

DEFAULTS: dict[str, Any] = {
    "table_name": "ml_georisk_features",
    "hotspot_radius_km": 50.0,
    "dry_day_precip_mm": 1.0,
    "lags": [1, 3],
    "rolling_days": 3,
}


def load_config(path: Path | None = None) -> dict[str, Any]:
    import yaml

    from src.shared.config import REPO_ROOT

    target = Path(path) if path is not None else REPO_ROOT / "configs" / "gold.yaml"
    if not target.is_file():
        return dict(DEFAULTS)
    with target.open(encoding="utf-8") as handle:
        payload = yaml.safe_load(handle) or {}
    return {**DEFAULTS, **payload}


def haversine_km(
    lat: np.ndarray, lon: np.ndarray, point_lat: float, point_lon: float
) -> np.ndarray:
    dlat = np.radians(lat - point_lat)
    dlon = np.radians(lon - point_lon)
    a = (
        np.sin(dlat / 2.0) ** 2
        + np.cos(np.radians(point_lat)) * np.cos(np.radians(lat)) * np.sin(dlon / 2.0) ** 2
    )
    return EARTH_RADIUS_KM * 2.0 * np.arcsin(np.sqrt(np.minimum(1.0, a)))


def read_silver(silver_root: Path) -> dict[str, pd.DataFrame]:
    data: dict[str, pd.DataFrame] = {}
    for source in ("air_quality", "weather", "firms", "mcd_burned_scar"):
        path = Path(silver_root) / source
        if not path.is_dir():
            raise FileNotFoundError(f"Silver {source} tidak ditemukan: {path}")
        data[source] = pd.read_parquet(path, engine="pyarrow")
    return data


def daily_environment(
    air_quality: pd.DataFrame, weather: pd.DataFrame, dry_day_precip_mm: float
) -> pd.DataFrame:
    aq = air_quality[
        [
            "location",
            "province",
            "latitude",
            "longitude",
            "timestamp_utc",
            "pm2_5",
            "pm10",
            "carbon_monoxide",
            "us_aqi",
        ]
    ]
    wx = weather[
        [
            "location",
            "timestamp_utc",
            "temperature_2m",
            "relative_humidity_2m",
            "precipitation",
            "wind_speed_10m",
            "wind_direction_10m",
            "surface_pressure",
        ]
    ]

    hourly = aq.merge(wx, on=["location", "timestamp_utc"], how="left")
    hourly["date"] = hourly["timestamp_utc"].dt.date

    daily = (
        hourly.groupby(["location", "province", "latitude", "longitude", "date"], sort=True)
        .agg(
            temp_mean=("temperature_2m", "mean"),
            temp_max=("temperature_2m", "max"),
            humidity_mean=("relative_humidity_2m", "mean"),
            humidity_min=("relative_humidity_2m", "min"),
            precip_sum=("precipitation", "sum"),
            wind_speed_mean=("wind_speed_10m", "mean"),
            wind_speed_max=("wind_speed_10m", "max"),
            wind_direction_mean=("wind_direction_10m", "mean"),
            pressure_mean=("surface_pressure", "mean"),
            pm2_5_mean=("pm2_5", "mean"),
            pm2_5_max=("pm2_5", "max"),
            pm10_mean=("pm10", "mean"),
            co_mean=("carbon_monoxide", "mean"),
            us_aqi_max=("us_aqi", "max"),
        )
        .reset_index()
    )
    daily["is_dry_day"] = (daily["precip_sum"] < dry_day_precip_mm).astype(int)
    daily["pm2_5_mean"] = daily["pm2_5_mean"].astype("float64")
    return daily


def locations_frame(daily: pd.DataFrame) -> pd.DataFrame:
    return daily[["location", "province", "latitude", "longitude"]].drop_duplicates(
        subset=["location"]
    )


def hotspot_daily(firms: pd.DataFrame, locations: pd.DataFrame, radius_km: float) -> pd.DataFrame:
    dates = firms["acq_date"].dt.date.to_numpy()
    lat = firms["latitude"].to_numpy(dtype=float)
    lon = firms["longitude"].to_numpy(dtype=float)
    frp = firms["frp"].to_numpy(dtype=float)
    brightness = firms["brightness"].to_numpy(dtype=float)

    rows: list[pd.DataFrame] = []
    for location in locations.itertuples(index=False):
        near = haversine_km(lat, lon, location.latitude, location.longitude) <= radius_km
        if not near.any():
            continue
        subset = pd.DataFrame(
            {
                "date": dates[near],
                "frp": frp[near],
                "brightness": brightness[near],
            }
        )
        grouped = (
            subset.groupby("date", sort=True)
            .agg(
                hotspot_count_50km=("frp", "size"),
                frp_sum_50km=("frp", "sum"),
                brightness_max_50km=("brightness", "max"),
            )
            .reset_index()
        )
        grouped["location"] = location.location
        rows.append(grouped)

    if not rows:
        return pd.DataFrame(
            columns=[
                "location",
                "date",
                "hotspot_count_50km",
                "frp_sum_50km",
                "brightness_max_50km",
            ]
        )
    return pd.concat(rows, ignore_index=True)


def scar_daily(scar: pd.DataFrame, locations: pd.DataFrame) -> pd.DataFrame:
    rows: list[dict[str, Any]] = []
    west = scar["bbox_west"].to_numpy(dtype=float)
    south = scar["bbox_south"].to_numpy(dtype=float)
    east = scar["bbox_east"].to_numpy(dtype=float)
    north = scar["bbox_north"].to_numpy(dtype=float)
    items = scar["item_id"].to_numpy()
    starts = scar["start_datetime"]

    for location in locations.itertuples(index=False):
        mask = (
            (west <= location.longitude)
            & (location.longitude <= east)
            & (south <= location.latitude)
            & (location.latitude <= north)
        )
        count = int(len(set(items[mask])))
        latest = starts[mask].max() if mask.any() else pd.NaT
        rows.append(
            {
                "location": location.location,
                "mcd_burned_scar_tiles_count": count,
                "mcd_latest_tile_date": latest,
            }
        )
    return pd.DataFrame(rows)


def assemble(
    daily: pd.DataFrame,
    hotspots: pd.DataFrame,
    scar: pd.DataFrame,
    *,
    rolling_days: int = 3,
    lags: tuple[int, ...] = (1, 3),
) -> pd.DataFrame:
    frame = daily.merge(hotspots, on=["location", "date"], how="left")
    frame = frame.merge(scar, on="location", how="left")

    frame["hotspot_count_50km"] = frame["hotspot_count_50km"].fillna(0).astype(int)
    frame["frp_sum_50km"] = frame["frp_sum_50km"].fillna(0.0)
    frame["brightness_max_50km"] = frame["brightness_max_50km"].fillna(0.0)
    frame["mcd_burned_scar_tiles_count"] = (
        frame["mcd_burned_scar_tiles_count"].fillna(0).astype(int)
    )

    frame = frame.sort_values(["location", "date"]).reset_index(drop=True)
    grouped = frame.groupby("location", sort=False)

    frame["hotspot_lag_1d"] = grouped["hotspot_count_50km"].shift(lags[0]).fillna(0).astype(int)
    frame["hotspot_lag_3d"] = grouped["hotspot_count_50km"].shift(lags[-1]).fillna(0).astype(int)
    frame["frp_lag_1d"] = grouped["frp_sum_50km"].shift(1).fillna(0.0)
    frame["dry_days_3d"] = (
        grouped["is_dry_day"]
        .transform(lambda values: values.rolling(rolling_days, min_periods=1).sum())
        .astype(int)
    )
    frame["pm2_5_3d_avg"] = grouped["pm2_5_mean"].transform(
        lambda values: values.rolling(rolling_days, min_periods=1).mean()
    )
    frame["has_hotspot_today"] = (frame["hotspot_count_50km"] > 0).astype(int)

    frame["target_hotspot_count_next_day"] = grouped["hotspot_count_50km"].shift(-1)
    next_count = frame["target_hotspot_count_next_day"]
    frame["target_fire_risk_next_day"] = np.where(
        next_count.isna(), np.nan, (next_count > 0).astype(float)
    )

    frame["day_of_year"] = pd.to_datetime(frame["date"]).dt.dayofyear.astype(int)
    frame["year"] = pd.to_datetime(frame["date"]).dt.year.astype(int)
    frame["month"] = pd.to_datetime(frame["date"]).dt.month.astype(int)

    return frame.loc[:, list(FINAL_COLUMNS) + ["year", "month"]]


def _write_partitioned(frame: pd.DataFrame, target: Path) -> None:
    import shutil

    staging = target.parent / f"_staging_{target.name}"
    if staging.exists():
        shutil.rmtree(staging)
    ensure_dir(staging)
    frame.to_parquet(staging, partition_cols=["year", "month"], index=False, engine="pyarrow")
    if target.exists():
        shutil.rmtree(target)
    staging.rename(target)


def build_gold(
    silver_root: Path,
    gold_root: Path,
    *,
    table_name: str = "ml_georisk_features",
    radius_km: float = 50.0,
    dry_day_precip_mm: float = 1.0,
    rolling_days: int = 3,
) -> dict:
    tables = read_silver(silver_root)
    daily = daily_environment(tables["air_quality"], tables["weather"], dry_day_precip_mm)
    locations = locations_frame(daily)
    hotspots = hotspot_daily(tables["firms"], locations, radius_km)
    scar = scar_daily(tables["mcd_burned_scar"], locations)

    gold = assemble(daily, hotspots, scar, rolling_days=rolling_days)
    gold_root = ensure_dir(Path(gold_root))
    target_dir = ensure_dir(gold_root / table_name)
    _write_partitioned(gold, target_dir)

    manifest = {
        "generated_at": utc_now_iso(),
        "table": table_name,
        "rows": int(len(gold)),
        "provinces": int(gold["location"].nunique()),
        "dates": int(gold["date"].nunique()),
        "date_range": {
            "start": str(min(gold["date"])),
            "end": str(max(gold["date"])),
        },
        "positive_days": int((gold["target_fire_risk_next_day"] == 1).sum()),
        "positive_rate": round(float((gold["target_fire_risk_next_day"] == 1).mean()), 4),
        "columns": list(FINAL_COLUMNS),
        "config": {
            "radius_km": radius_km,
            "dry_day_precip_mm": dry_day_precip_mm,
            "rolling_days": rolling_days,
        },
        "silver_manifest": str(Path(silver_root) / "manifest.json"),
    }
    write_json(gold_root / "manifest.json", manifest)
    LOGGER.info(
        "Gold %s: %d baris, %d provinsi, %d tanggal, positif %.2f%%",
        table_name,
        manifest["rows"],
        manifest["provinces"],
        manifest["dates"],
        manifest["positive_rate"] * 100,
    )
    return manifest
