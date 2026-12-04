"""Pemilihan ambang dua tingkat (Siaga/Waspada) dan metrik operasional.

Siaga: precision tinggi, alert sedikit, untuk aksi cepat.
Waspada: recall tinggi, watchlist, untuk menahan false negative.
"""

from __future__ import annotations

import numpy as np
import pandas as pd
from sklearn.metrics import precision_recall_curve


def _curve(
    y_true: np.ndarray, proba: np.ndarray
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    precision, recall, thresholds = precision_recall_curve(y_true, proba)
    return precision[:-1], recall[:-1], thresholds


def select_threshold_for_precision(
    y_true: np.ndarray,
    proba: np.ndarray,
    *,
    min_precision: float = 0.6,
    min_alerts: int = 10,
) -> float | None:
    """Ambang terendah yang memenuhi precision minimum, dengan recall terbesar."""
    precision, recall, thresholds = _curve(y_true, proba)
    alerts = recall * len(y_true)
    valid = (precision >= min_precision) & (alerts >= min_alerts)
    if not valid.any():
        return None
    score = np.where(valid, recall, -1.0)
    return float(thresholds[int(np.argmax(score))])


def select_threshold_for_recall(
    y_true: np.ndarray,
    proba: np.ndarray,
    *,
    min_recall: float = 0.85,
    max_alerts: int | None = None,
) -> float | None:
    """Ambang tertinggi yang masih memenuhi recall minimum (precision terbesar)."""
    precision, recall, thresholds = _curve(y_true, proba)
    alerts = recall * len(y_true)
    valid = recall >= min_recall
    if max_alerts is not None:
        valid &= alerts <= max_alerts
    if not valid.any():
        return None
    score = np.where(valid, precision, -1.0)
    return float(thresholds[int(np.argmax(score))])


def select_threshold_for_alert_rate(
    proba: np.ndarray,
    dates: pd.Series | np.ndarray,
    *,
    max_alerts_per_day: float,
) -> float:
    """Ambang tertinggi yang menjaga rata-rata alert per hari di bawah anggaran.

    Dipakai untuk memilih ambang operasional saat prevalensi antar-tahun berubah.
    """
    proba = np.asarray(proba)
    date_series = pd.to_datetime(pd.Series(dates)).dt.normalize()
    n_days = max(int(date_series.nunique()), 1)
    candidates = np.unique(np.quantile(proba, np.linspace(0.5, 0.9999, 500)))
    for threshold in candidates:
        alerts_per_day = float((proba >= threshold).sum() / n_days)
        if alerts_per_day <= max_alerts_per_day:
            return float(threshold)
    return float(candidates.max())


def threshold_report(
    y_true: np.ndarray,
    proba: np.ndarray,
    dates: pd.Series | np.ndarray,
    threshold: float,
    *,
    window_days: int = 1,
) -> dict[str, float | int | None]:
    y_true = np.asarray(y_true).astype(int)
    proba = np.asarray(proba)
    predicted = (proba >= threshold).astype(int)
    tp = int(((predicted == 1) & (y_true == 1)).sum())
    fp = int(((predicted == 1) & (y_true == 0)).sum())
    fn = int(((predicted == 0) & (y_true == 1)).sum())
    tn = int(((predicted == 0) & (y_true == 0)).sum())
    precision = tp / (tp + fp) if (tp + fp) else 0.0
    recall = tp / (tp + fn) if (tp + fn) else 0.0
    f1 = 2 * precision * recall / (precision + recall) if (precision + recall) else 0.0
    beta = 2.0
    f2 = (
        (1 + beta**2) * precision * recall / (beta**2 * precision + recall)
        if (beta**2 * precision + recall)
        else 0.0
    )
    date_series = pd.to_datetime(pd.Series(dates))
    n_days = max(int(date_series.dt.normalize().nunique()), 1)
    prevalence = float(y_true.mean()) if len(y_true) else 0.0
    event = _window_event_metrics(
        predicted, y_true, date_series.to_numpy(), window_days=window_days
    )
    return {
        "threshold": float(threshold),
        "precision": float(precision),
        "recall": float(recall),
        "f1": float(f1),
        "f2": float(f2),
        "tp": tp,
        "fp": fp,
        "fn": fn,
        "tn": tn,
        "predicted_positive_rate": float(predicted.mean()),
        "alerts": int(predicted.sum()),
        "alerts_per_day": round(float(predicted.sum() / n_days), 3),
        "prevalence": round(prevalence, 4),
        "lift_precision": round(float(precision / prevalence), 3) if prevalence else None,
        "event_recall": event["event_recall"],
        "event_precision": event["event_precision"],
        "false_alarm_days": event["false_alarm_days"],
    }


def _window_event_metrics(
    predicted: np.ndarray,
    actual: np.ndarray,
    dates: np.ndarray,
    *,
    window_days: int = 1,
) -> dict[str, float | int | None]:
    actual_dates = dates[actual == 1]
    predicted_dates = dates[predicted == 1]
    if actual_dates.size == 0:
        return {"event_recall": None, "event_precision": None, "false_alarm_days": 0}
    hits = 0
    for date in actual_dates:
        if predicted_dates.size and np.min(
            np.abs((predicted_dates - date) / np.timedelta64(1, "D"))
        ) <= window_days:
            hits += 1
    false_alarms = 0
    for date in predicted_dates:
        if np.min(np.abs((actual_dates - date) / np.timedelta64(1, "D"))) > window_days:
            false_alarms += 1
    return {
        "event_recall": round(float(hits / actual_dates.size), 4),
        "event_precision": round(
            float((predicted_dates.size - false_alarms) / predicted_dates.size), 4
        )
        if predicted_dates.size
        else None,
        "false_alarm_days": int(false_alarms),
    }


def two_tier_report(
    y_true: np.ndarray,
    proba: np.ndarray,
    dates: pd.Series | np.ndarray,
    *,
    siaga_threshold: float,
    waspada_threshold: float,
    window_days: int = 1,
) -> dict[str, dict]:
    if waspada_threshold > siaga_threshold:
        raise ValueError("Ambang Waspada harus <= Siaga")
    return {
        "siaga": threshold_report(
            y_true, proba, dates, siaga_threshold, window_days=window_days
        ),
        "waspada": threshold_report(
            y_true, proba, dates, waspada_threshold, window_days=window_days
        ),
    }
