"""Pengujian metrik evaluasi."""

from __future__ import annotations

import numpy as np

from src.training.evaluate import (
    best_threshold,
    binary_metrics,
    precision_at_k,
    threshold_metrics,
)


def test_binary_metrics_known_values() -> None:
    y = np.array([0, 0, 1, 1])
    p = np.array([0.1, 0.2, 0.8, 0.9])

    metrics = binary_metrics(y, p)

    assert metrics["roc_auc"] == 1.0
    assert metrics["pr_auc"] == 1.0
    assert metrics["rows"] == 4
    assert metrics["positives"] == 2


def test_threshold_selected_on_validation() -> None:
    y = np.array([0, 0, 1, 1])
    p = np.array([0.1, 0.3, 0.7, 0.9])

    threshold = best_threshold(y, p)
    at = threshold_metrics(y, p, threshold)

    assert 0.3 < threshold <= 0.7
    assert at["f1"] == 1.0


def test_precision_at_k() -> None:
    y = np.array([0, 1, 0, 1])
    p = np.array([0.1, 0.9, 0.2, 0.8])

    assert precision_at_k(y, p, k=2) == 1.0
    assert precision_at_k(y, p, k=4) == 0.5
