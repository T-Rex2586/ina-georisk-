"""Baseline wajib sebelum LightGBM."""

from __future__ import annotations

import numpy as np
from sklearn.linear_model import LogisticRegression

from src.shared.configs import TrainConfig
from src.training.dataset import DatasetSplit
from src.training.evaluate import best_threshold, binary_metrics, threshold_metrics
from src.training.preprocess import build_linear_preprocessor


def _score_block(
    y_valid: np.ndarray, p_valid: np.ndarray, y_test: np.ndarray, p_test: np.ndarray
) -> dict:
    threshold = best_threshold(y_valid, p_valid)
    return {
        "valid": binary_metrics(y_valid, p_valid),
        "test": binary_metrics(y_test, p_test),
        "valid_at_threshold": threshold_metrics(y_valid, p_valid, threshold),
        "test_at_threshold": threshold_metrics(y_test, p_test, threshold),
    }


def run_baselines(split: DatasetSplit, config: TrainConfig) -> dict[str, dict]:
    y_train = split.train["target_fire_risk_next_day"].to_numpy()
    y_valid = split.valid["target_fire_risk_next_day"].to_numpy()
    y_test = split.test["target_fire_risk_next_day"].to_numpy()

    results: dict[str, dict] = {}

    # 1. Dummy: peluang konstan sebesar laju positif train.
    prior = float(y_train.mean())
    results["dummy_prior"] = _score_block(
        y_valid, np.full(len(y_valid), prior), y_test, np.full(len(y_test), prior)
    )

    # 2. Persistensi: hanya hotspot_count_50km.
    from sklearn.preprocessing import StandardScaler

    scaler = StandardScaler()
    x_train = scaler.fit_transform(split.train[["hotspot_count_50km"]])
    x_valid = scaler.transform(split.valid[["hotspot_count_50km"]])
    x_test = scaler.transform(split.test[["hotspot_count_50km"]])
    single_model = LogisticRegression(max_iter=1000, random_state=42)
    single_model.fit(x_train, y_train)
    results["hotspot_only"] = _score_block(
        y_valid,
        single_model.predict_proba(x_valid)[:, 1],
        y_test,
        single_model.predict_proba(x_test)[:, 1],
    )

    # 3. Logistic Regression penuh.
    linear = build_linear_preprocessor(config.numeric_features, config.categorical_features)
    x_train = linear.transformer.fit_transform(split.train[list(linear.feature_names)])
    x_valid = linear.transformer.transform(split.valid[list(linear.feature_names)])
    x_test = linear.transformer.transform(split.test[list(linear.feature_names)])
    model = LogisticRegression(max_iter=2000, random_state=42)
    model.fit(x_train, y_train)
    results["logistic"] = _score_block(
        y_valid,
        model.predict_proba(x_valid)[:, 1],
        y_test,
        model.predict_proba(x_test)[:, 1],
    )

    return results
