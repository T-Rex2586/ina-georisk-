"""CLI: bangun parameter grid tile MCD64A1."""

from __future__ import annotations

import argparse
import logging
import sys
from pathlib import Path

import pandas as pd

from src.features.mcd64a1_tiles import build_tiles
from src.shared.config import REPO_ROOT
from src.shared.logging import configure_logging

LOGGER = logging.getLogger("mcd64a1-tiles-cli")


def _resolve(path: str) -> Path:
    target = Path(path)
    return target if target.is_absolute() else REPO_ROOT / target


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Bangun tile MCD64A1")
    parser.add_argument(
        "--metadata",
        default="data/backfill/_merged/2023/01/01/0000/mcd_burned_scar/latest_burned_scar.csv",
    )
    parser.add_argument(
        "--output", default="data/processed/silver_v2/mcd64a1_tiles"
    )
    parser.add_argument("--log-level", default="INFO")
    args = parser.parse_args(argv)

    configure_logging(args.log_level)
    metadata = pd.read_csv(_resolve(args.metadata))
    build_tiles(metadata, output_dir=_resolve(args.output))
    return 0


if __name__ == "__main__":
    sys.exit(main())
