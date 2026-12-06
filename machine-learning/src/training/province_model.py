"""Modeling dan evaluasi Fase 3: baseline, LightGBM, kalibrasi, ablation."""

from __future__ import annotations

import logging
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd
import yaml
from lightgbm import LGBMClassifier, early_stopping, log_evaluation
from sklearn.isotonic import IsotonicRegression
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score, roc_auc_score
from sklearn.preprocessing import StandardScaler

from src.shared.io import ensure_dir, utc_now_iso, write_json
from src.training.evaluate import (
    binary_metrics,
    calibration_table,
    precision_at_k,
    threshold_metrics,
)
from src.training.preprocess import (
    build_linear_preprocessor,
    build_tree_preprocessor,
)
from src.training.thresholds import (
    select_threshold_for_alert_rate,
    two_tier_report,
)

LOGGER = logging.getLogger("province_model")

PURGE_DAYS = 2
TRAIN_END = "2025-12-31"
VALID_START = "2026-01-01"
VALID_END = "2026-06-30"
TEST_START = "2026-07-01"
TEST_END = "2026-09-28"

ISLAND_MAP = {
    "Aceh": "Sumatra",
    "Sumatera Utara": "Sumatra",
    "Sumatera Barat": "Sumatra",
    "Riau": "Sumatra",
    "Jambi": "Sumatra",
    "Sumatera Selatan": "Sumatra",
    "Bengkulu": "Sumatra",
    "Lampung": "Sumatra",
    "Kepulauan Bangka Belitung": "Sumatra",
    "Kepulauan Riau": "Sumatra",
    "Banten": "Jawa",
    "DKI Jakarta": "Jawa",
    "Jawa Barat": "Jawa",
    "Jawa Tengah": "Jawa",
    "DI Yogyakarta": "Jawa",
    "Jawa Timur": "Jawa",
    "Bali": "Bali-Nusa",
    "Nusa Tenggara Barat": "Bali-Nusa",
    "Nusa Tenggara Timur": "Bali-Nusa",
    "Kalimantan Barat": "Kalimantan",
    "Kalimantan Tengah": "Kalimantan",
    "Kalimantan Selatan": "Kalimantan",
    "Kalimantan Timur": "Kalimantan",
    "Kalimantan Utara": "Kalimantan",
    "Sulawesi Utara": "Sulawesi",
    "Gorontalo": "Sulawesi",
    "Sulawesi Tengah": "Sulawesi",
    "Sulawesi Barat": "Sulawesi",
    "Sulawesi Selatan": "Sulawesi",
    "Sulawesi Tenggara": "Sulawesi",
    "Maluku": "Maluku",
    "Maluku Utara": "Maluku",
    "Papua": "Papua",
    "Papua Barat": "Papua",
    "Papua Barat Daya": "Papua",
    "Papua Tengah": "Papua",
    "Papua Pegunungan": "Papua",
    "Papua Selatan": "Papua",
}


def load_dataset(path: Path) -> pd.DataFrame:
    frame = pd.read_parquet(path)
    frame["date"] = pd.to_datetime(frame["date"]).dt.normalize()
    frame = frame[frame["label_complete"]].copy()
    return frame.sort_values(["province", "date"]).reset_index(drop=True)


def make_early(frame: pd.DataFrame, features: list[str]) -> pd.DataFrame:
    early = frame.copy()
    for column in features:
        if column == "province":
            continue
        early[column] = early.groupby("province", sort=False)[column].shift(1)
    return early


def temporal_split(
    frame: pd.DataFrame,
    *,
    train_end: str = TRAIN_END,
    valid_start: str = VALID_START,
    valid_end: str = VALID_END,
    test_start: str = TEST_START,
    test_end: str = TEST_END,
    purge: int = PURGE_DAYS,
) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    train = frame[frame["date"] <= pd.Timestamp(train_end) - pd.Timedelta(days=purge)]
    valid = frame[
        (frame["date"] >= pd.Timestamp(valid_start))
        & (frame["date"] <= pd.Timestamp(valid_end) - pd.Timedelta(days=purge))
    ]
    test = frame[
        (frame["date"] >= pd.Timestamp(test_start))
        & (frame["date"] <= pd.Timestamp(test_end))
    ]
    return train.copy(), valid.copy(), test.copy()


