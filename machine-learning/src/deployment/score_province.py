"""Scoring model provinsi D-D+2 (lean) untuk Azure Function App."""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd

REPO_ROOT = Path(__file__).resolve().parents[2]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

_model = None
_preprocessor = None
_calibration = None
_features: list[str] = []
_topk = {
    "siaga": 5,
    "waspada": 10,
    "min_probability_siaga": 0.10,
    "min_probability_waspada": 0.05,
}
_metadata: dict[str, Any] = {}
_metrics: dict[str, Any] = {}


def _is_model_dir(path: Path) -> bool:
    return (
        (path / "model.pkl").is_file()
        and (path / "preprocessor.pkl").is_file()
        and (path / "feature_list.json").is_file()
    )


def _locate(explicit: str | Path | None = None) -> Path:
    if explicit is not None:
        candidate = Path(explicit)
        if _is_model_dir(candidate):
            return candidate
        raise FileNotFoundError(f"Model tidak lengkap di {candidate}")

    env = os.environ.get("AZUREML_MODEL_DIR")
    if env:
        base = Path(env)
        for candidate in [base, *base.rglob("*")]:
            if candidate.is_dir() and _is_model_dir(candidate):
                return candidate
        raise FileNotFoundError(f"model.pkl tidak ditemukan di AZUREML_MODEL_DIR={base}")

    local = REPO_ROOT / "models" / "lgbm_province_lean" / "lean-20261204"
    if _is_model_dir(local):
        return local
    raise FileNotFoundError("Model tidak ditemukan; panggil init(model_dir=...)")


def init(model_dir: str | Path | None = None) -> None:
    global _model, _preprocessor, _calibration, _features, _topk, _metadata, _metrics

    path = _locate(model_dir)
    _model = joblib.load(path / "model.pkl")
    _preprocessor = joblib.load(path / "preprocessor.pkl")
    calibration_path = path / "calibration.pkl"
    _calibration = joblib.load(calibration_path) if calibration_path.is_file() else None
    _features = list(
        json.loads((path / "feature_list.json").read_text(encoding="utf-8"))["features"]
    )
    thresholds_path = path / "thresholds.json"
    if thresholds_path.is_file():
        payload = json.loads(thresholds_path.read_text(encoding="utf-8"))
        _topk = {
            "siaga": int(payload.get("topk_siaga", 5)),
            "waspada": int(payload.get("topk_waspada", 10)),
            "min_probability_siaga": float(
                payload.get("min_probability_siaga", 0.10)
            ),
            "min_probability_waspada": float(
                payload.get("min_probability_waspada", 0.05)
            ),
        }
    metadata_path = path / "metadata.json"
    _metadata = (
        json.loads(metadata_path.read_text(encoding="utf-8"))
        if metadata_path.is_file()
        else {}
    )
    _metadata.setdefault("model_version", path.name)
    metrics_path = path / "metrics.json"
    _metrics = (
        json.loads(metrics_path.read_text(encoding="utf-8"))
        if metrics_path.is_file()
        else {}
    )


def info() -> dict[str, Any]:
    """Metadata model untuk endpoint /api/model/meta."""
    if _model is None:
        init()
    return {
        "model_version": _metadata.get("model_version"),
        "created_at": _metadata.get("created_at"),
        "features": _features,
        "metrics": _metrics,
        "calibration": _calibration.get("method") if _calibration else None,
        "topk": _topk,
    }


def _rows(payload: Any) -> list[dict]:
    if isinstance(payload, (str, bytes)):
        payload = json.loads(payload)
    if isinstance(payload, dict):
        if "data" in payload:
            payload = payload["data"]
        elif "input_data" in payload:
            payload = payload["input_data"]
        else:
            payload = [payload]
    if isinstance(payload, dict):
        payload = [payload]
    if not isinstance(payload, list):
        raise ValueError("Payload harus list atau object dengan kunci 'data'")
    return payload


def _calibrated(proba: np.ndarray) -> np.ndarray:
    if _calibration is None:
        return np.clip(proba, 0, 1)
    method = _calibration.get("method")
    model = _calibration.get("model")
    if method == "platt":
        return np.clip(model.predict_proba(proba.reshape(-1, 1))[:, 1], 0, 1)
    return np.clip(model.predict(proba), 0, 1)


def _contributions(matrix: np.ndarray) -> np.ndarray | None:
    try:
        return np.asarray(_model.booster_.predict(matrix, pred_contrib=True))
    except Exception:  # noqa: BLE001 - penjelasan opsional
        return None


def _top_drivers(
    contributions: np.ndarray | None, row_index: int, top_n: int = 3
) -> list[str]:
    if contributions is None:
        return []
    values = contributions[row_index][: len(_features)]
    order = np.argsort(-np.abs(values))[:top_n]
    return [_features[int(index)] for index in order]


def run(raw_data: Any) -> dict[str, Any]:
    if _model is None or _preprocessor is None:
        init()

    rows = _rows(raw_data)
    if not rows:
        return {
            "predictions": [],
            "topk": _topk,
            "model_version": _metadata.get("model_version"),
            "horizon": "D0-D2",
            "count": 0,
        }

    frame = pd.DataFrame(rows)
    missing = [column for column in _features if column not in frame.columns]
    if missing:
        raise ValueError(f"Fitur hilang: {missing}")

    matrix = _preprocessor.transform_matrix(frame[_features])
    proba = _calibrated(np.asarray(_model.predict_proba(matrix))[:, 1])

    batch = len(rows) > 1
    if batch:
        ranks = np.empty(len(proba), dtype=int)
        if "date" in frame.columns and frame["date"].nunique() > 1:
            for indices in frame.groupby("date").indices.values():
                positions = np.asarray(indices, dtype=int)
                order = positions[np.argsort(-proba[positions])]
                ranks[order] = np.arange(1, len(order) + 1)
        else:
            order = np.argsort(-proba)
            ranks[order] = np.arange(1, len(proba) + 1)
    else:
        ranks = np.ones(len(proba), dtype=int)
    contributions = _contributions(matrix) if len(rows) <= 5000 else None

    predictions = []
    for index, value in enumerate(proba):
        rank = int(ranks[index])
        if (
            batch
            and rank <= _topk["siaga"]
            and value >= _topk["min_probability_siaga"]
        ):
            tier = "SIAGA"
        elif (
            batch
            and rank <= _topk["waspada"]
            and value >= _topk["min_probability_waspada"]
        ):
            tier = "WASPADA"
        else:
            tier = "NORMAL"
        row = rows[index]
        predictions.append(
            {
                "province": row.get("province"),
                "date": row.get("date"),
                "risk_probability": round(float(value), 4),
                "risk_flag": int(tier == "SIAGA"),
                "rank": rank if batch else None,
                "tier": tier,
                "top_drivers": _top_drivers(contributions, index),
            }
        )

    valid_date = rows[0].get("date") if rows else None
    return {
        "predictions": predictions,
        "topk": _topk,
        "model_version": _metadata.get("model_version"),
        "horizon": "D0-D2",
        "valid_date": valid_date,
        "count": len(predictions),
    }
