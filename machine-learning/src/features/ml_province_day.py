"""Pembentukan fitur ML `ml_province_day` dan seleksi VIF."""

from __future__ import annotations

import logging
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
import yaml

from src.shared.io import ensure_dir, utc_now_iso, write_json

LOGGER = logging.getLogger("ml_province_day")

CANDIDATE_FEATURES = [
    "hotspot_count",
    "n_night",
    "n_satellite",
    "n_viirs",
    "frp_sum",
    "frp_mean",
    "frp_max",
    "frp_p95",
    "brightness_max",
    "brightness_mean",
    "confidence_max",
    "confidence_mean",
    "hour_of_max_frp",
    "hour_sin",
    "hour_cos",
    "active_cells",
    "scar_pixels",
    "scar_area_km2",
    "scar_pixels_cum",
    "scar_area_km2_cum",
    "scar_pixels_30d",
    "days_since_scar",
    "temp_max",
    "temp_min",
    "temp_mean",
    "rh_min",
    "rh_mean",
    "precip_sum",
    "wind_speed_max",
    "wind_direction_mean",
    "pressure_mean",
    "weather_hours",
    "weather_complete",
    "pm25_mean",
    "pm25_max",
    "pm10_mean",
    "pm10_max",
    "co_mean",
    "us_aqi_max",
    "hotspot_lag1",
    "hotspot_lag3",
    "frp_lag1",
    "precip_3d",
    "precip_7d",
    "dry_days_7d",
    "day_of_year",
    "month",
]

PROTECTED = {"hotspot_count"}


def _add_history(frame: pd.DataFrame) -> pd.DataFrame:
    data = frame.sort_values(["province", "date"]).copy()
    grouped = data.groupby("province", sort=False)
    data["is_dry_day"] = (data["precip_sum"] < 1.0).astype(int)
    data["hotspot_lag1"] = grouped["hotspot_count"].shift(1).fillna(0)
    data["hotspot_lag3"] = grouped["hotspot_count"].shift(3).fillna(0)
    data["frp_lag1"] = grouped["frp_sum"].shift(1).fillna(0.0)
    data["precip_3d"] = grouped["precip_sum"].transform(
        lambda values: values.rolling(3, min_periods=1).sum()
    )
    data["precip_7d"] = grouped["precip_sum"].transform(
        lambda values: values.rolling(7, min_periods=1).sum()
    )
    data["dry_days_7d"] = grouped["is_dry_day"].transform(
        lambda values: values.rolling(7, min_periods=1).sum()
    )
    data["weather_complete"] = data["weather_complete"].astype(int)
    return data


def _vif_values(frame: pd.DataFrame) -> np.ndarray:
    matrix = frame.to_numpy(dtype=float)
    matrix = (matrix - matrix.mean(axis=0)) / np.where(
        matrix.std(axis=0) == 0, 1.0, matrix.std(axis=0)
    )
    correlation = np.corrcoef(matrix, rowvar=False)
    correlation = np.nan_to_num(correlation, nan=0.0, posinf=0.0, neginf=0.0)
    inverse = np.linalg.pinv(correlation)
    return np.diag(inverse)


def select_vif(
    frame: pd.DataFrame,
    features: list[str],
    *,
    threshold: float = 10.0,
    target_count: int = 29,
) -> tuple[list[str], list[dict[str, Any]]]:
    selected = [feature for feature in features if feature in frame.columns]
    dropped: list[dict[str, Any]] = []
    while len(selected) > target_count:
        vif = _vif_values(frame[selected])
        order = np.argsort(vif)[::-1]
        top_index = int(order[0])
        top_feature = selected[top_index]
        if top_feature in PROTECTED and len(order) > 1:
            top_index = int(order[1])
            top_feature = selected[top_index]
        if vif[top_index] <= threshold and len(selected) <= target_count:
            break
        if vif[top_index] <= threshold:
            break
        dropped.append({"feature": top_feature, "vif": round(float(vif[top_index]), 3)})
        selected.pop(top_index)
    return selected, dropped


def build_ml_province_day(
    province_daily: pd.DataFrame,
    *,
    output_dir: Path,
    config_dir: Path,
    train_end: str = "2025-12-31",
) -> dict[str, Any]:
    data = _add_history(province_daily)
    candidates = [feature for feature in CANDIDATE_FEATURES if feature in data.columns]
    train = data[data["date"] <= pd.Timestamp(train_end)].copy()
    imputed = train[candidates].apply(lambda column: column.fillna(column.median()))
    non_constant = [column for column in candidates if imputed[column].std() > 0]
    selected, dropped = select_vif(
        imputed[non_constant], non_constant, threshold=10.0, target_count=29
    )
    if "hotspot_count" not in selected and "hotspot_count" in imputed.columns:
        selected.insert(0, "hotspot_count")

    keep = [
        "province",
        "date",
        "label_same_day",
        "label_d0_d2",
        "label_d1_d3",
        "label_status",
        "label_complete",
        "coverage_complete",
        *selected,
    ]
    output = data[keep].copy()
    for column in selected:
        output[column] = output[column].fillna(imputed[column].median())

    target = ensure_dir(Path(output_dir))
    path = target / "ml_province_day.parquet"
    output.to_parquet(path, index=False, engine="pyarrow")

    config_dir = ensure_dir(Path(config_dir))
    config = {
        "id": "lgbm-province-d0d2-v1",
        "target": "label_d0_d2",
        "features": selected,
        "feature_count": len(selected),
        "categorical": ["province"],
        "dropped_by_vif": dropped,
        "vif_threshold": 10.0,
        "target_count": 29,
        "stop_reason": "max_vif_below_10" if len(selected) > 29 else "target_reached",
        "train_end_for_vif": train_end,
        "created_at": utc_now_iso(),
    }
    config_path = config_dir / "lgbm-province-d0d2.yaml"
    config_path.write_text(
        yaml.safe_dump(config, sort_keys=False, allow_unicode=True), encoding="utf-8"
    )

    manifest = {
        "generated_at": utc_now_iso(),
        "rows": int(len(output)),
        "features": selected,
        "feature_count": len(selected),
        "dropped_by_vif": dropped,
        "label_positive_rate_d0_d2": round(float(output["label_d0_d2"].mean()), 4),
        "train_rows_vif": int(len(train)),
        "output": str(path),
        "config": str(config_path),
    }
    write_json(target / "manifest.json", manifest)
    LOGGER.info(
        "ml_province_day: %d baris, %d fitur", len(output), len(selected)
    )
    return manifest
