"""Perbaiki nama fitur pada importance.csv tanpa melatih ulang."""

from __future__ import annotations

import argparse
import json
import logging
import sys
from pathlib import Path

import joblib

from src.shared.config import REPO_ROOT
from src.shared.logging import configure_logging
from src.training.train import importance_frame

LOGGER = logging.getLogger("fix-importance")


def _resolve(path: str) -> Path:
    candidate = Path(path)
    return candidate if candidate.is_absolute() else REPO_ROOT / candidate


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Tulis ulang importance dengan nama fitur")
    parser.add_argument("--run-dir", required=True)
    parser.add_argument("--out", default=None)
    parser.add_argument("--log-level", default="INFO")
    args = parser.parse_args(argv)

    configure_logging(args.log_level)
    run_dir = _resolve(args.run_dir)
    out = (
        _resolve(args.out)
        if args.out
        else REPO_ROOT / "artifacts" / "training" / run_dir.name / "importance.csv"
    )

    try:
        model = joblib.load(run_dir / "model.pkl")
        features = json.loads((run_dir / "feature_list.json").read_text(encoding="utf-8"))[
            "features"
        ]
        frame = importance_frame(model, features)
        out.parent.mkdir(parents=True, exist_ok=True)
        frame.to_csv(out, index=False)
    except (FileNotFoundError, ValueError, KeyError) as error:
        LOGGER.error("%s", error)
        return 1

    LOGGER.info("Ditulis: %s (%d fitur)", out, len(frame))
    LOGGER.info("Tiga teratas: %s", ", ".join(frame["feature"].head(3).tolist()))
    return 0


if __name__ == "__main__":
    sys.exit(main())
