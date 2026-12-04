"""Azure Functions (Python v2) — GeoRisk D-D+2 model lean.

Endpoint:
    GET  /api/health          - status
    GET  /api/provinces       - daftar provinsi + centroid
    GET  /api/risk/latest     - 38 provinsi + rank/tier
    GET  /api/risk/history    - riwayat satu provinsi
    GET  /api/series          - data harian untuk grafik
    POST /api/predict         - batch fitur -> probability/rank/tier
"""

from __future__ import annotations

# ruff: noqa: E402, I001

import json
import logging
import os
import sys
import tempfile
import time
from datetime import UTC, datetime
from io import BytesIO
from pathlib import Path
from typing import Any

APP_ROOT = Path(__file__).resolve().parent
if str(APP_ROOT) not in sys.path:
    sys.path.insert(0, str(APP_ROOT))

import azure.functions as func
import pandas as pd
from azure.identity import DefaultAzureCredential
from azure.storage.blob import BlobServiceClient

from src.deployment.score_province import info, init, run

app = func.FunctionApp(http_auth_level=func.AuthLevel.FUNCTION)

_model_initialized = False
_latest_frame: pd.DataFrame | None = None
_latest_timestamp = 0.0
_history_frame: pd.DataFrame | None = None
_history_timestamp = 0.0
CACHE_TTL_SECONDS = 600
SERVING_PREFIX = os.environ.get("SERVING_PREFIX", "gold_v2/_serving")
MODEL_PATH = os.environ.get("MODEL_PATH", "models/province-d0d2/lean-20261204")
MODEL_FILES = [
    "model.pkl",
    "preprocessor.pkl",
    "calibration.pkl",
    "feature_list.json",
    "thresholds.json",
    "metadata.json",
    "metrics.json",
]


def _blob_service() -> BlobServiceClient:
    account_name = os.environ["MODEL_ACCOUNT"]
    return BlobServiceClient(
        account_url=f"https://{account_name}.blob.core.windows.net",
        credential=DefaultAzureCredential(),
    )


def load_model() -> None:
    global _model_initialized

    if _model_initialized:
        return

    container = _blob_service().get_container_client(os.environ["MODEL_CONTAINERS"])
    model_dir = Path(tempfile.gettempdir()) / "georisk-province-model"
    model_dir.mkdir(parents=True, exist_ok=True)
    for filename in MODEL_FILES:
        blob = container.get_blob_client(f"{MODEL_PATH}/{filename}")
        (model_dir / filename).write_bytes(blob.download_blob().readall())
    init(str(model_dir))
    _model_initialized = True
    logging.info("GeoRisk D-D+2 model loaded: %s", MODEL_PATH)


def _read_parquet(blob_name: str) -> pd.DataFrame:
    container = _blob_service().get_container_client(os.environ["MODEL_CONTAINERS"])
    blob = container.get_blob_client(blob_name)
    payload = blob.download_blob().readall()
    frame = pd.read_parquet(BytesIO(payload), engine="pyarrow")
    if "date" in frame.columns:
        frame["date"] = pd.to_datetime(frame["date"]).dt.normalize()
    return frame


def load_latest() -> pd.DataFrame:
    global _latest_frame, _latest_timestamp

    if _latest_frame is not None and (time.time() - _latest_timestamp) < CACHE_TTL_SECONDS:
        return _latest_frame
    _latest_frame = _read_parquet(f"{SERVING_PREFIX}/latest.parquet")
    _latest_timestamp = time.time()
    return _latest_frame


def load_history() -> pd.DataFrame:
    global _history_frame, _history_timestamp

    if _history_frame is not None and (time.time() - _history_timestamp) < CACHE_TTL_SECONDS:
        return _history_frame
    _history_frame = _read_parquet(f"{SERVING_PREFIX}/history.parquet")
    _history_timestamp = time.time()
    return _history_frame


def _clean(value: Any) -> Any:
    if value is None:
        return None
    if isinstance(value, (pd.Timestamp, datetime)):
        return value.strftime("%Y-%m-%d")
    if hasattr(value, "item"):
        value = value.item()
    if isinstance(value, float) and pd.isna(value):
        return None
    return value


def _score(frame: pd.DataFrame) -> dict:
    load_model()
    rows = frame.to_dict(orient="records")
    payload = {"data": [{key: _clean(value) for key, value in row.items()} for row in rows]}
    return run(payload)


def _items(result: dict) -> list[dict]:
    items = []
    for prediction in result.get("predictions", []):
        items.append(
            {
                "province": prediction.get("province"),
                "date": prediction.get("date"),
                "risk_probability": prediction.get("risk_probability"),
                "risk_flag": prediction.get("risk_flag"),
                "rank": prediction.get("rank"),
                "tier": prediction.get("tier"),
                "top_drivers": prediction.get("top_drivers", []),
            }
        )
    return items