def climatology_predict(train: pd.DataFrame, target: pd.DataFrame) -> np.ndarray:
    work = train.copy()
    work["month"] = work["date"].dt.month
    target = target.copy()
    target["month"] = target["date"].dt.month
    by_province = work.groupby(["province", "month"])["label_d0_d2"].mean()
    by_month = work.groupby("month")["label_d0_d2"].mean()
    overall = float(work["label_d0_d2"].mean())
    values = []
    for row in target.itertuples(index=False):
        values.append(
            float(
                by_province.get(
                    (row.province, row.month), by_month.get(row.month, overall)
                )
            )
        )
    return np.asarray(values)


def _fit_preprocessor(
    numeric: list[str], categorical: list[str], train: pd.DataFrame
):
    preprocessor = build_tree_preprocessor(tuple(numeric), tuple(categorical))
    preprocessor.transformer.fit(train[numeric + categorical])
    return preprocessor


def _fit_lgbm(
    params: dict[str, Any],
    preprocessor,
    train: pd.DataFrame,
    valid: pd.DataFrame,
    numeric: list[str],
    categorical: list[str],
    *,
    rounds: int = 50,
) -> LGBMClassifier:
    x_train = preprocessor.transform_matrix(train[numeric + categorical])
    x_valid = preprocessor.transform_matrix(valid[numeric + categorical])
    model = LGBMClassifier(**params)
    fit_kwargs: dict[str, Any] = {
        "eval_set": [(x_valid, valid["label_d0_d2"].to_numpy())],
        "callbacks": [early_stopping(rounds, verbose=False), log_evaluation(0)],
    }
    if categorical:
        fit_kwargs["categorical_feature"] = [len(numeric)]
    model.fit(x_train, train["label_d0_d2"].to_numpy(), **fit_kwargs)
    return model


def _predict_lgbm(model, preprocessor, frame: pd.DataFrame, numeric, categorical):
    matrix = preprocessor.transform_matrix(frame[numeric + categorical])
    return model.predict_proba(matrix)[:, 1]


def tune_lgbm(
    train: pd.DataFrame,
    valid: pd.DataFrame,
    numeric: list[str],
    categorical: list[str],
    base_params: dict[str, Any],
) -> tuple[dict[str, Any], list[dict[str, Any]], Any]:
    preprocessor = _fit_preprocessor(numeric, categorical, train)
    grid = [
        (leaves, child, fraction)
        for leaves in (15, 31, 63)
        for child in (20, 50)
        for fraction in (0.6, 0.8, 1.0)
    ]
    results: list[dict[str, Any]] = []
    best: dict[str, Any] | None = None
    best_model = None
    best_score: tuple[float, float] | None = None
    for leaves, child, fraction in grid:
        params = {
            **base_params,
            "num_leaves": leaves,
            "min_child_samples": child,
            "feature_fraction": fraction,
        }
        model = _fit_lgbm(
            params, preprocessor, train, valid, numeric, categorical
        )
        p_valid = _predict_lgbm(model, preprocessor, valid, numeric, categorical)
        metrics = binary_metrics(valid["label_d0_d2"].to_numpy(), p_valid)
        record = {
            "num_leaves": leaves,
            "min_child_samples": child,
            "feature_fraction": fraction,
            "best_iteration": int(model.best_iteration_ or params.get("n_estimators", 0)),
            "valid_pr_auc": float(metrics["pr_auc"]),
            "valid_brier": float(metrics["brier"]),
        }
        results.append(record)
        score = (record["valid_pr_auc"], -record["valid_brier"])
        if best_score is None or score > best_score:
            best_score = score
            best = params
            best_model = model
    if best is None or best_model is None:
        raise RuntimeError("Tuning tidak menghasilkan model")
    return best, results, (best_model, preprocessor)


