"""Orkestrasi training LightGBM lokal."""

from __future__ import annotations

import hashlib
import itertools
import json
import logging
import subprocess
import warnings
from dataclasses import replace
from datetime import UTC, datetime
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from lightgbm import LGBMClassifier, early_stopping, log_evaluation

from src.shared.config import REPO_ROOT, Settings, get_settings
from src.shared.configs import TrainConfig, load_train_config
from src.shared.io import ensure_dir, utc_now_iso, write_json
from src.training.baseline import run_baselines
from src.training.dataset import load_gold, temporal_split
from src.training.evaluate import (
    best_threshold,
    binary_metrics,
    calibration_table,
    grouped_metrics,
    precision_at_k,
    threshold_metrics,
)
from src.training.preprocess import build_tree_preprocessor

LOGGER = logging.getLogger("train")

warnings.filterwarnings("ignore", message=".*eval_set.*")
warnings.filterwarnings("ignore", message=".*categorical_feature.*")

SPLIT_BOUNDARY_NRT = pd.Timestamp("2026-09-01")


def _git_sha() -> str | None:
    try:
        return subprocess.check_output(
            ["git", "rev-parse", "HEAD"], cwd=REPO_ROOT, text=True, stderr=subprocess.DEVNULL
        ).strip()
    except (OSError, subprocess.CalledProcessError):
        return None


def _data_hash(gold_dir: Path) -> str | None:
    manifest = gold_dir.parent / "manifest.json"
    if not manifest.is_file():
        return None
    return hashlib.sha256(manifest.read_bytes()).hexdigest()


def _versions() -> dict[str, str]:
    import lightgbm
    import sklearn

    return {
        "lightgbm": lightgbm.__version__,
        "scikit-learn": sklearn.__version__,
        "pandas": pd.__version__,
        "numpy": np.__version__,
    }


def _fit_lgbm(
    params: dict,
    x_train: np.ndarray,
    y_train: np.ndarray,
    x_valid: np.ndarray,
    y_valid: np.ndarray,
    categorical_index: int,
    rounds: int,
) -> LGBMClassifier:
    model = LGBMClassifier(**params)
    model.fit(
        x_train,
        y_train,
        eval_set=[(x_valid, y_valid)],
        categorical_feature=[categorical_index],
        callbacks=[early_stopping(rounds, verbose=False), log_evaluation(0)],
    )
    return model


def _tuning_grid(config: TrainConfig) -> list[dict]:
    tuning = config.model.get("tuning") or {}
    keys = list(tuning)
    if not keys:
        return [{}]
    values = [list(tuning[key]) for key in keys]
    return [dict(zip(keys, combo, strict=True)) for combo in itertools.product(*values)]


def importance_frame(model, feature_names: list[str]) -> pd.DataFrame:
    """Pentingnya fitur dengan nama asli (bukan Column_0..N)."""
    names = list(feature_names)
    if len(names) != int(model.n_features_in_):
        raise ValueError(
            f"Jumlah nama fitur ({len(names)}) != fitur model ({model.n_features_in_})"
        )
    booster = model.booster_
    return pd.DataFrame(
        {
            "feature": names,
            "gain": booster.feature_importance(importance_type="gain"),
            "split": booster.feature_importance(importance_type="split"),
        }
    ).sort_values("gain", ascending=False)


def _segment_metrics(frame: pd.DataFrame, proba: np.ndarray, threshold: float) -> dict[str, dict]:
    result = {}
    dates = pd.to_datetime(frame["date"])
    for name, mask in (
        ("sp_jan_aug", dates < SPLIT_BOUNDARY_NRT),
        ("nrt_sep_nov", dates >= SPLIT_BOUNDARY_NRT),
    ):
        subset = np.asarray(mask)
        if subset.sum() == 0:
            continue
        y = frame.loc[subset, "target_fire_risk_next_day"].to_numpy()
        p = proba[subset]
        if 0 < y.sum() < len(y):
            record = binary_metrics(y, p)
        else:
            record = {"rows": int(len(y)), "positives": int(y.sum())}
        record.update(threshold_metrics(y, p, threshold))
        result[name] = record
    return result


