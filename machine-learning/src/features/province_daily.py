"""Pembentukan Gold province_daily dan label D-D+2."""

from __future__ import annotations

import logging
from pathlib import Path
from typing import Any

import geopandas as gpd
import numpy as np
import pandas as pd
from shapely.geometry import Polygon

from src.shared.io import ensure_dir, utc_now_iso, write_json

LOGGER = logging.getLogger("province_daily")

WINDOW_DAYS = 7
CELL_SIZE = 0.25


def _tile_boxes(metadata: pd.DataFrame) -> gpd.GeoDataFrame:
    unique = (
        metadata[["tile_id", "bbox_west", "bbox_south", "bbox_east", "bbox_north"]]
        .dropna()
        .drop_duplicates("tile_id")
    )
    geometry = [
        Polygon(
            [
                (row.bbox_west, row.bbox_south),
                (row.bbox_east, row.bbox_south),
                (row.bbox_east, row.bbox_north),
                (row.bbox_west, row.bbox_north),
            ]
        )
        for row in unique.itertuples(index=False)
    ]
    return gpd.GeoDataFrame(
        {"tile": unique["tile_id"].tolist()}, geometry=geometry, crs="EPSG:4326"
    )


def _province_tiles(
    provinces: gpd.GeoDataFrame, metadata: pd.DataFrame
) -> dict[str, set[str]]:
    boxes = _tile_boxes(metadata)
    joined = gpd.sjoin(
        provinces[["province", "geometry"]], boxes, how="left", predicate="intersects"
    )
    result: dict[str, set[str]] = {}
    for row in joined.itertuples(index=False):
        if pd.isna(row.tile):
            continue
        result.setdefault(row.province, set()).add(str(row.tile))
    return result


def _coverage_complete(
    grid: pd.DataFrame,
    province_tiles: dict[str, set[str]],
    coverage: pd.DataFrame,
) -> pd.Series:
    status = {
        (str(row.tile), str(row.period)): str(row.status)
        for row in coverage.itertuples(index=False)
    }
    periods = pd.period_range(grid["date"].min(), grid["date"].max(), freq="M")
    province_period: dict[tuple[str, str], bool] = {}
    for province in grid["province"].unique():
        tiles = province_tiles.get(province, set())
        for period in periods:
            province_period[(province, str(period))] = bool(tiles) and all(
                status.get((tile, str(period))) == "available" for tile in tiles
            )

    result = []
    for row in grid[["province", "date"]].itertuples(index=False):
        required = pd.period_range(
            row.date - pd.Timedelta(days=WINDOW_DAYS),
            row.date + pd.Timedelta(days=WINDOW_DAYS),
            freq="M",
        )
        result.append(
            all(province_period.get((row.province, str(period)), False) for period in required)
        )
    return pd.Series(result, index=grid.index)


def _hotspot_daily(labels: pd.DataFrame, firms: pd.DataFrame) -> pd.DataFrame:
    frame = labels[labels["province"].notna()].copy()
    frame = frame.merge(
        firms[["hotspot_id", "brightness", "daynight"]],
        on="hotspot_id",
        how="left",
    )
    frame["acq_date"] = pd.to_datetime(frame["acq_date"]).dt.normalize()
    frame["tier"] = frame["tier"].fillna("kandidat")
    frame["hour"] = pd.to_datetime(frame["acq_ts_utc"], utc=True).dt.hour
    frame["hour_sin"] = np.sin(2 * np.pi * frame["hour"] / 24.0)
    frame["hour_cos"] = np.cos(2 * np.pi * frame["hour"] / 24.0)
    frame["cell_id"] = (
        np.floor(frame["latitude"] / CELL_SIZE).astype(int).astype(str)
        + "_"
        + np.floor(frame["longitude"] / CELL_SIZE).astype(int).astype(str)
    )

    grouped = (
        frame.groupby(["province", "acq_date"], as_index=False)
        .agg(
            hotspot_count=("event_id", "size"),
            hotspot_kuat=("tier", lambda values: int((values == "kuat").sum())),
            hotspot_sedang=("tier", lambda values: int((values == "sedang").sum())),
            hotspot_lemah=("tier", lambda values: int((values == "lemah").sum())),
            hotspot_kandidat=("tier", lambda values: int((values == "kandidat").sum())),
            n_night=("daynight", lambda values: int((values == "N").sum())),
            n_satellite=("satellite", "nunique"),
            n_viirs=("instrument", lambda values: int((values == "VIIRS").sum())),
            frp_sum=("frp", "sum"),
            frp_mean=("frp", "mean"),
            frp_max=("frp", "max"),
            frp_p95=("frp", lambda values: float(values.quantile(0.95))),
            brightness_max=("brightness", "max"),
            brightness_mean=("brightness", "mean"),
            confidence_max=("confidence", "max"),
            confidence_mean=("confidence", "mean"),
            hour_sin=("hour_sin", "mean"),
            hour_cos=("hour_cos", "mean"),
            active_cells=("cell_id", "nunique"),
            event_incomplete=("label_complete", lambda values: bool((~values).any())),
        )
        .rename(columns={"acq_date": "date"})
    )
    grouped["n_confirmed"] = grouped["hotspot_kuat"] + grouped["hotspot_sedang"]

    peak = (
        frame.sort_values(["province", "acq_date", "frp"], ascending=[True, True, False])
        .drop_duplicates(["province", "acq_date"])
        .rename(columns={"acq_date": "date"})
        [["province", "date", "hour"]]
        .rename(columns={"hour": "hour_of_max_frp"})
    )
    return grouped.merge(peak, on=["province", "date"], how="left")


