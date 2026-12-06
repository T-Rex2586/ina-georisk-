"""Entrypoint retraining model lean provinsi untuk Azure ML."""

from __future__ import annotations

import argparse
import logging
import os
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
import yaml

from src.shared.io import ensure_dir, utc_now_iso, write_json
from src.training.evaluate import binary_metrics
from src.training.province_model import (
    ISLAND_MAP,
    TEST_END,
    TEST_START,
    TRAIN_END,
    VALID_END,
    VALID_START,
    _apply_calibration,
    _bootstrap_pr_auc,
    _ece,
    _fit_calibration,
    _fit_lgbm,
    _fit_preprocessor,
    _grouped_pr_auc,
    _predict_lgbm,
    load_dataset,
    temporal_split,
)

LOGGER = logging.getLogger("retrain-lean")

PARAMS = {
    "objective": "binary",
    "metric": "average_precision",
    "learning_rate": 0.03,
    "n_estimators": 2000,
    "num_leaves": 15,
    "min_child_samples": 20,
    "feature_fraction": 0.8,
    "lambda_l2": 1.0,
    "scale_pos_weight": 1,
    "random_state": 42,
    "deterministic": True,
    "force_col_wise": True,
    "n_jobs": 4,
    "verbose": -1,
}


def _data_metadata() -> dict[str, Any]:
    """Metadata versi data dari environment (diisi workflow harian)."""
    text_fields = {
        "version": "DATA_VERSION",
        "latest_date": "DATA_LATEST_DATE",
        "latest_label_complete_date": "DATA_LABEL_COMPLETE_DATE",
        "sha256": "DATA_SHA256",
        "config_sha256": "DATA_CONFIG_SHA256",
    }
    metadata: dict[str, Any] = {
        key: os.environ.get(env_name) or None
        for key, env_name in text_fields.items()
    }
    for key, env_name in (
        ("rows", "DATA_ROW_COUNT"),
        ("feature_count", "DATA_FEATURE_COUNT"),
    ):
        raw = os.environ.get(env_name)
        try:
            metadata[key] = int(raw) if raw not in (None, "") else None
        except ValueError:
            metadata[key] = None
    return {key: value for key, value in metadata.items() if value is not None}


def _topk(frame: pd.DataFrame, probability: np.ndarray, k: int) -> dict:
    work = frame.reset_index(drop=True).copy()
    work["proba"] = probability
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


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--dataset", required=True)
    parser.add_argument("--config", required=True)
    parser.add_argument("--model-dir", required=True)
    parser.add_argument("--artifact-dir", required=True)
    parser.add_argument("--promote", action="store_true")
    parser.add_argument(
        "--no-promote",
        action="store_true",
        help="Latih dan hitung metrik tanpa mengubah champion (uji/integrasi).",
    )
    parser.add_argument("--account", default="georisk")
    parser.add_argument("--container", default="georisk-ml")
    parser.add_argument("--model-prefix", default="models/province-d0d2")
    parser.add_argument("--train-end", default=TRAIN_END)
    parser.add_argument("--valid-start", default=VALID_START)
    parser.add_argument("--valid-end", default=VALID_END)
    parser.add_argument("--test-start", default=TEST_START)
    parser.add_argument("--test-end", default=TEST_END)
    args = parser.parse_args()

    logging.basicConfig(level=logging.INFO, format="%(asctime)s | %(levelname)s | %(message)s")
    config = yaml.safe_load(Path(args.config).read_text(encoding="utf-8"))
    features = [feature for feature in config["features"] if feature != "hotspot_count"]
    frame = load_dataset(Path(args.dataset))
    train, valid, test = temporal_split(
        frame,
        train_end=args.train_end,
        valid_start=args.valid_start,
        valid_end=args.valid_end,
        test_start=args.test_start,
        test_end=args.test_end,
    )

    preprocessor = _fit_preprocessor(features, [], train)
    model = _fit_lgbm(PARAMS, preprocessor, train, valid, features, [])
    p_valid = _predict_lgbm(model, preprocessor, valid, features, [])
    p_test = _predict_lgbm(model, preprocessor, test, features, [])
    y_valid = valid["label_d0_d2"].to_numpy()
    y_test = test["label_d0_d2"].to_numpy()
    calibration = _fit_calibration(y_valid, p_valid)
    p_valid = _apply_calibration(calibration, p_valid)
    p_test = _apply_calibration(calibration, p_test)

    run_id = pd.Timestamp.now(tz="UTC").strftime("%Y%m%dT%H%M%SZ")
    data_meta = _data_metadata()
    model_root = ensure_dir(Path(args.model_dir) / run_id)
    artifact_root = ensure_dir(Path(args.artifact_dir) / run_id)
    import joblib

    joblib.dump(model, model_root / "model.pkl")
    joblib.dump(preprocessor, model_root / "preprocessor.pkl")
    joblib.dump(calibration, model_root / "calibration.pkl")
    write_json(model_root / "feature_list.json", {"features": features, "categorical": []})
    write_json(
        model_root / "thresholds.json",
        {
            "topk_siaga": 5,
            "topk_waspada": 10,
            "min_probability_siaga": 0.10,
            "min_probability_waspada": 0.05,
        },
    )
    write_json(
        model_root / "metadata.json",
        {
            "created_at": utc_now_iso(),
            "model": "lightgbm-lean",
            "model_version": f"lgbm-province-lean-{run_id}",
            "excluded_features": ["hotspot_count", "province"],
            "features": features,
            "calibration": calibration["method"],
            "split": {
                "train_end": args.train_end,
                "valid_start": args.valid_start,
                "valid_end": args.valid_end,
                "test_start": args.test_start,
                "test_end": args.test_end,
            },
            "data": data_meta,
        },
    )
    predictions = test[["province", "date", "label_d0_d2"]].copy()
    predictions["proba"] = p_test
    predictions.to_parquet(artifact_root / "predictions_test.parquet", index=False, engine="pyarrow")

    metrics = {
        "run_id": run_id,
        "split": {
            "train_end": args.train_end,
            "valid_start": args.valid_start,
            "valid_end": args.valid_end,
            "test_start": args.test_start,
            "test_end": args.test_end,
        },
        "valid": binary_metrics(y_valid, p_valid),
        "test": binary_metrics(y_test, p_test),
        "ece_valid": _ece(y_valid, p_valid),
        "ece_test": _ece(y_test, p_test),
        "lift_test": float(binary_metrics(y_test, p_test)["pr_auc"] / max(y_test.mean(), 1e-9)),
        "topk": [_topk(test, p_test, k) for k in (1, 2, 3, 5, 7, 10, 15, 20)],
        "per_island": _grouped_pr_auc(
            test.assign(island=test["province"].map(ISLAND_MAP)), p_test, "island"
        ),
        "bootstrap": _bootstrap_pr_auc(test, y_test, p_test),
        "calibration": calibration["method"],
        "data": data_meta,
    }
    write_json(model_root / "metrics.json", metrics)
    write_json(artifact_root / "metrics.json", metrics)
    LOGGER.info(
        "Lean retrain selesai %s | test PR-AUC %.4f | lift %.2f",
        run_id,
        metrics["test"]["pr_auc"],
        metrics["lift_test"],
    )

    if args.promote and not args.no_promote:
        from src.pipelines.promote import blob_container, promote_run_dir

        result = promote_run_dir(
            model_root,
            blob_container(args.account, args.container),
            prefix=args.model_prefix,
        )
        LOGGER.info("Keputusan promosi: %s", result)


if __name__ == "__main__":
    main()