@app.route(route="health", methods=["GET"], auth_level=func.AuthLevel.ANONYMOUS)
def health(req: func.HttpRequest) -> func.HttpResponse:
    return func.HttpResponse(
        json.dumps(
            {
                "status": "ok",
                "time": datetime.now(UTC).isoformat(),
                "model_path": MODEL_PATH,
                "serving_prefix": SERVING_PREFIX,
            }
        ),
        mimetype="application/json",
    )


@app.route(route="provinces", methods=["GET"], auth_level=func.AuthLevel.ANONYMOUS)
def provinces(req: func.HttpRequest) -> func.HttpResponse:
    latest = load_latest()
    columns = [column for column in ("province", "latitude", "longitude") if column in latest.columns]
    items = latest[columns].drop_duplicates("province").sort_values("province")
    return func.HttpResponse(
        json.dumps(items.to_dict(orient="records"), default=str),
        mimetype="application/json",
    )


def _risk_level(probability: float, tier: str) -> str:
    if probability >= 0.5:
        return "ekstrem"
    if tier == "SIAGA":
        return "tinggi"
    if tier == "WASPADA":
        return "sedang"
    return "rendah"


@app.route(route="risk", methods=["GET"], auth_level=func.AuthLevel.ANONYMOUS)
def risk_adapter(req: func.HttpRequest) -> func.HttpResponse:
    """Adapter kontrak UI: /api/risk?province=<kode|nama>."""
    try:
        province = req.params.get("province")
        if not province:
            return func.HttpResponse(
                json.dumps({"error": "Parameter 'province' wajib"}),
                status_code=400,
                mimetype="application/json",
            )
        latest = load_latest()
        target = str(province).strip()
        row = latest[latest["province"].astype(str).str.lower() == target.lower()]
        if row.empty and "province_id" in latest.columns:
            row = latest[latest["province_id"].astype(str) == target]
        if row.empty:
            return func.HttpResponse(
                json.dumps({"error": "Provinsi tidak ditemukan"}),
                status_code=404,
                mimetype="application/json",
            )
        result = _score(latest)
        name = str(row.iloc[0]["province"])
        code = str(row.iloc[0].get("province_id")) if "province_id" in row.columns else None
        prediction = next(
            (item for item in result.get("predictions", []) if item.get("province") == name),
            None,
        )
        if prediction is None:
            return func.HttpResponse(
                json.dumps({"error": "Prediksi tidak tersedia"}),
                status_code=404,
                mimetype="application/json",
            )
        probability = float(prediction.get("risk_probability") or 0.0)
        drivers = prediction.get("top_drivers") or []
        weight = round(1.0 / len(drivers), 3) if drivers else None
        payload = {
            "data": {
                "province": {"code": code, "name": name},
                "score": round(probability * 100, 1),
                "level": _risk_level(probability, str(prediction.get("tier"))),
                "confidence": round(probability, 4),
                "horizonDays": 3,
                "drivers": [
                    {"label": label, "weight": weight} for label in drivers
                ],
                "model": {
                    "name": "lgbm-province-lean",
                    "version": result.get("model_version"),
                    "trainedAt": None,
                },
            },
            "updatedAt": f"{result.get('valid_date')}T00:00:00Z",
        }
        return func.HttpResponse(
            json.dumps(payload, default=str), mimetype="application/json"
        )
    except Exception:
        logging.exception("risk adapter gagal")
        return func.HttpResponse(
            json.dumps({"error": "Gagal menghitung risiko"}),
            status_code=500,
            mimetype="application/json",
        )


@app.route(route="model/meta", methods=["GET"], auth_level=func.AuthLevel.ANONYMOUS)
def model_meta(req: func.HttpRequest) -> func.HttpResponse:
    try:
        load_model()
        meta = info()
        metrics = meta.get("metrics") or {}
        test = metrics.get("test") or {}
        payload = {
            "data": {
                "version": meta.get("model_version"),
                "trainedAt": meta.get("created_at"),
                "trainRows": None,
                "metrics": {
                    "pr_auc": test.get("pr_auc"),
                    "roc_auc": test.get("roc_auc"),
                    "brier": test.get("brier"),
                },
                "features": meta.get("features", []),
                "lastRun": {
                    "status": "succeeded",
                    "at": meta.get("created_at"),
                },
            }
        }
        return func.HttpResponse(
            json.dumps(payload, default=str), mimetype="application/json"
        )
    except Exception:
        logging.exception("model/meta gagal")
        return func.HttpResponse(
            json.dumps({"error": "Metadata model tidak tersedia"}),
            status_code=500,
            mimetype="application/json",
        )


