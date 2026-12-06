"""CLI: bangun Gold v2 (fitur lama + riwayat burned area + label baru)."""

from __future__ import annotations

import argparse
import logging
import sys
from pathlib import Path

import pandas as pd

from src.features.gold_v2 import build_gold_v2
from src.shared.config import REPO_ROOT
from src.shared.logging import configure_logging

LOGGER = logging.getLogger("gold-v2-cli")


def _resolve(path: str) -> Path:
    target = Path(path)
    return target if target.is_absolute() else REPO_ROOT / target


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Bangun Gold v2")
    parser.add_argument("--gold", default="data/processed/gold/ml_georisk_features")
    parser.add_argument(
        "--burned",
        default="data/processed/gold/ml_burned_area_daily/burned_area_daily.parquet",
    )
    parser.add_argument(
        "--labels", default="data/processed/gold/ml_georisk_labels/labels_daily.parquet"
    )
    parser.add_argument("--output", default="data/processed/gold/ml_georisk_features_v2")
    parser.add_argument("--log-level", default="INFO")
    args = parser.parse_args(argv)

    configure_logging(args.log_level)
    gold = pd.read_parquet(_resolve(args.gold))
    burned = pd.read_parquet(_resolve(args.burned))
    labels = pd.read_parquet(_resolve(args.labels))
    build_gold_v2(gold, burned, labels, output_dir=_resolve(args.output))
    return 0


if __name__ == "__main__":
    sys.exit(main())
