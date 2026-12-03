"""Pembentukan lapisan silver dari bronze (lokal, pandas).

Logika mengikuti `bronze_to_silver` di Synapse: casting tipe, filter kunci,
dedup berdasarkan kunci natural, lalu tulis Parquet berpartisi tahun/bulan.
"""

from __future__ import annotations

import logging
from pathlib import Path

import pandas as pd

from src.data.backfill.contracts import get_contract
from src.shared.io import ensure_dir, utc_now_iso, write_json

LOGGER = logging.getLogger("silver")

SOURCES = ("air_quality", "weather", "firms", "mcd_burned_scar")

AQ_NUMERIC = (
    "pm10",
    "pm2_5",
    "carbon_monoxide",
    "nitrogen_dioxide",
    "sulphur_dioxide",
    "ozone",
)

WEATHER_NUMERIC = (
    "temperature_2m",
    "relative_humidity_2m",
    "precipitation",
    "wind_speed_10m",
    "wind_direction_10m",
    "surface_pressure",
)


def read_bronze(root: Path, source: str) -> pd.DataFrame:
    contract = get_contract(source)
    path = root / source / contract.filename
    if not path.is_file():
        raise FileNotFoundError(path)
    return pd.read_csv(path)


def _numeric(frame: pd.DataFrame, columns: tuple[str, ...]) -> pd.DataFrame:
    for column in columns:
        if column in frame.columns:
            frame[column] = pd.to_numeric(frame[column], errors="coerce")
    return frame


def _timestamp(frame: pd.DataFrame, column: str) -> pd.DataFrame:
    frame[column] = pd.to_datetime(frame[column], errors="coerce", utc=True)
    return frame


def clean_hourly(frame: pd.DataFrame, numeric: tuple[str, ...]) -> pd.DataFrame:
    """AQ dan weather: dedup (location, timestamp), ambil ingested terbaru."""
    frame = frame.copy()
    frame = _numeric(frame, numeric)
    frame = _timestamp(frame, "timestamp_utc")
    frame = _timestamp(frame, "ingested_at_utc")
    if "us_aqi" in frame.columns:
        frame["us_aqi"] = pd.to_numeric(frame["us_aqi"], errors="coerce").astype("Int64")

    frame = frame.dropna(subset=["location", "timestamp_utc"])
    frame = frame.sort_values("ingested_at_utc").drop_duplicates(
        subset=["location", "timestamp_utc"], keep="last"
    )
    frame["year"] = frame["timestamp_utc"].dt.year.astype(int)
    frame["month"] = frame["timestamp_utc"].dt.month.astype(int)
    return frame.reset_index(drop=True)


def clean_firms(frame: pd.DataFrame) -> pd.DataFrame:
    frame = frame.copy()
    frame = _numeric(frame, ("latitude", "longitude", "brightness", "frp"))
    frame["acq_time"] = pd.to_numeric(frame["acq_time"], errors="coerce").astype("Int64")
    frame["acq_date"] = pd.to_datetime(frame["acq_date"], errors="coerce", utc=True)
    frame = _timestamp(frame, "ingested_at_utc")

    frame = frame.dropna(subset=["latitude", "longitude", "acq_date"])
    frame = frame.sort_values("ingested_at_utc").drop_duplicates(
        subset=["sensor", "latitude", "longitude", "acq_date", "acq_time"], keep="last"
    )
    frame["year"] = frame["acq_date"].dt.year.astype(int)
    frame["month"] = frame["acq_date"].dt.month.astype(int)
    return frame.reset_index(drop=True)


def clean_scar(frame: pd.DataFrame) -> pd.DataFrame:
    frame = frame.copy()
    frame = _numeric(frame, ("bbox_west", "bbox_south", "bbox_east", "bbox_north"))
    frame["tile_horizontal"] = pd.to_numeric(frame["tile_horizontal"], errors="coerce").astype(
        "Int64"
    )
    frame["tile_vertical"] = pd.to_numeric(frame["tile_vertical"], errors="coerce").astype("Int64")
    for column in ("start_datetime", "end_datetime", "created", "ingested_at_utc"):
        if column in frame.columns:
            frame = _timestamp(frame, column)

    frame = frame.dropna(subset=["item_id"])
    frame = frame.sort_values("ingested_at_utc").drop_duplicates(subset=["item_id"], keep="last")
    frame["year"] = frame["start_datetime"].dt.year.astype(int)
    frame["month"] = frame["start_datetime"].dt.month.astype(int)
    return frame.reset_index(drop=True)


def clean_source(frame: pd.DataFrame, source: str) -> pd.DataFrame:
    if source == "air_quality":
        return clean_hourly(frame, AQ_NUMERIC)
    if source == "weather":
        return clean_hourly(frame, WEATHER_NUMERIC)
    if source == "firms":
        return clean_firms(frame)
    if source == "mcd_burned_scar":
        return clean_scar(frame)
    raise ValueError(f"Sumber tidak dikenal: {source}")


def _write_partitioned(frame: pd.DataFrame, target: Path) -> None:
    staging = target.parent / f"_staging_{target.name}"
    if staging.exists():
        import shutil

        shutil.rmtree(staging)
    ensure_dir(staging)
    frame.to_parquet(staging, partition_cols=["year", "month"], index=False, engine="pyarrow")

    if target.exists():
        import shutil

        shutil.rmtree(target)
    staging.rename(target)


def build_silver(
    bronze_root: Path,
    silver_root: Path,
    *,
    sources: tuple[str, ...] = SOURCES,
) -> dict:
    """Bentuk semua sumber silver dan tulis manifest."""
    silver_root = ensure_dir(Path(silver_root))
    report: dict[str, dict] = {}

    for source in sources:
        raw = read_bronze(bronze_root, source)
        cleaned = clean_source(raw, source)
        target = silver_root / source
        _write_partitioned(cleaned, target)

        report[source] = {
            "rows": int(len(cleaned)),
            "duplicates_removed": int(len(raw) - len(cleaned)),
            "columns": list(cleaned.columns),
            "partitions": int(cleaned.groupby(["year", "month"]).ngroups),
        }
        LOGGER.info(
            "%s: %d baris (%d duplikat), %d partisi",
            source,
            len(cleaned),
            len(raw) - len(cleaned),
            report[source]["partitions"],
        )

    manifest = {
        "generated_at": utc_now_iso(),
        "bronze_root": str(bronze_root),
        "sources": report,
        "total_rows": sum(item["rows"] for item in report.values()),
    }
    write_json(silver_root / "manifest.json", manifest)
    return manifest
