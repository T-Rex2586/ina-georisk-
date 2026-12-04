"""CLI: bangun tabel burned area harian dari piksel MCD64A1."""

from __future__ import annotations

import argparse
import logging
import sys
from pathlib import Path

import pandas as pd

from src.features.burned_area import build_burned_area
from src.shared.config import REPO_ROOT
from src.shared.logging import configure_logging

LOGGER = logging.getLogger("burned-area-cli")


def _resolve(path: str) -> Path:
    target = Path(path)
    return target if target.is_absolute() else REPO_ROOT / target


def _split(value: str | None) -> list[str] | None:
    if not value:
        return None
    return [item.strip() for item in value.split(",") if item.strip()]


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Bangun tabel burned area harian dari piksel MCD64A1"
    )
    parser.add_argument(
        "--scar",
        default="data/backfill/_merged/2023/01/01/0000/mcd_burned_scar/latest_burned_scar.csv",
    )
    parser.add_argument(
        "--gold",
        default="data/processed/gold/ml_georisk_features",
        help="Dataset gold untuk mengambil daftar lokasi",
    )
    parser.add_argument(
        "--output", default="data/processed/gold/ml_burned_area_daily"
    )
    parser.add_argument("--start", default="2023-01-01")
    parser.add_argument("--end", default="2026-09-30")
    parser.add_argument("--radius-km", type=float, default=50.0)
    parser.add_argument(
        "--max-tile-months",
        type=int,
        default=None,
        help="Batasi jumlah tile-month untuk uji cepat",
    )
    parser.add_argument(
        "--location",
        default=None,
        help="Filter lokasi, pisahkan dengan koma",
    )
    parser.add_argument(
        "--tile-id",
        default=None,
        help="Filter tile MODIS, pisahkan dengan koma",
    )
    parser.add_argument("--log-level", default="INFO")
    args = parser.parse_args(argv)

    configure_logging(args.log_level)

    gold = pd.read_parquet(_resolve(args.gold))
    locations = gold[["location", "province", "latitude", "longitude"]].drop_duplicates()
    location_filter = _split(args.location)
    if location_filter:
        locations = locations[locations["location"].isin(location_filter)]
    if locations.empty:
        LOGGER.error("Tidak ada lokasi yang cocok")
        return 1

    scar = pd.read_csv(_resolve(args.scar))
    tile_filter = _split(args.tile_id)
    if tile_filter:
        scar = scar[scar["tile_id"].isin(tile_filter)]
    if scar.empty:
        LOGGER.error("Tidak ada tile MCD64A1 yang cocok")
        return 1

    build_burned_area(
        scar,
        locations,
        start=args.start,
        end=args.end,
        radius_km=args.radius_km,
        output_dir=_resolve(args.output),
        max_tile_months=args.max_tile_months,
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
