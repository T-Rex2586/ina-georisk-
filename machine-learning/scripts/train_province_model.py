"""CLI: latih dan evaluasi model provinsi D-D+2 (Fase 3)."""

from __future__ import annotations

import argparse
import logging
import sys
from pathlib import Path

from src.shared.config import REPO_ROOT
from src.shared.logging import configure_logging
from src.training.province_model import run_phase3

LOGGER = logging.getLogger("train-province-cli")


def _resolve(path: str) -> Path:
    target = Path(path)
    return target if target.is_absolute() else REPO_ROOT / target


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Latih model provinsi D-D+2")
    parser.add_argument(
        "--dataset",
        default="data/processed/gold_v2/ml_province_day/ml_province_day.parquet",
    )
    parser.add_argument(
        "--config", default="experiments/lgbm-province-d0d2.yaml"
    )
    parser.add_argument("--model-dir", default="models/lgbm_province")
    parser.add_argument("--artifact-dir", default="artifacts/phase3")
    parser.add_argument("--log-level", default="INFO")
    args = parser.parse_args(argv)

    configure_logging(args.log_level)
    run_phase3(
        dataset_path=_resolve(args.dataset),
        config_path=_resolve(args.config),
        model_dir=_resolve(args.model_dir),
        artifact_dir=_resolve(args.artifact_dir),
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
