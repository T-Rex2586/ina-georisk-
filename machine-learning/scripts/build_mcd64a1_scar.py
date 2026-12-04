"""CLI: bangun piksel scar MCD64A1 + tabel coverage."""

from __future__ import annotations

import argparse
import logging
import sys
from pathlib import Path

import pandas as pd

from src.features.mcd64a1_scar import build_coverage_table, build_scar
from src.shared.config import REPO_ROOT
from src.shared.logging import configure_logging

LOGGER = logging.getLogger("mcd64a1-scar-cli")


def _resolve(path: str) -> Path:
    target = Path(path)
    return target if target.is_absolute() else REPO_ROOT / target


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Bangun scar MCD64A1")
    parser.add_argument(
        "--metadata",
        default="data/backfill/_merged/2023/01/01/0000/mcd_burned_scar/latest_burned_scar.csv",
    )
    parser.add_argument(
        "--coverage",
        default="artifacts/validation/mcd64a1_coverage_matrix.csv",
    )
    parser.add_argument(
        "--output-scar", default="data/processed/silver_v2/mcd64a1_burn_scar"
    )
    parser.add_argument(
        "--output-coverage", default="data/processed/silver_v2/mcd64a1_coverage"
    )
    parser.add_argument("--workers", type=int, default=4)
    parser.add_argument("--max-tile-months", type=int, default=None)
    parser.add_argument(
        "--no-bbox-filter",
        action="store_true",
        help="Jangan filter ke bbox Indonesia (default: filter)",
    )
    parser.add_argument("--log-level", default="INFO")
    args = parser.parse_args(argv)

    configure_logging(args.log_level)
    metadata = pd.read_csv(_resolve(args.metadata))
    coverage = pd.read_csv(_resolve(args.coverage))

    build_scar(
        metadata,
        output_dir=_resolve(args.output_scar),
        workers=args.workers,
        max_tile_months=args.max_tile_months,
        filter_bbox=not args.no_bbox_filter,
    )
    build_coverage_table(coverage, output_dir=_resolve(args.output_coverage))
    return 0


if __name__ == "__main__":
    sys.exit(main())
