"""Agregasi scar MCD64A1 menjadi fitur harian per provinsi."""

from __future__ import annotations

import logging
from pathlib import Path
from typing import Any

import geopandas as gpd
import pandas as pd

from src.shared.io import ensure_dir, utc_now_iso, write_json

LOGGER = logging.getLogger("scar_province_daily")

PIXEL_AREA_KM2 = 0.214659
NO_SCAR_DAYS = 9999


def _assign_provinces(
    frame: pd.DataFrame, provinces: gpd.GeoDataFrame, *, snap_km: float = 25.0
) -> gpd.GeoDataFrame:
    points = gpd.GeoDataFrame(
        frame,
        geometry=gpd.points_from_xy(frame["longitude"], frame["latitude"]),
        crs="EPSG:4326",
    ).to_crs("EPSG:3857")
    polygons = provinces[["province", "province_id", "geometry"]].to_crs("EPSG:3857")
    joined = gpd.sjoin(points, polygons, how="left", predicate="within")
    joined = joined.sort_values(["province_id", "burn_date"]).drop_duplicates(
        ["tile", "pixel_row", "pixel_col", "burn_date"]
    )
    joined["assignment_method"] = "inside"
    missing = joined["province_id"].isna()
    if missing.any():
        nearest = gpd.sjoin_nearest(
            joined[missing].drop(columns=["index_right", "province", "province_id"], errors="ignore"),
            polygons,
            how="left",
            distance_col="distance_m",
        )
        nearest = nearest.sort_values("distance_m").drop_duplicates(
            ["tile", "pixel_row", "pixel_col", "burn_date"]
        )
        nearest["assignment_method"] = "nearest"
        nearest.loc[nearest["distance_m"] > snap_km * 1000, ["province", "province_id"]] = pd.NA
        joined = pd.concat(
            [
                joined[~missing].drop(columns=["index_right"], errors="ignore"),
                nearest.drop(columns=["geometry", "index_right"], errors="ignore"),
            ],
            ignore_index=True,
        )
    return joined


def build_scar_province_daily(
    scar: pd.DataFrame,
    provinces: gpd.GeoDataFrame,
    *,
    start: str,
    end: str,
    output_dir: Path,
) -> dict[str, Any]:
    assigned = _assign_provinces(scar, provinces)
    assigned = assigned[assigned["province"].notna()].copy()
    assigned["date"] = pd.to_datetime(assigned["burn_date"]).dt.normalize()

    daily = (
        assigned.groupby(["province", "date"], as_index=False)
        .agg(scar_pixels=("burn_date", "size"))
        .sort_values(["province", "date"])
    )
    daily["scar_area_km2"] = (daily["scar_pixels"] * PIXEL_AREA_KM2).round(6)

    provinces_list = sorted(provinces["province"].tolist())
    dates = pd.date_range(start, end, freq="D")
    grid = pd.MultiIndex.from_product(
        [provinces_list, dates], names=["province", "date"]
    ).to_frame(index=False)
    output = grid.merge(daily, on=["province", "date"], how="left")
    output["scar_pixels"] = output["scar_pixels"].fillna(0).astype(int)
    output["scar_area_km2"] = output["scar_area_km2"].fillna(0.0)
    output = output.sort_values(["province", "date"]).reset_index(drop=True)

    grouped = output.groupby("province", sort=False)
    output["scar_pixels_cum"] = grouped["scar_pixels"].cumsum()
    output["scar_area_km2_cum"] = grouped["scar_area_km2"].cumsum().round(6)
    output["scar_pixels_30d"] = (
        grouped["scar_pixels"]
        .transform(lambda values: values.rolling(30, min_periods=1).sum())
        .astype(int)
    )
    last_scar = output["date"].where(output["scar_pixels"] > 0)
    output["last_scar_date"] = last_scar.groupby(output["province"]).ffill()
    output["days_since_scar"] = (
        (output["date"] - output["last_scar_date"]).dt.days.fillna(NO_SCAR_DAYS).astype(int)
    )
    output = output.drop(columns=["last_scar_date"])

    target = ensure_dir(Path(output_dir))
    path = target / "scar_province_daily.parquet"
    output.to_parquet(path, index=False, engine="pyarrow")
    manifest = {
        "generated_at": utc_now_iso(),
        "rows": int(len(output)),
        "provinces": int(output["province"].nunique()),
        "dates": int(output["date"].nunique()),
        "scar_pixels": int(output["scar_pixels"].sum()),
        "scar_area_km2": round(float(output["scar_area_km2"].sum()), 1),
        "assigned_inside": int((assigned["assignment_method"] == "inside").sum()),
        "assigned_nearest": int((assigned["assignment_method"] == "nearest").sum()),
        "unassigned": int((assigned["assignment_method"] == "unassigned").sum()),
        "output": str(path),
    }
    write_json(target / "manifest.json", manifest)
    LOGGER.info(
        "Scar province daily: %d baris, %.1f km2, %d provinsi",
        manifest["rows"],
        manifest["scar_area_km2"],
        manifest["provinces"],
    )
    return manifest
