"""CLI: bangun label event-level hotspot ↔ scar."""

from __future__ import annotations

import argparse
import logging
import sys
from pathlib import Path

import pandas as pd

from src.features.hotspot_scar_label import build_hotspot_scar_label
from src.shared.config import REPO_ROOT
from src.shared.logging import configure_logging

LOGGER = logging.getLogger("hotspot-scar-label-cli")


def _resolve(path: str) -> Path:
    target = Path(path)
    return target if target.is_absolute() else REPO_ROOT / target


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Bangun label hotspot ↔ scar")
    parser.add_argument(
        "--firms", default="data/processed/silver_v2/firms_hotspot/firms_hotspot.parquet"
    )
    parser.add_argument(
        "--scar",
        default="data/processed/silver_v2/mcd64a1_burn_scar/mcd64a1_burn_scar.parquet",
    )
    parser.add_argument(
        "--tiles", default="data/processed/silver_v2/mcd64a1_tiles/mcd64a1_tiles.parquet"
    )
    parser.add_argument(
        "--coverage",
        default="data/processed/silver_v2/mcd64a1_coverage/mcd64a1_coverage.parquet",
    )
    parser.add_argument(
        "--output", default="data/processed/silver_v2/hotspot_scar_label"
    )
    parser.add_argument("--log-level", default="INFO")
    args = parser.parse_args(argv)

    configure_logging(args.log_level)
    build_hotspot_scar_label(
        pd.read_parquet(_resolve(args.firms)),
        pd.read_parquet(_resolve(args.scar)),
        pd.read_parquet(_resolve(args.tiles)),
        pd.read_parquet(_resolve(args.coverage)),
        output_dir=_resolve(args.output),
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