def build_province_daily(
    labels: pd.DataFrame,
    firms: pd.DataFrame,
    weather: pd.DataFrame,
    air_quality: pd.DataFrame,
    scar_daily: pd.DataFrame,
    provinces: gpd.GeoDataFrame,
    coverage: pd.DataFrame,
    scar_metadata: pd.DataFrame,
    *,
    start: str,
    end: str,
    output_dir: Path,
) -> dict[str, Any]:
    provinces_frame = provinces[["province", "province_id"]].drop_duplicates("province")
    dates = pd.date_range(start, end, freq="D")
    grid = (
        pd.MultiIndex.from_product(
            [provinces_frame["province"].tolist(), dates], names=["province", "date"]
        )
        .to_frame(index=False)
        .merge(provinces_frame, on="province", how="left")
        .sort_values(["province", "date"])
        .reset_index(drop=True)
    )

    hotspot = _hotspot_daily(labels, firms)
    grid = grid.merge(hotspot, on=["province", "date"], how="left")
    count_columns = [
        "hotspot_count",
        "hotspot_kuat",
        "hotspot_sedang",
        "hotspot_lemah",
        "hotspot_kandidat",
        "n_confirmed",
        "n_night",
        "n_satellite",
        "n_viirs",
        "active_cells",
    ]
    for column in count_columns:
        grid[column] = grid[column].fillna(0).astype(int)
    grid["event_incomplete"] = grid["event_incomplete"].fillna(False).astype(bool)

    grid = grid.merge(
        weather,
        on=["province", "date"],
        how="left",
    ).merge(
        air_quality,
        on=["province", "date"],
        how="left",
    ).merge(
        scar_daily,
        on=["province", "date"],
        how="left",
    )

    province_tiles = _province_tiles(provinces, scar_metadata)
    coverage_complete = _coverage_complete(grid, province_tiles, coverage)
    grid["coverage_complete"] = coverage_complete & ~grid["event_incomplete"]

    grouped = grid.groupby("province", sort=False)
    grid["confirmed_d0_d2"] = grouped["n_confirmed"].transform(
        lambda values: values + values.shift(-1) + values.shift(-2)
    )
    grid["coverage_d0_d2"] = grouped["coverage_complete"].transform(
        lambda values: values & values.shift(-1).fillna(False) & values.shift(-2).fillna(False)
    )
    grid["confirmed_d1_d3"] = grouped["n_confirmed"].transform(
        lambda values: values.shift(-1) + values.shift(-2) + values.shift(-3)
    )
    grid["coverage_d1_d3"] = grouped["coverage_complete"].transform(
        lambda values: values.shift(-1).fillna(False)
        & values.shift(-2).fillna(False)
        & values.shift(-3).fillna(False)
    )

    grid["label_same_day"] = np.where(
        grid["coverage_complete"], (grid["n_confirmed"] > 0).astype(float), np.nan
    )
    grid["label_d0_d2"] = np.where(
        grid["coverage_d0_d2"], (grid["confirmed_d0_d2"] > 0).astype(float), np.nan
    )
    grid["label_d1_d3"] = np.where(
        grid["coverage_d1_d3"], (grid["confirmed_d1_d3"] > 0).astype(float), np.nan
    )
    grid["label_status"] = np.select(
        [
            grid["label_d0_d2"].isna(),
            grid["label_d0_d2"] == 1,
        ],
        ["incomplete", "positive"],
        default="negative",
    )
    grid["label_complete"] = grid["label_status"] != "incomplete"

    target = ensure_dir(Path(output_dir))
    path = target / "province_daily.parquet"
    grid.to_parquet(path, index=False, engine="pyarrow")
    manifest = {
        "generated_at": utc_now_iso(),
        "rows": int(len(grid)),
        "provinces": int(grid["province"].nunique()),
        "dates": int(grid["date"].nunique()),
        "label_status": grid["label_status"].value_counts().to_dict(),
        "label_positive_rate": {
            "same_day": round(float(grid["label_same_day"].mean()), 4),
            "d0_d2": round(float(grid["label_d0_d2"].mean()), 4),
            "d1_d3": round(float(grid["label_d1_d3"].mean()), 4),
        },
        "tier_totals": {
            "kuat": int(grid["hotspot_kuat"].sum()),
            "sedang": int(grid["hotspot_sedang"].sum()),
            "lemah": int(grid["hotspot_lemah"].sum()),
            "kandidat": int(grid["hotspot_kandidat"].sum()),
        },
        "output": str(path),
    }
    write_json(target / "manifest.json", manifest)
    LOGGER.info(
        "Province daily: %d baris, label %s",
        len(grid),
        manifest["label_status"],
    )
    return manifest
