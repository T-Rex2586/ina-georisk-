"""CLI: bangun scar harian per provinsi."""

from __future__ import annotations

import argparse
import logging
import sys
from pathlib import Path

import geopandas as gpd
import pandas as pd

from src.features.scar_province_daily import build_scar_province_daily
from src.shared.config import REPO_ROOT
from src.shared.logging import configure_logging

LOGGER = logging.getLogger("scar-province-cli")


def _resolve(path: str) -> Path:
    target = Path(path)
    return target if target.is_absolute() else REPO_ROOT / target


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Bangun scar harian provinsi")
    parser.add_argument(
        "--scar",
        default="data/processed/silver_v2/mcd64a1_burn_scar/mcd64a1_burn_scar.parquet",
    )
    parser.add_argument("--provinces", default="data/reference/provinces.geojson")
    parser.add_argument(
        "--output", default="data/processed/silver_v2/scar_province_daily"
    )
    parser.add_argument("--start", default="2023-01-01")
    parser.add_argument("--end", default="2026-11-30")
    parser.add_argument("--log-level", default="INFO")
    args = parser.parse_args(argv)

    configure_logging(args.log_level)
    build_scar_province_daily(
        pd.read_parquet(_resolve(args.scar)),
        gpd.read_file(_resolve(args.provinces)),
        start=args.start,
        end=args.end,
        output_dir=_resolve(args.output),
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
