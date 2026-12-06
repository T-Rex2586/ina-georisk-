"""CLI: bangun fitur ML province_day + VIF."""

from __future__ import annotations

import argparse
import logging
import sys
from pathlib import Path

import pandas as pd

from src.features.ml_province_day import build_ml_province_day
from src.shared.config import REPO_ROOT
from src.shared.logging import configure_logging

LOGGER = logging.getLogger("ml-province-day-cli")


def _resolve(path: str) -> Path:
    target = Path(path)
    return target if target.is_absolute() else REPO_ROOT / target


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Bangun ml_province_day")
    parser.add_argument(
        "--province-daily",
        default="data/processed/gold_v2/province_daily/province_daily.parquet",
    )
    parser.add_argument(
        "--output", default="data/processed/gold_v2/ml_province_day"
    )
    parser.add_argument("--config-dir", default="experiments")
    parser.add_argument("--train-end", default="2025-12-31")
    parser.add_argument(
        "--feature-config",
        help="Kunci daftar fitur dari YAML ini (tanpa seleksi VIF ulang).",
    )
    parser.add_argument("--log-level", default="INFO")
    args = parser.parse_args(argv)

    configure_logging(args.log_level)
    build_ml_province_day(
        pd.read_parquet(_resolve(args.province_daily)),
        output_dir=_resolve(args.output),
        config_dir=_resolve(args.config_dir),
        train_end=args.train_end,
        feature_config=_resolve(args.feature_config) if args.feature_config else None,
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
