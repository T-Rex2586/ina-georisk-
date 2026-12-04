"""Evaluasi dua tingkat (Siaga/Waspada) dari artefak model LightGBM."""

from __future__ import annotations

import argparse
import json
import logging
import sys
from pathlib import Path

import joblib

from src.shared.config import REPO_ROOT, get_settings
from src.shared.configs import load_train_config
from src.shared.io import ensure_dir, write_json
from src.shared.logging import configure_logging
from src.training.dataset import load_gold, temporal_split
from src.training.thresholds import (
    select_threshold_for_alert_rate,
    two_tier_report,
)

LOGGER = logging.getLogger("evaluate-two-tier")


def _resolve(path: str) -> Path:
    target = Path(path)
    return target if target.is_absolute() else REPO_ROOT / target


def _pick_budget_threshold(p, dates, budget, label):
    threshold = select_threshold_for_alert_rate(
        p, dates, max_alerts_per_day=budget
    )
    LOGGER.info(
        "Threshold %s: anggaran %.1f alert/hari -> %.4f", label, budget, threshold
    )
    return threshold


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Evaluasi dua tingkat model")
    parser.add_argument("--run-dir", required=True, help="models/lgbm/<run_id>")
    parser.add_argument(
        "--gold", default="data/processed/gold/ml_georisk_features_v2"
    )
    parser.add_argument("--config", default="configs/train_v2.yaml")
    parser.add_argument("--output", default=None)
    parser.add_argument(
        "--siaga-alerts-per-day",
        type=float,
        default=3.0,
        help="Anggaran alert Siaga per hari pada validation",
    )
    parser.add_argument(
        "--waspada-alerts-per-day",
        type=float,
        default=7.0,
        help="Anggaran alert Waspada per hari pada validation",
    )
    parser.add_argument("--log-level", default="INFO")
    args = parser.parse_args(argv)

    configure_logging(args.log_level)
    run_dir = _resolve(args.run_dir)
    model = joblib.load(run_dir / "model.pkl")
    preprocessor = joblib.load(run_dir / "preprocessor.pkl")
    config = load_train_config(_resolve(args.config))
    frame = load_gold(_resolve(args.gold))
    split = temporal_split(frame, config.split)

    features = list(preprocessor.feature_names)
    x_valid = preprocessor.transform_matrix(split.valid[features])
    x_test = preprocessor.transform_matrix(split.test[features])
    p_valid = model.predict_proba(x_valid)[:, 1]
    p_test = model.predict_proba(x_test)[:, 1]
    y_valid = split.valid["target_fire_risk_next_day"].to_numpy()
    y_test = split.test["target_fire_risk_next_day"].to_numpy()

    siaga = _pick_budget_threshold(
        p_valid, split.valid["date"], args.siaga_alerts_per_day, "Siaga"
    )
    waspada = _pick_budget_threshold(
        p_valid, split.valid["date"], args.waspada_alerts_per_day, "Waspada"
    )
    if waspada > siaga:
        LOGGER.warning(
            "Waspada (%.4f) > Siaga (%.4f); menukar agar Waspada <= Siaga",
            waspada,
            siaga,
        )
        waspada, siaga = siaga, waspada

    report = {
        "run_dir": str(run_dir),
        "target": config.dataset.get("target"),
        "target_definition": config.dataset.get("target_definition"),
        "split": split.summary(),
        "threshold_selection": {
            "mode": "alert_budget_on_validation",
            "siaga_alerts_per_day": args.siaga_alerts_per_day,
            "waspada_alerts_per_day": args.waspada_alerts_per_day,
            "siaga": siaga,
            "waspada": waspada,
        },
        "valid": two_tier_report(
            y_valid,
            p_valid,
            split.valid["date"],
            siaga_threshold=siaga,
            waspada_threshold=waspada,
        ),
        "test": two_tier_report(
            y_test,
            p_test,
            split.test["date"],
            siaga_threshold=siaga,
            waspada_threshold=waspada,
        ),
    }

    output = (
        _resolve(args.output)
        if args.output
        else get_settings().artifact_dir / "evaluation" / run_dir.name / "two_tier.json"
    )
    ensure_dir(Path(output).parent)
    write_json(output, report)

    predictions = split.test[["location", "province", "date"]].copy()
    predictions["y_true"] = y_test
    predictions["risk_probability"] = p_test
    predictions["siaga"] = (p_test >= siaga).astype(int)
    predictions["waspada"] = (p_test >= waspada).astype(int)
    predictions.to_parquet(
        Path(output).parent / "predictions_test.parquet", index=False, engine="pyarrow"
    )

    print(json.dumps(report, indent=2, default=str))
    return 0


if __name__ == "__main__":
    sys.exit(main())