def _ece(y_true: np.ndarray, proba: np.ndarray) -> float | None:
    table = calibration_table(y_true, proba)
    if not table:
        return None
    total = sum(row["count"] for row in table)
    if total == 0:
        return None
    return float(
        sum(
            row["count"] / total * abs(row["mean_predicted"] - row["observed"])
            for row in table
        )
    )


def _fit_calibration(y_valid: np.ndarray, p_valid: np.ndarray):
    iso = IsotonicRegression(out_of_bounds="clip")
    iso.fit(p_valid, y_valid)
    platt = LogisticRegression(max_iter=1000, random_state=42)
    platt.fit(p_valid.reshape(-1, 1), y_valid)
    iso_brier = float(np.mean((iso.predict(p_valid) - y_valid) ** 2))
    platt_brier = float(
        np.mean((platt.predict_proba(p_valid.reshape(-1, 1))[:, 1] - y_valid) ** 2)
    )
    if platt_brier + 0.002 < iso_brier:
        return {"method": "platt", "model": platt}
    return {"method": "isotonic", "model": iso}


def _apply_calibration(calibration: dict[str, Any], proba: np.ndarray) -> np.ndarray:
    if calibration["method"] == "platt":
        model = calibration["model"]
        return np.clip(model.predict_proba(proba.reshape(-1, 1))[:, 1], 0, 1)
    return np.clip(calibration["model"].predict(proba), 0, 1)


def _event_metrics(frame: pd.DataFrame, y: np.ndarray, proba: np.ndarray, threshold: float):
    frame = frame.reset_index(drop=True).copy()
    frame["_y"] = y
    frame["_p"] = proba
    hits = 0
    actual_days = 0
    predicted_days = 0
    false_days = 0
    for _, group in frame.groupby("province"):
        actual = group.loc[group["_y"] == 1, "date"].to_numpy()
        predicted = group.loc[group["_p"] >= threshold, "date"].to_numpy()
        actual_days += len(actual)
        predicted_days += len(predicted)
        if len(actual) == 0:
            false_days += len(predicted)
            continue
        for date in actual:
            if len(predicted) and np.min(
                np.abs((predicted - date) / np.timedelta64(1, "D"))
            ) <= 1:
                hits += 1
        for date in predicted:
            if np.min(np.abs((actual - date) / np.timedelta64(1, "D"))) > 1:
                false_days += 1
    return {
        "event_recall": round(float(hits / actual_days), 4) if actual_days else None,
        "event_precision": round(
            float((predicted_days - false_days) / predicted_days), 4
        )
        if predicted_days
        else None,
        "false_alarm_days": int(false_days),
    }


def _grouped_pr_auc(frame: pd.DataFrame, proba: np.ndarray, group: str) -> dict:
    frame = frame.reset_index(drop=True)
    proba = np.asarray(proba)
    result = {}
    for value, subset in frame.groupby(group):
        y = subset["label_d0_d2"].to_numpy()
        p = proba[subset.index]
        record = {"rows": int(len(y)), "positives": int(y.sum())}
        if 0 < y.sum() < len(y):
            record["pr_auc"] = float(average_precision_score(y, p))
            record["roc_auc"] = float(roc_auc_score(y, p))
        result[str(value)] = record
    return result


def _bootstrap_pr_auc(
    frame: pd.DataFrame, y: np.ndarray, proba: np.ndarray, *, repeats: int = 200
) -> dict[str, float]:
    dates = frame["date"].to_numpy()
    unique = np.unique(dates)
    rng = np.random.default_rng(42)
    scores = []
    for _ in range(repeats):
        sampled = rng.choice(unique, size=len(unique), replace=True)
        indices = np.concatenate([np.where(dates == date)[0] for date in sampled])
        if len(np.unique(y[indices])) < 2:
            continue
        scores.append(average_precision_score(y[indices], proba[indices]))
    if not scores:
        return {"mean": None, "low": None, "high": None}
    return {
        "mean": round(float(np.mean(scores)), 4),
        "low": round(float(np.percentile(scores, 2.5)), 4),
        "high": round(float(np.percentile(scores, 97.5)), 4),
    }


