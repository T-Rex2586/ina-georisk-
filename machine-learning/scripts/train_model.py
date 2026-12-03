"""CLI: latih model LightGBM lokal."""

from __future__ import annotations

import argparse
import logging
import sys
from pathlib import Path

from src.shared.config import REPO_ROOT, get_settings
from src.shared.logging import configure_logging
from src.training.train import train

LOGGER = logging.getLogger("train-cli")


def _resolve(path: str) -> Path:
    target = Path(path)
    return target if target.is_absolute() else REPO_ROOT / target


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Latih LightGBM lokal")
    parser.add_argument("--config", default="configs/train.yaml")
    parser.add_argument("--gold", default="data/processed/gold/ml_georisk_features")
    parser.add_argument("--output", default="models/lgbm")
    parser.add_argument(
        "--drop-features",
        default="",
        help="daftar fitur yang dibuang, dipisah koma (mis. province)",
    )
    parser.add_argument("--log-level", default="INFO")
    args = parser.parse_args(argv)

    configure_logging(args.log_level)
    settings = get_settings()
    dropped = tuple(item.strip() for item in args.drop_features.split(",") if item.strip())

    try:
        result = train(
            config_path=_resolve(args.config),
            gold_dir=_resolve(args.gold),
            output_dir=_resolve(args.output),
            settings=settings,
            drop_features=dropped,
        )
    except (FileNotFoundError, ValueError, RuntimeError) as error:
        LOGGER.error("%s", error)
        return 1

    LOGGER.info("Selesai: %s", result["run_dir"])
    return 0


if __name__ == "__main__":
    sys.exit(main())
