"""CLI: bangun gold lokal (ml_georisk_features) dari silver."""

from __future__ import annotations

import argparse
import logging
import sys
from pathlib import Path

from src.features.gold import build_gold, load_config
from src.shared.config import REPO_ROOT, get_settings
from src.shared.logging import configure_logging

LOGGER = logging.getLogger("gold-cli")


def _resolve(path: str) -> Path:
    target = Path(path)
    return target if target.is_absolute() else REPO_ROOT / target


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Bangun gold lokal dari silver")
    parser.add_argument("--silver", default="data/processed/silver")
    parser.add_argument("--output", default="data/processed/gold")
    parser.add_argument("--config", default="configs/gold.yaml")
    parser.add_argument("--log-level", default="INFO")
    args = parser.parse_args(argv)

    configure_logging(args.log_level)
    get_settings().ensure_local_dirs()

    config = load_config(_resolve(args.config))
    try:
        build_gold(
            _resolve(args.silver),
            _resolve(args.output),
            table_name=str(config["table_name"]),
            radius_km=float(config["hotspot_radius_km"]),
            dry_day_precip_mm=float(config["dry_day_precip_mm"]),
            rolling_days=int(config["rolling_days"]),
        )
    except (FileNotFoundError, ValueError) as error:
        LOGGER.error("%s", error)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
