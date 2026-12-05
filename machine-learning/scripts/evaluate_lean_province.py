"""Evaluasi model lean: tanpa hotspot_count dan province."""

from __future__ import annotations

import argparse
import glob
import json
import logging
import sys
from pathlib import Path

import joblib
import numpy as np
import yaml

from src.shared.config import REPO_ROOT
from src.shared.io import ensure_dir, utc_now_iso, write_json
from src.shared.logging import configure_logging
from src.training.evaluate import binary_metrics
from src.training.province_model import (
    ISLAND_MAP,
    _apply_calibration,
    _bootstrap_pr_auc,
    _ece,
    _event_metrics,
    _fit_calibration,
    _fit_lgbm,
    _fit_preprocessor,
    _grouped_pr_auc,
    _predict_lgbm,
    load_dataset,
    temporal_split,
)

LOGGER = logging.getLogger("lean-province")


def _topk(frame, k):
    work = frame.reset_index(drop=True).copy()
    picks = work.groupby("date", group_keys=False).apply(
        lambda group: group.nlargest(k, "proba")[["province", "date"]]
    )
    flags = set(zip(picks["province"], picks["date"], strict=False))
    actual = set(
        zip(
            work.loc[work["label_d0_d2"] == 1, "province"],
            work.loc[work["label_d0_d2"] == 1, "date"],
            strict=False,
        )
    )
    tp = len(flags & actual)
    fp = len(flags - actual)
    fn = len(actual - flags)
    precision = tp / (tp + fp) if tp + fp else 0.0
    recall = tp / (tp + fn) if tp + fn else 0.0
    f2 = 5 * precision * recall / (4 * precision + recall) if 4 * precision + recall else 0.0
    return {
        "k": k,
        "precision": round(precision, 4),
        "recall": round(recall, 4),
        "f2": round(f2, 4),
        "alerts_per_day": round(len(flags) / work["date"].nunique(), 2),
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Model lean provinsi")
    parser.add_argument(
        "--dataset",
        default="data/processed/gold_v2/ml_province_day/ml_province_day.parquet",
    )
    parser.add_argument("--config", default="experiments/lgbm-province-d0d2.yaml")
    parser.add_argument("--output", default="artifacts/phase3/lean")
    parser.add_argument("--log-level", default="INFO")
    args = parser.parse_args(argv)

    configure_logging(args.log_level)
    config_path = (
        Path(args.config)
        if Path(args.config).is_absolute()
        else REPO_ROOT / args.config
    )
    config = yaml.safe_load(config_path.read_text(encoding="utf-8"))
    numeric = [feature for feature in config["features"] if feature != "hotspot_count"]
    frame = load_dataset(REPO_ROOT / args.dataset)
    train, valid, test = temporal_split(frame)

    metrics_files = sorted(glob.glob(str(REPO_ROOT / "models/lgbm_province/*/metrics.json")))
    params = json.loads(Path(metrics_files[-1]).read_text())["best_params"]

    preprocessor = _fit_preprocessor(numeric, [], train)
    model = _fit_lgbm(params, preprocessor, train, valid, numeric, [])
    p_valid = _predict_lgbm(model, preprocessor, valid, numeric, [])
    p_test = _predict_lgbm(model, preprocessor, test, numeric, [])
    y_valid = valid["label_d0_d2"].to_numpy()
    y_test = test["label_d0_d2"].to_numpy()
    calibration = _fit_calibration(y_valid, p_valid)
    p_valid = _apply_calibration(calibration, p_valid)
    p_test = _apply_calibration(calibration, p_test)

    predictions = test[["province", "date", "label_d0_d2"]].copy()
    predictions["proba"] = p_test
    topk = [_topk(predictions, k) for k in (1, 2, 3, 5, 7, 10, 15, 20)]

    result = {
        "features": numeric,
        "feature_count": len(numeric),
        "params": params,
        "valid": binary_metrics(y_valid, p_valid),
        "test": binary_metrics(y_test, p_test),
        "ece_valid": _ece(y_valid, p_valid),
        "ece_test": _ece(y_test, p_test),
        "lift_test": float(
            binary_metrics(y_test, p_test)["pr_auc"] / max(y_test.mean(), 1e-9)
        ),
        "event": _event_metrics(test, y_test, p_test, float(np.quantile(p_test, 0.8))),
        "topk": topk,
        "per_island": _grouped_pr_auc(
            test.assign(island=test["province"].map(ISLAND_MAP)), p_test, "island"
        ),
        "bootstrap": _bootstrap_pr_auc(test, y_test, p_test),
        "calibration": calibration["method"],
    }
    output = ensure_dir(REPO_ROOT / args.output)
    write_json(output / "metrics.json", result)
    predictions.to_parquet(output / "predictions_test.parquet", index=False, engine="pyarrow")
    joblib.dump(model, output / "model.pkl")
    joblib.dump(preprocessor, output / "preprocessor.pkl")
    joblib.dump(calibration, output / "calibration.pkl")
    write_json(
        output / "feature_list.json", {"features": numeric, "categorical": []}
    )
    write_json(
        output / "thresholds.json",
        {
            "topk_siaga": 5,
            "topk_waspada": 10,
            "note": "Top-k provinsi per hari; lebih stabil dari ambang probabilitas lintas musim.",
        },
    )
    write_json(
        output / "metadata.json",
        {
            "created_at": utc_now_iso(),
            "model": "lightgbm-lean",
            "model_version": "lgbm-province-lean-20261204",
            "excluded_features": ["hotspot_count", "province"],
            "dataset": args.dataset,
            "config": args.config,
            "features": numeric,
            "calibration": calibration["method"],
        },
    )
    print(json.dumps({k: result[k] for k in ("valid", "test", "lift_test", "ece_test", "topk")}, indent=2, default=str))
    return 0


if __name__ == "__main__":
    sys.exit(main())