def _fit_lr(train, valid, test, numeric, categorical):
    preprocessor = build_linear_preprocessor(tuple(numeric), tuple(categorical))
    x_train = preprocessor.transformer.fit_transform(train[numeric + categorical])
    x_valid = preprocessor.transformer.transform(valid[numeric + categorical])
    x_test = preprocessor.transformer.transform(test[numeric + categorical])
    model = LogisticRegression(C=10, max_iter=2000, random_state=42)
    model.fit(x_train, train["label_d0_d2"].to_numpy())
    return (
        model.predict_proba(x_valid)[:, 1],
        model.predict_proba(x_test)[:, 1],
        model,
        preprocessor,
    )


def _fit_hotspot_only(train, valid, test, feature: str):
    scaler = StandardScaler()
    x_train = scaler.fit_transform(train[[feature]])
    x_valid = scaler.transform(valid[[feature]])
    x_test = scaler.transform(test[[feature]])
    model = LogisticRegression(max_iter=1000, random_state=42)
    model.fit(x_train, train["label_d0_d2"].to_numpy())
    return (
        model.predict_proba(x_valid)[:, 1],
        model.predict_proba(x_test)[:, 1],
        model,
        scaler,
    )


def _spatial_holdout(
    frame: pd.DataFrame,
    numeric: list[str],
    categorical: list[str],
    params: dict[str, Any],
) -> dict[str, Any]:
    frame = frame.copy()
    frame["island"] = frame["province"].map(ISLAND_MAP)
    results = {}
    for island in ("Kalimantan", "Sumatra", "Papua", "Maluku", "Sulawesi", "Jawa", "Bali-Nusa"):
        train = frame[
            (frame["island"] != island) & (frame["date"] <= pd.Timestamp(TRAIN_END) - pd.Timedelta(days=PURGE_DAYS))
        ]
        valid = frame[
            (frame["island"] != island)
            & (frame["date"] >= pd.Timestamp(VALID_START))
            & (frame["date"] <= pd.Timestamp(VALID_END) - pd.Timedelta(days=PURGE_DAYS))
        ]
        test = frame[
            (frame["island"] == island)
            & (frame["date"] >= pd.Timestamp(TEST_START))
            & (frame["date"] <= pd.Timestamp(TEST_END))
        ]
        if train.empty or valid.empty or test.empty or test["label_d0_d2"].nunique() < 2:
            results[island] = {"rows": int(len(test)), "skipped": True}
            continue
        preprocessor = _fit_preprocessor(numeric, categorical, train)
        model = _fit_lgbm(params, preprocessor, train, valid, numeric, categorical)
        proba = _predict_lgbm(model, preprocessor, test, numeric, categorical)
        y = test["label_d0_d2"].to_numpy()
        metrics = binary_metrics(y, proba)
        results[island] = {
            "rows": int(len(test)),
            "positives": int(y.sum()),
            "pr_auc": round(float(metrics["pr_auc"]), 4),
            "roc_auc": round(float(metrics["roc_auc"]), 4),
            "brier": round(float(metrics["brier"]), 4),
        }
    return results