def train(
    *,
    config_path: Path | None = None,
    gold_dir: Path | None = None,
    output_dir: Path | None = None,
    settings: Settings | None = None,
    drop_features: tuple[str, ...] = (),
) -> dict:
    settings = settings or get_settings()
    config = load_train_config(config_path)
    gold_path = gold_dir or settings.data_dir / "processed" / "gold" / config.dataset["table"]
    out_root = output_dir or REPO_ROOT / "models" / "lgbm"

    frame = load_gold(gold_path)
    split = temporal_split(frame, config.split)
    LOGGER.info("Split: %s", json.dumps(split.summary(), default=str))

    dropped = tuple(drop_features)
    numeric = tuple(column for column in config.numeric_features if column not in dropped)
    categorical = tuple(column for column in config.categorical_features if column not in dropped)
    features = list(numeric) + list(categorical)
    if not features:
        raise ValueError("Semua fitur dibuang")

    effective = replace(config, numeric_features=numeric, categorical_features=categorical)
    preprocessor = build_tree_preprocessor(numeric, categorical)
    preprocessor.transformer.fit(split.train[features])
    x_train = preprocessor.transform_matrix(split.train[features])
    x_valid = preprocessor.transform_matrix(split.valid[features])
    x_test = preprocessor.transform_matrix(split.test[features])

    y_train = split.train["target_fire_risk_next_day"].to_numpy()
    y_valid = split.valid["target_fire_risk_next_day"].to_numpy()
    y_test = split.test["target_fire_risk_next_day"].to_numpy()

    LOGGER.info("Menjalankan baseline...")
    baselines = run_baselines(split, effective)

    base_params = dict(config.model.get("params") or {})
    rounds = int(config.model.get("early_stopping_rounds", 50))
    categorical_index = len(numeric)
    logger = logging.getLogger("train")

    tuning_results: list[dict] = []
    best_model: LGBMClassifier | None = None
    best_record: dict | None = None

    for combo in _tuning_grid(config):
        params = {**base_params, **combo}
        model = _fit_lgbm(params, x_train, y_train, x_valid, y_valid, categorical_index, rounds)
        proba_valid = model.predict_proba(x_valid)[:, 1]
        record = {
            **{key: params[key] for key in combo},
            "best_iteration": int(model.best_iteration_ or params.get("n_estimators", 0)),
            "valid_pr_auc": float(binary_metrics(y_valid, proba_valid)["pr_auc"]),
            "valid_brier": float(binary_metrics(y_valid, proba_valid)["brier"]),
        }
        tuning_results.append(record)
        logger.info(
            "Tuning %s -> PR-AUC %.4f Brier %.4f",
            combo,
            record["valid_pr_auc"],
            record["valid_brier"],
        )

        if best_record is None or (record["valid_pr_auc"], -record["valid_brier"]) > (
            best_record["valid_pr_auc"],
            -best_record["valid_brier"],
        ):
            best_model, best_record = model, record

    if best_model is None or best_record is None:
        raise RuntimeError("Tuning tidak menghasilkan model")

    proba_valid = best_model.predict_proba(x_valid)[:, 1]
    proba_test = best_model.predict_proba(x_test)[:, 1]
    threshold = best_threshold(y_valid, proba_valid)

    valid_metrics = binary_metrics(y_valid, proba_valid)
    test_metrics = binary_metrics(y_test, proba_test)
    valid_at = threshold_metrics(y_valid, proba_valid, threshold)
    test_at = threshold_metrics(y_test, proba_test, threshold)

    run_id = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")
    run_dir = ensure_dir(out_root / run_id)
    artifact_dir = ensure_dir(settings.artifact_dir / "training" / run_id)

    joblib.dump(best_model, run_dir / "model.pkl")
    preprocessor.save(run_dir / "preprocessor.pkl")
    write_json(run_dir / "feature_list.json", {"features": features, "categorical": ["province"]})

    importance = importance_frame(best_model, features)
    importance.to_csv(artifact_dir / "importance.csv", index=False)

    metrics = {
        "baselines": baselines,
        "lgbm": {
            "valid": valid_metrics,
            "test": test_metrics,
            "valid_at_threshold": valid_at,
            "test_at_threshold": test_at,
            "precision_at_100": precision_at_k(y_test, proba_test, 100),
            "segments": _segment_metrics(split.test, proba_test, threshold),
            "per_month": grouped_metrics(split.test, proba_test, "month"),
            "per_province": grouped_metrics(split.test, proba_test, "province"),
            "calibration": calibration_table(y_test, proba_test),
        },
        "tuning": tuning_results,
        "best": best_record,
    }
    write_json(run_dir / "metrics.json", metrics)

    metadata = {
        "run_id": run_id,
        "created_at": utc_now_iso(),
        "git_sha": _git_sha(),
        "data_hash": _data_hash(gold_path),
        "target": config.dataset["target"],
        "features": features,
        "dropped_features": list(dropped),
        "split": split.summary(),
        "params": best_model.get_params(),
        "threshold": threshold,
        "versions": _versions(),
    }
    write_json(run_dir / "metadata.json", metadata)

    _log_mlflow(settings, config, metrics, metadata, run_dir, artifact_dir)

    LOGGER.info("Run: %s", run_id)
    LOGGER.info(
        "Valid PR-AUC %.4f | Test PR-AUC %.4f | ROC-AUC %.4f",
        valid_metrics["pr_auc"],
        test_metrics["pr_auc"],
        test_metrics["roc_auc"],
    )
    LOGGER.info(
        "Baseline hotspot-only test PR-AUC %.4f", baselines["hotspot_only"]["test"]["pr_auc"]
    )
    return {"run_id": run_id, "metrics": metrics, "metadata": metadata, "run_dir": str(run_dir)}


def _log_mlflow(
    settings: Settings,
    config: TrainConfig,
    metrics: dict,
    metadata: dict,
    run_dir: Path,
    artifact_dir: Path,
) -> None:
    import os

    # MLflow 3 menolak file store kecuali diizinkan lewat env process.
    os.environ.setdefault("MLFLOW_ALLOW_FILE_STORE", "true")
    os.environ.setdefault("MLFLOW_DISABLE_AGENT_HINT", "1")
    try:
        import mlflow

        mlflow.set_tracking_uri(settings.mlflow_tracking_uri)
        mlflow.set_experiment(settings.mlflow_experiment_name)
        with mlflow.start_run(run_name=metadata["run_id"]):
            mlflow.log_params(
                {
                    **{f"param_{key}": value for key, value in metrics["best"].items()},
                    "features": len(metadata["features"]),
                    "threshold": metadata["threshold"],
                }
            )
            mlflow.log_metrics(
                {
                    "valid_pr_auc": metrics["lgbm"]["valid"]["pr_auc"],
                    "valid_brier": metrics["lgbm"]["valid"]["brier"],
                    "test_pr_auc": metrics["lgbm"]["test"]["pr_auc"],
                    "test_roc_auc": metrics["lgbm"]["test"]["roc_auc"],
                    "test_f1": metrics["lgbm"]["test_at_threshold"]["f1"],
                }
            )
            mlflow.log_artifacts(str(run_dir))
            mlflow.log_artifact(str(artifact_dir / "importance.csv"))
    except Exception as error:  # noqa: BLE001 - tracking tidak boleh menggagalkan training
        LOGGER.warning("MLflow dilewati: %s", error)
