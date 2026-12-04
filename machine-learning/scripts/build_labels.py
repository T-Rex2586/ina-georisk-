"""CLI: bangun label H+1..H+N dari tabel burned area harian."""

from __future__ import annotations

import argparse
import logging
import sys
from pathlib import Path

import pandas as pd

from src.features.labels import DEFAULT_HORIZONS, DEFAULT_MIN_AREA_HA, build_labels
from src.shared.config import REPO_ROOT
from src.shared.logging import configure_logging

LOGGER = logging.getLogger("labels-cli")


def _resolve(path: str) -> Path:
    target = Path(path)
    return target if target.is_absolute() else REPO_ROOT / target


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Bangun label H+1..H+N dari burned area MCD64A1"
    )
    parser.add_argument(
        "--burned",
        default="data/processed/gold/ml_burned_area_daily/burned_area_daily.parquet",
    )
    parser.add_argument("--output", default="data/processed/gold/ml_georisk_labels")
    parser.add_argument("--min-area-ha", type=float, default=DEFAULT_MIN_AREA_HA)
    parser.add_argument(
        "--horizons",
        default=",".join(str(item) for item in DEFAULT_HORIZONS),
        help="Daftar horizon hari, pisahkan dengan koma",
    )
    parser.add_argument("--log-level", default="INFO")
    args = parser.parse_args(argv)

    configure_logging(args.log_level)
    burned = pd.read_parquet(_resolve(args.burned))
    horizons = tuple(int(item) for item in args.horizons.split(",") if item.strip())
    build_labels(
        burned,
        min_area_ha=args.min_area_ha,
        horizons=horizons,
        output_dir=_resolve(args.output),
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