def run_phase3(
    *,
    dataset_path: Path,
    config_path: Path,
    model_dir: Path,
    artifact_dir: Path,
) -> dict[str, Any]:
    config = yaml.safe_load(config_path.read_text(encoding="utf-8"))
    features = list(config["features"])
    categorical = list(config.get("categorical", ["province"]))
    numeric = [feature for feature in features if feature not in categorical]

    frame = load_dataset(dataset_path)
    train, valid, test = temporal_split(frame)
    early = make_early(frame, features)
    early_train, early_valid, early_test = temporal_split(early)

    LOGGER.info(
        "Split: train %d (pos %d), valid %d (pos %d), test %d (pos %d)",
        len(train),
        int(train["label_d0_d2"].sum()),
        len(valid),
        int(valid["label_d0_d2"].sum()),
        len(test),
        int(test["label_d0_d2"].sum()),
    )

    base_params = {
        "objective": "binary",
        "metric": "average_precision",
        "learning_rate": 0.03,
        "n_estimators": 2000,
        "lambda_l2": 1.0,
        "scale_pos_weight": 1,
        "random_state": 42,
        "deterministic": True,
        "force_col_wise": True,
        "n_jobs": 4,
        "verbose": -1,
    }
    best_params, tuning, (best_model, preprocessor) = tune_lgbm(
        train, valid, numeric, categorical, base_params
    )
    p_valid = _predict_lgbm(best_model, preprocessor, valid, numeric, categorical)
    p_test = _predict_lgbm(best_model, preprocessor, test, numeric, categorical)
    y_valid = valid["label_d0_d2"].to_numpy()
    y_test = test["label_d0_d2"].to_numpy()

    calibration = _fit_calibration(y_valid, p_valid)
    p_valid_cal = _apply_calibration(calibration, p_valid)
    p_test_cal = _apply_calibration(calibration, p_test)

    siaga = select_threshold_for_alert_rate(p_valid_cal, valid["date"], max_alerts_per_day=5.0)
    waspada = select_threshold_for_alert_rate(p_valid_cal, valid["date"], max_alerts_per_day=10.0)
    if waspada > siaga:
        waspada, siaga = siaga, waspada

    lgbm_metrics = {
        "valid": binary_metrics(y_valid, p_valid_cal),
        "test": binary_metrics(y_test, p_test_cal),
        "valid_at_threshold": threshold_metrics(y_valid, p_valid_cal, siaga),
        "test_at_threshold": threshold_metrics(y_test, p_test_cal, siaga),
        "precision_at_100": precision_at_k(y_test, p_test_cal, 100),
        "ece_valid": _ece(y_valid, p_valid_cal),
        "ece_test": _ece(y_test, p_test_cal),
        "lift_test": float(
            binary_metrics(y_test, p_test_cal)["pr_auc"] / max(y_test.mean(), 1e-9)
        ),
        "two_tier": two_tier_report(
            y_test,
            p_test_cal,
            test["date"],
            siaga_threshold=siaga,
            waspada_threshold=waspada,
        ),
        "event": _event_metrics(test, y_test, p_test_cal, siaga),
        "per_province": _grouped_pr_auc(test, p_test_cal, "province"),
        "per_month": _grouped_pr_auc(
            test.assign(month=test["date"].dt.month), p_test_cal, "month"
        ),
        "per_island": _grouped_pr_auc(
            test.assign(island=test["province"].map(ISLAND_MAP)), p_test_cal, "island"
        ),
        "bootstrap": _bootstrap_pr_auc(test, y_test, p_test_cal),
        "thresholds": {"siaga": siaga, "waspada": waspada},
        "calibration_method": calibration["method"],
    }

    # Baselines
    p_valid_clim = climatology_predict(train, valid)
    p_test_clim = climatology_predict(train, test)
    p_valid_hot, p_test_hot, _, _ = _fit_hotspot_only(
        train, valid, test, "hotspot_count"
    )
    p_valid_lr, p_test_lr, lr_model, lr_pre = _fit_lr(
        train, valid, test, numeric, categorical
    )
    baselines = {
        "climatology": {
            "valid": binary_metrics(y_valid, p_valid_clim),
            "test": binary_metrics(y_test, p_test_clim),
        },
        "hotspot_only": {
            "valid": binary_metrics(y_valid, p_valid_hot),
            "test": binary_metrics(y_test, p_test_hot),
        },
        "logistic": {
            "valid": binary_metrics(y_valid, p_valid_lr),
            "test": binary_metrics(y_test, p_test_lr),
        },
    }

    # Ablations
    ablations = {}
    for name, features_subset, train_frame, valid_frame, test_frame in [
        (
            "without_hotspot_count",
            [feature for feature in numeric if feature != "hotspot_count"],
            train,
            valid,
            test,
        ),
        (
            "without_province",
            numeric,
            train,
            valid,
            test,
        ),
        (
            "without_scar",
            [
                feature
                for feature in numeric
                if not feature.startswith("scar_") and feature != "days_since_scar"
            ],
            train,
            valid,
            test,
        ),
        (
            "f_early",
            numeric,
            early_train,
            early_valid,
            early_test,
        ),
    ]:
        categorical_subset = [] if name == "without_province" else categorical
        subset_pre = _fit_preprocessor(features_subset, categorical_subset, train_frame)
        subset_model = _fit_lgbm(
            best_params,
            subset_pre,
            train_frame,
            valid_frame,
            features_subset,
            categorical_subset,
        )
        subset_proba = _predict_lgbm(
            subset_model, subset_pre, test_frame, features_subset, categorical_subset
        )
        ablations[name] = {
            "features": len(features_subset) + len(categorical_subset),
            "valid": binary_metrics(
                valid_frame["label_d0_d2"].to_numpy(),
                _predict_lgbm(
                    subset_model,
                    subset_pre,
                    valid_frame,
                    features_subset,
                    categorical_subset,
                ),
            ),
            "test": binary_metrics(
                test_frame["label_d0_d2"].to_numpy(), subset_proba
            ),
        }

    spatial = _spatial_holdout(frame, numeric, categorical, best_params)

    run_id = pd.Timestamp.now(tz="UTC").strftime("%Y%m%dT%H%M%SZ")
    run_dir = ensure_dir(Path(model_dir) / run_id)
    artifact_run = ensure_dir(Path(artifact_dir) / run_id)
    joblib.dump(best_model, run_dir / "model.pkl")
    joblib.dump(preprocessor, run_dir / "preprocessor.pkl")
    joblib.dump(calibration, run_dir / "calibration.pkl")
    write_json(
        run_dir / "feature_list.json",
        {"features": features, "categorical": categorical},
    )
    write_json(
        run_dir / "thresholds.json",
        {
            "siaga": siaga,
            "waspada": waspada,
            "budget_siaga": 5.0,
            "budget_waspada": 10.0,
        },
    )
    write_json(
        run_dir / "label_definition.json",
        {
            "target": "label_d0_d2",
            "tiers": {"kuat": "0-3", "sedang": "4-7", "lemah": "8-14", "kandidat": ">14"},
            "positive": "kuat+sedang pada D..D+2",
        },
    )
    feature_names = features + categorical
    importance = pd.DataFrame(
        {
            "feature": feature_names,
            "gain": best_model.booster_.feature_importance(importance_type="gain"),
            "split": best_model.booster_.feature_importance(importance_type="split"),
        }
    ).sort_values("gain", ascending=False)
    importance.to_csv(run_dir / "importance.csv", index=False)

    predictions = test[["province", "date", "label_d0_d2"]].copy()
    predictions["proba"] = p_test_cal
    predictions["siaga"] = (p_test_cal >= siaga).astype(int)
    predictions["waspada"] = (p_test_cal >= waspada).astype(int)
    predictions.to_parquet(artifact_run / "predictions_test.parquet", index=False, engine="pyarrow")

    metrics = {
        "run_id": run_id,
        "split": {
            "train": {"rows": len(train), "positives": int(train["label_d0_d2"].sum())},
            "valid": {"rows": len(valid), "positives": int(valid["label_d0_d2"].sum())},
            "test": {"rows": len(test), "positives": int(test["label_d0_d2"].sum())},
        },
        "tuning": tuning,
        "best_params": best_params,
        "lgbm": lgbm_metrics,
        "baselines": baselines,
        "ablations": ablations,
        "spatial_holdout": spatial,
    }
    write_json(run_dir / "metrics.json", metrics)
    write_json(artifact_run / "metrics.json", metrics)
    metadata = {
        "run_id": run_id,
        "created_at": utc_now_iso(),
        "dataset": str(dataset_path),
        "config": str(config_path),
        "features": features,
        "categorical": categorical,
        "thresholds": {"siaga": siaga, "waspada": waspada},
        "calibration": calibration["method"],
    }
    write_json(run_dir / "metadata.json", metadata)
    LOGGER.info(
        "Selesai run %s | test PR-AUC %.4f | event recall %.3f",
        run_id,
        lgbm_metrics["test"]["pr_auc"],
        lgbm_metrics["event"]["event_recall"] or 0.0,
    )
    return metrics
