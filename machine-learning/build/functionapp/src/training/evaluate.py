"""Metrik evaluasi, pemilihan ambang, dan laporan terkelompok."""

from __future__ import annotations

import numpy as np
import pandas as pd
from sklearn.metrics import (
    average_precision_score,
    brier_score_loss,
    log_loss,
    precision_recall_curve,
    precision_recall_fscore_support,
    roc_auc_score,
)


def binary_metrics(y_true: np.ndarray, proba: np.ndarray) -> dict[str, float]:
    y_true = np.asarray(y_true)
    proba = np.asarray(proba)
    metrics = {
        "pr_auc": float(average_precision_score(y_true, proba)),
        "roc_auc": float(roc_auc_score(y_true, proba)),
        "brier": float(brier_score_loss(y_true, proba)),
        "log_loss": float(log_loss(y_true, np.clip(proba, 1e-6, 1 - 1e-6))),
        "positives": int(y_true.sum()),
        "rows": int(len(y_true)),
    }
    return metrics


def best_threshold(y_true: np.ndarray, proba: np.ndarray) -> float:
    """Ambang dengan F1 terbaik pada data validasi."""
    precision, recall, thresholds = precision_recall_curve(y_true, proba)
    f1 = np.divide(
        2 * precision * recall,
        precision + recall,
        out=np.zeros_like(precision),
        where=(precision + recall) > 0,
    )
    index = int(np.argmax(f1[:-1])) if len(thresholds) else 0
    return float(thresholds[index]) if len(thresholds) else 0.5


def threshold_metrics(y_true: np.ndarray, proba: np.ndarray, threshold: float) -> dict[str, float]:
    predicted = (np.asarray(proba) >= threshold).astype(int)
    precision, recall, f1, _ = precision_recall_fscore_support(
        y_true, predicted, average="binary", zero_division=0
    )
    return {
        "threshold": float(threshold),
        "precision": float(precision),
        "recall": float(recall),
        "f1": float(f1),
        "predicted_positive_rate": float(predicted.mean()),
    }


def precision_at_k(y_true: np.ndarray, proba: np.ndarray, k: int = 100) -> float:
    y_true = np.asarray(y_true)
    proba = np.asarray(proba)
    k = min(k, len(proba))
    if k == 0:
        return 0.0
    top = np.argsort(proba)[-k:]
    return float(y_true[top].mean())


def calibration_table(
    y_true: np.ndarray, proba: np.ndarray, bins: int = 10
) -> list[dict[str, float]]:
    frame = pd.DataFrame({"y": y_true, "p": proba})
    frame["bin"] = pd.cut(frame["p"], bins=bins, include_lowest=True)
    grouped = frame.groupby("bin", observed=True).agg(
        count=("y", "size"), mean_predicted=("p", "mean"), observed=("y", "mean")
    )
    return [
        {
            "bin": str(index),
            "count": int(row["count"]),
            "mean_predicted": float(row["mean_predicted"]),
            "observed": float(row["observed"]),
        }
        for index, row in grouped.iterrows()
    ]


def grouped_metrics(
    frame: pd.DataFrame, proba: np.ndarray, group: str
) -> dict[str, dict[str, float]]:
    work = frame.copy()
    work["_proba"] = proba
    result: dict[str, dict[str, float]] = {}
    for value, group_frame in work.groupby(group, observed=True):
        y = group_frame["target_fire_risk_next_day"].to_numpy()
        p = group_frame["_proba"].to_numpy()
        record = {"rows": int(len(y)), "positives": int(y.sum())}
        if 0 < y.sum() < len(y):
            record["pr_auc"] = float(average_precision_score(y, p))
            record["roc_auc"] = float(roc_auc_score(y, p))
        result[str(value)] = record
    return result
