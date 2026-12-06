"""Matching exact-pixel hotspot FIRMS ke scar MCD64A1 dan penentuan tier."""

from __future__ import annotations

import logging
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

from src.shared.io import ensure_dir, utc_now_iso, write_json

LOGGER = logging.getLogger("hotspot_scar_label")

SPHERE_RADIUS_M = 6_371_007.181
WINDOW_DAYS = 7


def _sinusoidal(latitude: pd.Series, longitude: pd.Series) -> tuple[np.ndarray, np.ndarray]:
    lat = np.radians(latitude.to_numpy(dtype=float))
    lon = np.radians(longitude.to_numpy(dtype=float))
    x = SPHERE_RADIUS_M * np.cos(lat) * lon
    y = SPHERE_RADIUS_M * lat
    return x, y


def _map_to_pixels(
    frame: pd.DataFrame, tiles: pd.DataFrame
) -> pd.DataFrame:
    x, y = _sinusoidal(frame["latitude"], frame["longitude"])
    frame = frame.copy()
    frame["x"] = x
    frame["y"] = y
    frame["tile"] = pd.NA
    frame["pixel_row"] = pd.NA
    frame["pixel_col"] = pd.NA

    unassigned = pd.Series(True, index=frame.index)
    for row in tiles.itertuples(index=False):
        inside = (
            (frame["x"] >= row.ulx)
            & (frame["x"] < row.ulx + row.px * row.nx)
            & (frame["y"] > row.uly - row.py * row.ny)
            & (frame["y"] <= row.uly)
            & unassigned
        )
        if not inside.any():
            continue
        frame.loc[inside, "tile"] = row.tile
        frame.loc[inside, "pixel_row"] = np.floor((row.uly - frame.loc[inside, "y"]) / row.py)
        frame.loc[inside, "pixel_col"] = np.floor((frame.loc[inside, "x"] - row.ulx) / row.px)
        unassigned.loc[inside] = False
        if not unassigned.any():
            break

    frame["pixel_row"] = frame["pixel_row"].astype("Int64")
    frame["pixel_col"] = frame["pixel_col"].astype("Int64")
    LOGGER.info(
        "Hotspot terpetakan: %d/%d", int(frame["tile"].notna().sum()), len(frame)
    )
    return frame


def _tier(gap: pd.Series) -> pd.Series:
    conditions = [gap <= 3, gap <= 7, gap <= 14]
    choices = ["kuat", "sedang", "lemah"]
    return pd.Series(
        np.select(conditions, choices, default="kandidat"), index=gap.index
    )


def _coverage_complete(
    frame: pd.DataFrame, coverage: pd.DataFrame
) -> pd.Series:
    available = set(
        zip(
            coverage.loc[coverage["status"] == "available", "tile"].astype(str),
            coverage.loc[coverage["status"] == "available", "period"].astype(str),
            strict=False,
        )
    )
    result = []
    for row in frame[["tile", "acq_date"]].itertuples(index=False):
        if pd.isna(row.tile):
            result.append(False)
            continue
        periods = pd.period_range(
            row.acq_date - pd.Timedelta(days=WINDOW_DAYS),
            row.acq_date + pd.Timedelta(days=WINDOW_DAYS),
            freq="M",
        )
        result.append(all((str(row.tile), str(period)) in available for period in periods))
    return pd.Series(result, index=frame.index)


def build_hotspot_scar_label(
    firms: pd.DataFrame,
    scar: pd.DataFrame,
    tiles: pd.DataFrame,
    coverage: pd.DataFrame,
    *,
    output_dir: Path,
) -> dict[str, Any]:
    frame = firms.copy()
    frame["acq_date"] = pd.to_datetime(frame["acq_date"]).dt.normalize()
    frame = _map_to_pixels(frame, tiles)

    scar_columns = [
        "tile",
        "pixel_row",
        "pixel_col",
        "burn_date",
        "qa",
        "uncertainty",
        "first_day",
        "last_day",
    ]
    merged = frame.merge(
        scar[scar_columns],
        on=["tile", "pixel_row", "pixel_col"],
        how="left",
    )
    merged["burn_date"] = pd.to_datetime(merged["burn_date"], errors="coerce")
    merged["gap_days"] = (merged["acq_date"] - merged["burn_date"]).dt.days.abs()
    merged = merged.sort_values(
        ["hotspot_id", "gap_days", "burn_date"], na_position="last"
    ).drop_duplicates("hotspot_id", keep="first")

    merged["tier"] = _tier(merged["gap_days"])
    merged["label_complete"] = _coverage_complete(merged, coverage)
    merged["label_reason"] = np.select(
        [
            ~merged["label_complete"],
            merged["gap_days"] <= WINDOW_DAYS,
            merged["gap_days"] > WINDOW_DAYS,
        ],
        ["incomplete", "matched", "scar_outside_window"],
        default="no_scar_match",
    )
    merged["event_id"] = merged["hotspot_id"]

    output_columns = [
        "event_id",
        "hotspot_id",
        "province",
        "province_id",
        "latitude",
        "longitude",
        "acq_date",
        "acq_ts_utc",
        "satellite",
        "instrument",
        "sensor",
        "confidence",
        "frp",
        "tile",
        "pixel_row",
        "pixel_col",
        "burn_date",
        "gap_days",
        "tier",
        "label_complete",
        "label_reason",
        "qa",
        "uncertainty",
        "first_day",
        "last_day",
    ]
    output = merged[output_columns].sort_values(
        ["acq_date", "province", "event_id"], na_position="last"
    ).reset_index(drop=True)

    target = ensure_dir(Path(output_dir))
    path = target / "hotspot_scar_label.parquet"
    output.to_parquet(path, index=False, engine="pyarrow")
    manifest = {
        "generated_at": utc_now_iso(),
        "rows": int(len(output)),
        "events": int(output["event_id"].nunique()),
        "tier": output["tier"].value_counts().to_dict(),
        "label_complete": int(output["label_complete"].sum()),
        "label_reason": output["label_reason"].value_counts().to_dict(),
        "date_range": {
            "start": str(output["acq_date"].min().date()),
            "end": str(output["acq_date"].max().date()),
        },
        "output": str(path),
    }
    write_json(target / "manifest.json", manifest)
    LOGGER.info(
        "Label event: %d baris, tier %s",
        len(output),
        manifest["tier"],
    )
    return manifest
