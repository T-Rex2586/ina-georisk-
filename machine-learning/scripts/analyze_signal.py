"""Analisis sinyal target: hotspot dalam radius tertentu per provinsi per hari.

Meniru logika notebook gold (`hotspot_count_50km`) untuk memastikan dataset
memang punya contoh positif sebelum diunggah ke Azure.
"""

from __future__ import annotations

import argparse
import json
import logging
import sys
from datetime import date
from pathlib import Path

import numpy as np
import pandas as pd

from src.shared.config import get_settings
from src.shared.configs import City, load_backfill_config
from src.shared.io import write_json
from src.shared.logging import configure_logging

LOGGER = logging.getLogger("signal")
EARTH_RADIUS_KM = 6371.0
FIRMS_COLUMNS = ("latitude", "longitude", "acq_date")


def haversine_km(lat: np.ndarray, lon: np.ndarray, city_lat: float, city_lon: float) -> np.ndarray:
    dlat = np.radians(lat - city_lat)
    dlon = np.radians(lon - city_lon)
    a = (
        np.sin(dlat / 2.0) ** 2
        + np.cos(np.radians(city_lat)) * np.cos(np.radians(lat)) * np.sin(dlon / 2.0) ** 2
    )
    return EARTH_RADIUS_KM * 2.0 * np.arcsin(np.sqrt(np.minimum(1.0, a)))


def daily_counts(firms: pd.DataFrame, cities: tuple[City, ...], radius_km: float) -> pd.DataFrame:
    """Hitung jumlah hotspot per (provinsi, tanggal) dalam radius."""
    lat = firms["latitude"].to_numpy(dtype=float)
    lon = firms["longitude"].to_numpy(dtype=float)
    dates = pd.to_datetime(firms["acq_date"], errors="coerce").dt.date

    frames: list[pd.DataFrame] = []
    for city in cities:
        near = haversine_km(lat, lon, city.lat, city.lon) <= radius_km
        if not near.any():
            continue
        counts = pd.Series(dates[near]).value_counts().rename_axis("date").reset_index(name="count")
        counts["province"] = city.name
        frames.append(counts)

    if not frames:
        return pd.DataFrame(columns=["province", "date", "count"])

    combined = pd.concat(frames, ignore_index=True)
    return combined[["province", "date", "count"]]


def complete_grid(
    counts: pd.DataFrame, cities: tuple[City, ...], start: date, end: date
) -> pd.DataFrame:
    days = pd.date_range(start, end, freq="D").date
    index = pd.MultiIndex.from_product(
        ([city.name for city in cities], days), names=["province", "date"]
    )
    full = counts.set_index(["province", "date"]).reindex(index, fill_value=0).reset_index()
    return full


def summarize(grid: pd.DataFrame, hotspots: int, radius_km: float) -> dict:
    grid = grid.copy()
    grid["month"] = pd.to_datetime(grid["date"]).dt.strftime("%Y-%m")
    positive = grid["count"] > 0

    per_month = (
        grid.assign(positive=positive)
        .groupby("month")
        .agg(province_days=("count", "size"), positive_days=("positive", "sum"))
        .reset_index()
    )
    per_month["rate"] = per_month["positive_days"] / per_month["province_days"]

    per_province = (
        grid.assign(positive=positive)
        .groupby("province")
        .agg(province_days=("count", "size"), positive_days=("positive", "sum"))
        .reset_index()
    )
    per_province["rate"] = per_province["positive_days"] / per_province["province_days"]
    per_province = per_province.sort_values("rate", ascending=False)

    total_days = int(len(grid))
    positive_days = int(positive.sum())

    return {
        "radius_km": radius_km,
        "provinces": int(grid["province"].nunique()),
        "province_days": total_days,
        "positive_days": positive_days,
        "positive_rate": round(positive_days / total_days, 4) if total_days else 0.0,
        "hotspots": hotspots,
        "per_month": per_month.round(4).to_dict(orient="records"),
        "per_province": per_province.round(4).to_dict(orient="records"),
        "top5": per_province.head(5).round(4).to_dict(orient="records"),
        "bottom5": per_province.tail(5).round(4).to_dict(orient="records"),
    }


def resolve_range(root: Path, fallback_start: date, fallback_end: date) -> tuple[date, date]:
    """Rentang diambil dari manifest slot; config hanya fallback."""
    manifest_path = root / "manifest.json"
    if manifest_path.is_file():
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        backfill = manifest.get("backfill_range") or {}
        if backfill.get("start") and backfill.get("end"):
            return (
                date.fromisoformat(backfill["start"]),
                date.fromisoformat(backfill["end"]),
            )
    return fallback_start, fallback_end


def run(slot: str, radius_km: float, out_path: Path, data_dir: Path | None = None) -> int:
    settings = get_settings()
    config = load_backfill_config()
    base = data_dir if data_dir is not None else settings.data_dir / "backfill"
    root = base / slot
    firms_path = root / "firms" / "latest_hotspots.csv"
    if not firms_path.is_file():
        raise FileNotFoundError(firms_path)

    firms = pd.read_csv(firms_path)
    missing = [column for column in FIRMS_COLUMNS if column not in firms.columns]
    if missing:
        raise ValueError(f"Kolom FIRMS tidak lengkap: {missing}")

    counts = daily_counts(firms, config.cities, radius_km)
    start, end = resolve_range(root, config.start, config.end)

    grid = complete_grid(counts, config.cities, start, end)
    report = {
        "slot": slot,
        "range": {"start": start.isoformat(), "end": end.isoformat()},
        **summarize(grid, len(firms), radius_km),
    }
    write_json(out_path, report)

    LOGGER.info("Provinsi: %d | provinsi-hari: %d", report["provinces"], report["province_days"])
    LOGGER.info(
        "Hari dengan hotspot: %d (%.1f%%)", report["positive_days"], report["positive_rate"] * 100
    )
    LOGGER.info("Laporan: %s", out_path)
    for item in report["bottom5"]:
        LOGGER.info("  terendah: %-22s %.1f%%", item["province"], item["rate"] * 100)
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Analisis sinyal target hotspot per provinsi")
    parser.add_argument("--slot", default="2026/01/01/0000")
    parser.add_argument("--data-dir", default=None)
    parser.add_argument("--radius-km", type=float, default=50.0)
    parser.add_argument("--out", default=None)
    parser.add_argument("--log-level", default="INFO")
    args = parser.parse_args(argv)

    configure_logging(args.log_level)
    settings = get_settings()
    out = (
        Path(args.out)
        if args.out
        else settings.artifact_dir / "backfill" / f"signal-{args.slot.replace('/', '-')}.json"
    )
    data_dir = Path(args.data_dir) if args.data_dir else None

    try:
        return run(args.slot, args.radius_km, out, data_dir)
    except (FileNotFoundError, ValueError) as error:
        LOGGER.error("%s", error)
        return 1


if __name__ == "__main__":
    sys.exit(main())
