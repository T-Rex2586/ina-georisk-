"""Scoring script untuk Azure ML Managed Online Endpoint.

Dipakai juga untuk uji lokal:

    from src.deployment.score import init, run
    init("models/lgbm/<run_id>")
    run('{"data": [{"temp_mean": 27.0, ...}]}')
"""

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
_features: list[str] = []
_threshold = 0.5


def _is_model_dir(path: Path) -> bool:
    return (path / "model.pkl").is_file() and (path / "preprocessor.pkl").is_file()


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

    local = REPO_ROOT / "models" / "lgbm"
    runs = sorted(
        (path for path in local.iterdir() if path.is_dir()), key=lambda p: p.stat().st_mtime
    )
    if runs and _is_model_dir(runs[-1]):
        return runs[-1]
    raise FileNotFoundError("Model tidak ditemukan; panggil init(model_dir=...)")


def init(model_dir: str | Path | None = None) -> None:
    """Muat model, preprocessor, daftar fitur, dan ambang."""
    global _model, _preprocessor, _features, _threshold

    path = _locate(model_dir)
    _model = joblib.load(path / "model.pkl")
    _preprocessor = joblib.load(path / "preprocessor.pkl")
    _features = list(
        json.loads((path / "feature_list.json").read_text(encoding="utf-8"))["features"]
    )
    metadata = json.loads((path / "metadata.json").read_text(encoding="utf-8"))
    _threshold = float(metadata.get("threshold", 0.5))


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


def run(raw_data: Any) -> dict:
    """Kembalikan probabilitas risiko dan flag pada ambang yang dibekukan."""
    if _model is None or _preprocessor is None:
        init()

    rows = _rows(raw_data)
    if not rows:
        return {"predictions": [], "threshold": _threshold, "count": 0}

    frame = pd.DataFrame(rows)
    missing = [column for column in _features if column not in frame.columns]
    if missing:
        raise ValueError(f"Fitur hilang: {missing}")

    matrix = _preprocessor.transform_matrix(frame[_features])
    proba = _model.predict_proba(matrix)[:, 1]
    predictions = [
        {"risk_probability": round(float(value), 4), "risk_flag": int(value >= _threshold)}
        for value in np.asarray(proba)
    ]
    return {"predictions": predictions, "threshold": _threshold, "count": len(predictions)}
