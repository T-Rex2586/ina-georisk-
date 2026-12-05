"""Bangun bundel serving Gold v2: latest/history Parquet."""

from __future__ import annotations

import argparse
import logging
from pathlib import Path

import geopandas as gpd
import pandas as pd

from src.shared.config import REPO_ROOT
from src.shared.io import ensure_dir, utc_now_iso, write_json
from src.shared.logging import configure_logging

LOGGER = logging.getLogger("serving-bundle")


def _resolve(path: str) -> Path:
    target = Path(path)
    return target if target.is_absolute() else REPO_ROOT / target


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Bangun bundel serving Gold v2")
    parser.add_argument(
        "--ml",
        default="data/processed/gold_v2/ml_province_day/ml_province_day.parquet",
    )
    parser.add_argument("--provinces", default="data/reference/provinces.geojson")
    parser.add_argument("--output", default="data/processed/gold_v2/_serving")
    parser.add_argument("--log-level", default="INFO")
    args = parser.parse_args(argv)

    configure_logging(args.log_level)
    frame = pd.read_parquet(_resolve(args.ml))
    frame["date"] = pd.to_datetime(frame["date"]).dt.normalize()

    provinces = gpd.read_file(_resolve(args.provinces)).to_crs("EPSG:4326")
    projected = provinces.to_crs("EPSG:6933")
    centroids = provinces.copy()
    centroids["latitude"] = projected.geometry.centroid.to_crs("EPSG:4326").y
    centroids["longitude"] = projected.geometry.centroid.to_crs("EPSG:4326").x
    frame = frame.merge(
        centroids[["province", "province_id", "latitude", "longitude"]],
        on="province",
        how="left",
    )

    latest_date = frame["date"].max()
    latest = frame[frame["date"] == latest_date].copy()
    history = frame.sort_values(["province", "date"]).reset_index(drop=True)

    output = ensure_dir(_resolve(args.output))
    latest.to_parquet(output / "latest.parquet", index=False, engine="pyarrow")
    history.to_parquet(output / "history.parquet", index=False, engine="pyarrow")
    manifest = {
        "generated_at": utc_now_iso(),
        "latest_date": str(latest_date.date()),
        "latest_rows": int(len(latest)),
        "history_rows": int(len(history)),
        "provinces": int(history["province"].nunique()),
        "features": int(len([c for c in history.columns if c not in {"province", "date", "province_id", "latitude", "longitude", "label_same_day", "label_d0_d2", "label_d1_d3", "label_status", "label_complete", "coverage_complete"}])),
        "output": str(output),
    }
    write_json(output / "manifest.json", manifest)
    LOGGER.info(
        "Serving bundle: %d latest, %d history, latest %s",
        len(latest),
        len(history),
        manifest["latest_date"],
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
