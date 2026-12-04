"""CLI: bangun Silver FIRMS bersih + assign provinsi."""

from __future__ import annotations

import argparse
import logging
import sys
from pathlib import Path

import geopandas as gpd
import pandas as pd

from src.features.firms import build_firms_silver
from src.shared.config import REPO_ROOT
from src.shared.logging import configure_logging

LOGGER = logging.getLogger("firms-silver-cli")


def _resolve(path: str) -> Path:
    target = Path(path)
    return target if target.is_absolute() else REPO_ROOT / target


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Bangun Silver FIRMS")
    parser.add_argument(
        "--firms",
        default="data/backfill/_merged/2023/01/01/0000/firms/latest_hotspots.csv",
    )
    parser.add_argument("--provinces", default="data/reference/provinces.geojson")
    parser.add_argument(
        "--output", default="data/processed/silver_v2/firms_hotspot"
    )
    parser.add_argument("--min-confidence", type=int, default=50)
    parser.add_argument("--snap-km", type=float, default=25.0)
    parser.add_argument("--log-level", default="INFO")
    args = parser.parse_args(argv)

    configure_logging(args.log_level)
    raw = pd.read_csv(_resolve(args.firms))
    provinces = gpd.read_file(_resolve(args.provinces))
    build_firms_silver(
        raw,
        provinces,
        output_dir=_resolve(args.output),
        min_confidence=args.min_confidence,
        snap_km=args.snap_km,
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
