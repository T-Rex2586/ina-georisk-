"""Azure Functions (Python v2) untuk GeoRisk.

Endpoint:
    POST /api/predict          - prediksi dari 27 fitur (butuh function key)
    GET  /api/health           - status service
    GET  /api/provinces        - daftar provinsi + koordinat
    GET  /api/risk/latest      - risiko terbaru (semua / satu provinsi)
    GET  /api/risk/history     - skor harian dalam rentang
    GET  /api/series           - data harian untuk grafik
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

# Flex Consumption tidak selalu menaruh /home/site/wwwroot di sys.path.
APP_ROOT = Path(__file__).resolve().parent
if str(APP_ROOT) not in sys.path:
    sys.path.insert(0, str(APP_ROOT))

import azure.functions as func
import pandas as pd
from azure.identity import DefaultAzureCredential
from azure.storage.blob import BlobServiceClient

from src.deployment.score import init, run

app = func.FunctionApp(http_auth_level=func.AuthLevel.FUNCTION)

_model_initialized = False
_features: list[str] = []
_gold_frame: pd.DataFrame | None = None
_gold_timestamp = 0.0
_latest_frame_cache: pd.DataFrame | None = None
_latest_timestamp = 0.0
GOLD_TTL_SECONDS = 600
GOLD_PREFIX = "gold/ml_georisk_features"
SERVING_PREFIX = "gold/_serving"

MODEL_FILES = [
    "model.pkl",
    "preprocessor.pkl",
    "feature_list.json",
    "metadata.json",
]


def _blob_service() -> BlobServiceClient:
    account_name = os.environ["MODEL_ACCOUNT"]
    return BlobServiceClient(
        account_url=f"https://{account_name}.blob.core.windows.net",
        credential=DefaultAzureCredential(),
    )


def load_model() -> None:
    """Unduh artefak model dari Azure Blob lalu inisialisasi scorer."""
    global _model_initialized, _features

    if _model_initialized:
        return

    container_name = os.environ["MODEL_CONTAINERS"]
    model_prefix = os.environ.get("MODEL_PATH", "models/lgbm/20261201T050749Z")

    container_client = _blob_service().get_container_client(container_name)
    model_dir = Path(tempfile.gettempdir()) / "georisk-model"
    model_dir.mkdir(parents=True, exist_ok=True)

    for filename in MODEL_FILES:
        blob = container_client.get_blob_client(f"{model_prefix}/{filename}")
        (model_dir / filename).write_bytes(blob.download_blob().readall())

    _features = json.loads((model_dir / "feature_list.json").read_text(encoding="utf-8"))["features"]
    init(str(model_dir))
    _model_initialized = True
    logging.info("GeoRisk model loaded (%d fitur).", len(_features))


def load_gold() -> pd.DataFrame:
    """Muat tabel gold dari blob (cache 10 menit).

    Utamakan bundel serving (satu file) agar cold start cepat; fallback ke
    partisi Parquet bila bundel belum ada.
    """
    global _gold_frame, _gold_timestamp

    if _gold_frame is not None and (time.time() - _gold_timestamp) < GOLD_TTL_SECONDS:
        return _gold_frame

    container_name = os.environ["MODEL_CONTAINERS"]
    container_client = _blob_service().get_container_client(container_name)

    serving = container_client.get_blob_client(f"{SERVING_PREFIX}/history.parquet")
    if serving.exists():
        payload = serving.download_blob().readall()
        frame = pd.read_parquet(BytesIO(payload), engine="pyarrow")
    else:
        frames: list[pd.DataFrame] = []
        for blob in container_client.list_blobs(name_starts_with=f"{GOLD_PREFIX}/"):
            if not blob.name.endswith(".parquet"):
                continue
            payload = container_client.get_blob_client(blob.name).download_blob().readall()
            frames.append(pd.read_parquet(BytesIO(payload), engine="pyarrow"))
        if not frames:
            raise RuntimeError("Tabel gold tidak ditemukan di storage.")
        frame = pd.concat(frames, ignore_index=True)

    frame["date"] = pd.to_datetime(frame["date"]).dt.normalize()
    _gold_frame = frame
    _gold_timestamp = time.time()
    logging.info("Gold dimuat: %d baris.", len(frame))
    return frame


def load_latest() -> pd.DataFrame:
    """Muat hanya baris tanggal terakhir (file kecil, untuk /risk/latest)."""
    global _latest_frame_cache, _latest_timestamp

    if _latest_frame_cache is not None and (time.time() - _latest_timestamp) < GOLD_TTL_SECONDS:
        return _latest_frame_cache

    container_name = os.environ["MODEL_CONTAINERS"]
    container_client = _blob_service().get_container_client(container_name)
    blob = container_client.get_blob_client(f"{SERVING_PREFIX}/latest.parquet")
    if blob.exists():
        payload = blob.download_blob().readall()
        frame = pd.read_parquet(BytesIO(payload), engine="pyarrow")
        frame["date"] = pd.to_datetime(frame["date"]).dt.normalize()
    else:
        gold = load_gold()
        latest_date = gold["date"].max()
        frame = gold[gold["date"] == latest_date].copy()

    _latest_frame_cache = frame
    _latest_timestamp = time.time()
    return frame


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


def _score_rows(frame: pd.DataFrame) -> dict:
    load_model()
    rows = frame[_features].to_dict(orient="records")
    payload = {"data": [{key: _clean(value) for key, value in row.items()} for row in rows]}
    return run(payload)


def _latest_frame() -> pd.DataFrame:
    return load_latest().copy()


@app.route(route="health", methods=["GET"], auth_level=func.AuthLevel.ANONYMOUS)
def health(req: func.HttpRequest) -> func.HttpResponse:
    return func.HttpResponse(
        json.dumps({"status": "ok", "time": datetime.now(UTC).isoformat()}),
        mimetype="application/json",
    )


@app.route(route="provinces", methods=["GET"], auth_level=func.AuthLevel.ANONYMOUS)
def provinces(req: func.HttpRequest) -> func.HttpResponse:
    gold = load_gold()
    items = (
        gold[["location", "province", "latitude", "longitude"]]
        .drop_duplicates(subset=["location"])
        .sort_values("location")
    )
    payload = [
        {
            "province": row.location,
            "latitude": _clean(row.latitude),
            "longitude": _clean(row.longitude),
        }
        for row in items.itertuples(index=False)
    ]
    return func.HttpResponse(json.dumps(payload), mimetype="application/json")


@app.route(route="risk/latest", methods=["GET"], auth_level=func.AuthLevel.ANONYMOUS)
def risk_latest(req: func.HttpRequest) -> func.HttpResponse:
    try:
        frame = _latest_frame()
        province = req.params.get("province")
        if province:
            frame = frame[frame["location"].str.lower() == province.lower()]

        if frame.empty:
            return func.HttpResponse(
                json.dumps({"error": "Provinsi tidak ditemukan"}),
                status_code=404,
                mimetype="application/json",
            )

        result = _score_rows(frame)
        items = []
        for row, prediction in zip(frame.itertuples(index=False), result["predictions"], strict=True):
            items.append(
                {
                    "province": row.location,
                    "latitude": _clean(row.latitude),
                    "longitude": _clean(row.longitude),
                    "date": _clean(row.date),
                    "risk_probability": prediction["risk_probability"],
                    "risk_flag": prediction["risk_flag"],
                }
            )
        payload = {
            "as_of": _clean(frame["date"].max()),
            "threshold": result["threshold"],
            "count": len(items),
            "items": items,
        }
        return func.HttpResponse(json.dumps(payload), mimetype="application/json")
    except Exception:
        logging.exception("risk/latest gagal")
        return func.HttpResponse(
            json.dumps({"error": "Gagal menghitung risiko"}),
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

        gold = load_gold()
        frame = gold[gold["location"].str.lower() == province.lower()].copy()
        start = req.params.get("start")
        end = req.params.get("end")
        if start:
            frame = frame[frame["date"] >= pd.Timestamp(start)]
        if end:
            frame = frame[frame["date"] <= pd.Timestamp(end)]
        frame = frame.sort_values("date")
        if frame.empty:
            return func.HttpResponse(
                json.dumps({"error": "Data tidak ditemukan"}),
                status_code=404,
                mimetype="application/json",
            )

        result = _score_rows(frame)
        points = []
        for row, prediction in zip(frame.itertuples(index=False), result["predictions"], strict=True):
            actual = row.target_fire_risk_next_day
            points.append(
                {
                    "date": _clean(row.date),
                    "risk_probability": prediction["risk_probability"],
                    "risk_flag": prediction["risk_flag"],
                    "actual_next_day": None if pd.isna(actual) else int(actual),
                }
            )
        return func.HttpResponse(
            json.dumps({"province": frame["location"].iloc[0], "points": points}),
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
            for item in (req.params.get("metrics") or "pm2_5_mean,us_aqi_max,hotspot_count_50km").split(",")
            if item.strip()
        ]
        gold = load_gold()
        unknown = [metric for metric in metrics if metric not in gold.columns]
        if unknown:
            return func.HttpResponse(
                json.dumps({"error": f"Metrik tidak dikenal: {unknown}"}),
                status_code=400,
                mimetype="application/json",
            )

        frame = gold[gold["location"].str.lower() == province.lower()].copy()
        start = req.params.get("start")
        end = req.params.get("end")
        if start:
            frame = frame[frame["date"] >= pd.Timestamp(start)]
        if end:
            frame = frame[frame["date"] <= pd.Timestamp(end)]
        frame = frame.sort_values("date")
        if frame.empty:
            return func.HttpResponse(
                json.dumps({"error": "Data tidak ditemukan"}),
                status_code=404,
                mimetype="application/json",
            )

        points = []
        for row in frame.itertuples(index=False):
            point = {"date": _clean(row.date)}
            for metric in metrics:
                point[metric] = _clean(getattr(row, metric))
            points.append(point)

        return func.HttpResponse(
            json.dumps({"province": frame["location"].iloc[0], "metrics": metrics, "points": points}),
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
