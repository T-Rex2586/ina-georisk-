"""Pembersihan FIRMS dan assign hotspot ke provinsi."""

from __future__ import annotations

import hashlib
import logging
from pathlib import Path
from typing import Any

import geopandas as gpd
import pandas as pd

from src.shared.io import ensure_dir, utc_now_iso, write_json

LOGGER = logging.getLogger("firms_silver")


def _hotspot_id(frame: pd.DataFrame) -> pd.Series:
    keys = (
        frame["latitude"].round(5).astype(str)
        + "|"
        + frame["longitude"].round(5).astype(str)
        + "|"
        + frame["acq_ts_utc"].astype(str)
        + "|"
        + frame["satellite"].astype(str)
        + "|"
        + frame["instrument"].astype(str)
    )
    return keys.map(lambda value: hashlib.sha1(value.encode("utf-8")).hexdigest())


def _assign_provinces(
    frame: pd.DataFrame,
    provinces: gpd.GeoDataFrame,
    *,
    snap_km: float,
) -> pd.DataFrame:
    points = gpd.GeoDataFrame(
        frame,
        geometry=gpd.points_from_xy(frame["longitude"], frame["latitude"]),
        crs="EPSG:4326",
    ).to_crs("EPSG:3857")
    polygons = provinces[["province", "province_id", "geometry"]].rename(
        columns={"province": "province_poly", "province_id": "province_id_poly"}
    ).to_crs("EPSG:3857")

    joined = gpd.sjoin(points, polygons, how="left", predicate="within")
    joined = joined.sort_values("hotspot_id").drop_duplicates("hotspot_id")
    joined["assignment_method"] = "inside"
    joined["distance_km"] = 0.0

    missing_mask = joined["province_id_poly"].isna()
    missing = joined[missing_mask].drop(
        columns=["province_poly", "province_id_poly", "index_right"], errors="ignore"
    )
    if not missing.empty:
        nearest = gpd.sjoin_nearest(
            missing,
            polygons,
            how="left",
            distance_col="distance_m",
        )
        nearest = nearest.sort_values(["hotspot_id", "distance_m"]).drop_duplicates(
            "hotspot_id"
        )
        nearest["distance_km"] = nearest["distance_m"] / 1000.0
        nearest["assignment_method"] = "nearest"
        unassigned = nearest["distance_km"] > snap_km
        nearest.loc[unassigned, ["province_poly", "province_id_poly"]] = pd.NA
        nearest.loc[unassigned, "assignment_method"] = "unassigned"
        joined = pd.concat(
            [
                joined[~missing_mask].drop(columns=["index_right"], errors="ignore"),
                nearest.drop(
                    columns=["geometry", "distance_m", "index_right"], errors="ignore"
                ),
            ],
            ignore_index=True,
        )

    joined["province"] = joined["province_poly"]
    joined["province_id"] = joined["province_id_poly"]
    joined["is_land"] = joined["assignment_method"].isin(["inside", "nearest"])
    joined["is_near_volcano"] = pd.NA
    joined = joined.drop(
        columns=["province_poly", "province_id_poly", "geometry"], errors="ignore"
    )
    return joined


def clean_firms(
    frame: pd.DataFrame,
    provinces: gpd.GeoDataFrame,
    *,
    min_confidence: int = 50,
    snap_km: float = 25.0,
) -> pd.DataFrame:
    data = frame.copy()
    data["acq_date"] = pd.to_datetime(data["acq_date"], errors="coerce")
    data = data[data["acq_date"].notna()].copy()
    time_text = data["acq_time"].astype(int).astype(str).str.zfill(4)
    data["acq_ts_utc"] = pd.to_datetime(
        data["acq_date"].dt.strftime("%Y-%m-%d") + " " + time_text,
        format="%Y-%m-%d %H%M",
        errors="coerce",
        utc=True,
    )
    data = data[data["acq_ts_utc"].notna()].copy()

    data = data[data["confidence"] >= min_confidence].copy()
    data = data[(data["frp"].fillna(0) > 0) & (data["brightness"].fillna(0) > 0)].copy()

    data["hotspot_id"] = _hotspot_id(data)
    data = data.drop_duplicates("hotspot_id").reset_index(drop=True)
    data["confidence_norm"] = (data["confidence"] / 100.0).round(4)
    data["is_high_confidence"] = data["confidence"] >= 80
    data["sensor"] = data["sensor"].astype(str)

    assigned = _assign_provinces(data, provinces, snap_km=snap_km)
    assigned = assigned.sort_values(["acq_ts_utc", "hotspot_id"]).reset_index(drop=True)
    LOGGER.info(
        "FIRMS bersih: %d baris, %d unassigned, %d nearest",
        len(assigned),
        int((assigned["assignment_method"] == "unassigned").sum()),
        int((assigned["assignment_method"] == "nearest").sum()),
    )
    return assigned


def build_firms_silver(
    raw: pd.DataFrame,
    provinces: gpd.GeoDataFrame,
    *,
    output_dir: Path,
    min_confidence: int = 50,
    snap_km: float = 25.0,
) -> dict[str, Any]:
    frame = clean_firms(
        raw, provinces, min_confidence=min_confidence, snap_km=snap_km
    )
    output = ensure_dir(Path(output_dir))
    path = output / "firms_hotspot.parquet"
    frame.to_parquet(path, index=False, engine="pyarrow")

    manifest = {
        "generated_at": utc_now_iso(),
        "source": "NASA FIRMS MODIS (SP/NRT)",
        "rows": int(len(frame)),
        "min_confidence": min_confidence,
        "snap_km": snap_km,
        "sensors": frame["sensor"].value_counts().to_dict(),
        "assignment_method": frame["assignment_method"].value_counts().to_dict(),
        "provinces": int(frame["province"].nunique()),
        "date_range": {
            "start": str(frame["acq_date"].min().date()),
            "end": str(frame["acq_date"].max().date()),
        },
        "high_confidence": int(frame["is_high_confidence"].sum()),
        "output": str(path),
    }
    write_json(output / "manifest.json", manifest)
    return manifest