@app.route(route="risk/latest", methods=["GET"], auth_level=func.AuthLevel.ANONYMOUS)
def risk_latest(req: func.HttpRequest) -> func.HttpResponse:
    try:
        latest = load_latest()
        result = _score(latest)
        items = _items(result)
        province = req.params.get("province")
        if province:
            items = [
                item
                for item in items
                if str(item.get("province", "")).lower() == province.lower()
            ]
        items = sorted(
            items, key=lambda item: item.get("rank") if item.get("rank") is not None else 999
        )
        payload = {
            "valid_date": result.get("valid_date"),
            "horizon": result.get("horizon", "D0-D2"),
            "model_version": result.get("model_version"),
            "topk": result.get("topk"),
            "count": len(items),
            "predictions": items,
            "items": items,
        }
        return func.HttpResponse(
            json.dumps(payload, default=str), mimetype="application/json"
        )
    except Exception as exc:
        logging.exception("risk/latest gagal")
        return func.HttpResponse(
            json.dumps({"error": "Gagal menghitung risiko", "detail": str(exc)}),
            status_code=500,
            mimetype="application/json",
        )


@app.route(route="risk/history", methods=["GET"], auth_level=func.AuthLevel.ANONYMOUS)
def risk_history(req: func.HttpRequest) -> func.HttpResponse:
    try:
        province = req.params.get("province")
        if not province:
            return func.HttpResponse(
                json.dumps({"error": "Parameter 'province' wajib"}),
                status_code=400,
                mimetype="application/json",
            )
        days = int(req.params.get("days", "30"))
        history = load_history()
        frame = history[history["province"].str.lower() == province.lower()].copy()
        frame = frame.sort_values("date").tail(days)
        if frame.empty:
            return func.HttpResponse(
                json.dumps({"error": "Data tidak ditemukan"}),
                status_code=404,
                mimetype="application/json",
            )
        result = _score(frame)
        points = []
        for prediction, row in zip(
            result.get("predictions", []), frame.itertuples(index=False), strict=False
        ):
            points.append(
                {
                    "date": _clean(row.date),
                    "risk_probability": prediction.get("risk_probability"),
                    "risk_flag": prediction.get("risk_flag"),
                    "tier": prediction.get("tier"),
                    "actual_d0_d2": _clean(getattr(row, "label_d0_d2", None)),
                }
            )
        return func.HttpResponse(
            json.dumps(
                {
                    "province": province,
                    "days": len(points),
                    "points": points,
                    "model_version": result.get("model_version"),
                },
                default=str,
            ),
            mimetype="application/json",
        )
    except Exception:
        logging.exception("risk/history gagal")
        return func.HttpResponse(
            json.dumps({"error": "Gagal menghitung riwayat"}),
            status_code=500,
            mimetype="application/json",
        )


@app.route(route="series", methods=["GET"], auth_level=func.AuthLevel.ANONYMOUS)
def series(req: func.HttpRequest) -> func.HttpResponse:
    try:
        province = req.params.get("province")
        if not province:
            return func.HttpResponse(
                json.dumps({"error": "Parameter 'province' wajib"}),
                status_code=400,
                mimetype="application/json",
            )
        metrics = [
            item.strip()
            for item in (
                req.params.get("metrics") or "hotspot_count,frp_max,scar_pixels_30d"
            ).split(",")
            if item.strip()
        ]
        history = load_history()
        unknown = [metric for metric in metrics if metric not in history.columns]
        if unknown:
            return func.HttpResponse(
                json.dumps({"error": f"Metrik tidak dikenal: {unknown}"}),
                status_code=400,
                mimetype="application/json",
            )
        frame = history[history["province"].str.lower() == province.lower()].copy()
        start = req.params.get("start")
        end = req.params.get("end")
        if start:
            frame = frame[frame["date"] >= pd.Timestamp(start)]
        if end:
            frame = frame[frame["date"] <= pd.Timestamp(end)]
        frame = frame.sort_values("date")
        points = []
        for row in frame.itertuples(index=False):
            point = {"date": _clean(row.date)}
            for metric in metrics:
                point[metric] = _clean(getattr(row, metric))
            points.append(point)
        return func.HttpResponse(
            json.dumps({"province": province, "metrics": metrics, "points": points}, default=str),
            mimetype="application/json",
        )
    except Exception:
        logging.exception("series gagal")
        return func.HttpResponse(
            json.dumps({"error": "Gagal mengambil data"}),
            status_code=500,
            mimetype="application/json",
        )


@app.route(route="predict", methods=["POST"])
def predict(req: func.HttpRequest) -> func.HttpResponse:
    try:
        payload = req.get_json()
        load_model()
        result = run(payload)
        return func.HttpResponse(
            json.dumps(result, default=str),
            status_code=200,
            mimetype="application/json",
        )
    except ValueError as exc:
        return func.HttpResponse(
            json.dumps({"error": str(exc)}),
            status_code=400,
            mimetype="application/json",
        )
    except Exception:
        logging.exception("Prediction endpoint failed.")
        return func.HttpResponse(
            json.dumps({"error": "Prediction service failed."}),
            status_code=500,
            mimetype="application/json",
        )
