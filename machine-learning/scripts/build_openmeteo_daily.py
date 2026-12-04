"""CLI: bangun weather/AQ daily per provinsi."""

from __future__ import annotations

import argparse
import logging
import sys
from pathlib import Path

import pandas as pd

from src.features.openmeteo_daily import build_air_quality_daily, build_weather_daily
from src.shared.config import REPO_ROOT
from src.shared.logging import configure_logging

LOGGER = logging.getLogger("openmeteo-daily-cli")


def _resolve(path: str) -> Path:
    target = Path(path)
    return target if target.is_absolute() else REPO_ROOT / target


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Bangun weather/AQ daily")
    parser.add_argument(
        "--weather",
        default="data/backfill/_merged/2023/01/01/0000/weather/latest_weather.csv",
    )
    parser.add_argument(
        "--air-quality",
        default="data/backfill/_merged/2023/01/01/0000/air_quality/latest_air_quality.csv",
    )
    parser.add_argument(
        "--output-weather",
        default="data/processed/silver_v2/open_meteo_weather_daily",
    )
    parser.add_argument(
        "--output-air-quality",
        default="data/processed/silver_v2/open_meteo_air_quality_daily",
    )
    parser.add_argument("--log-level", default="INFO")
    args = parser.parse_args(argv)

    configure_logging(args.log_level)
    weather = pd.read_csv(_resolve(args.weather))
    air_quality = pd.read_csv(_resolve(args.air_quality))
    build_weather_daily(weather, output_dir=_resolve(args.output_weather))
    build_air_quality_daily(air_quality, output_dir=_resolve(args.output_air_quality))
    return 0


if __name__ == "__main__":
    sys.exit(main())
