"""CLI: bangun Gold province_daily + label D-D+2."""

from __future__ import annotations

import argparse
import logging
import sys
from pathlib import Path

import geopandas as gpd
import pandas as pd

from src.features.province_daily import build_province_daily
from src.shared.config import REPO_ROOT
from src.shared.logging import configure_logging

LOGGER = logging.getLogger("province-daily-cli")


def _resolve(path: str) -> Path:
    target = Path(path)
    return target if target.is_absolute() else REPO_ROOT / target


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Bangun province_daily")
    parser.add_argument(
        "--labels",
        default="data/processed/silver_v2/hotspot_scar_label/hotspot_scar_label.parquet",
    )
    parser.add_argument(
        "--firms", default="data/processed/silver_v2/firms_hotspot/firms_hotspot.parquet"
    )
    parser.add_argument(
        "--weather",
        default="data/processed/silver_v2/open_meteo_weather_daily/weather_daily.parquet",
    )
    parser.add_argument(
        "--air-quality",
        default="data/processed/silver_v2/open_meteo_air_quality_daily/air_quality_daily.parquet",
    )
    parser.add_argument(
        "--scar-daily",
        default="data/processed/silver_v2/scar_province_daily/scar_province_daily.parquet",
    )
    parser.add_argument("--provinces", default="data/reference/provinces.geojson")
    parser.add_argument(
        "--coverage",
        default="data/processed/silver_v2/mcd64a1_coverage/mcd64a1_coverage.parquet",
    )
    parser.add_argument(
        "--scar-metadata",
        default="data/backfill/_merged/2023/01/01/0000/mcd_burned_scar/latest_burned_scar.csv",
    )
    parser.add_argument("--output", default="data/processed/gold_v2/province_daily")
    parser.add_argument("--start", default="2023-01-01")
    parser.add_argument("--end", default="2026-11-30")
    parser.add_argument("--log-level", default="INFO")
    args = parser.parse_args(argv)

    configure_logging(args.log_level)
    build_province_daily(
        pd.read_parquet(_resolve(args.labels)),
        pd.read_parquet(_resolve(args.firms)),
        pd.read_parquet(_resolve(args.weather)),
        pd.read_parquet(_resolve(args.air_quality)),
        pd.read_parquet(_resolve(args.scar_daily)),
        gpd.read_file(_resolve(args.provinces)),
        pd.read_parquet(_resolve(args.coverage)),
        pd.read_csv(_resolve(args.scar_metadata)),
        start=args.start,
        end=args.end,
        output_dir=_resolve(args.output),
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
