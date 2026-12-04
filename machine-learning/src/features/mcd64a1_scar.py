"""Ekstraksi piksel burn scar MCD64A1 dan tabel coverage."""

from __future__ import annotations

import logging
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
import planetary_computer as pc
import rasterio
from rasterio.warp import transform as warp_transform

from src.shared.io import ensure_dir, utc_now_iso, write_json

LOGGER = logging.getLogger("mcd64a1_scar")

BURN_MIN = 1
BURN_MAX = 366
INDONESIA_BBOX = (94.5, -11.1, 141.1, 6.1)
BBOX_PAD_DEG = 0.1
EXPECTED_TILES = (
    "h27v08",
    "h27v09",
    "h27v10",
    "h28v08",
    "h28v09",
    "h28v10",
    "h29v08",
    "h29v09",
    "h29v10",
    "h30v08",
    "h30v09",
    "h30v10",
    "h31v08",
    "h31v09",
    "h31v10",
    "h32v08",
    "h32v09",
)


def _sign(href: str) -> str:
    if href.startswith("https://") and "?" not in href:
        return pc.sign_url(href)
    return href


def _read_band(href: str) -> np.ndarray:
    with rasterio.open(_sign(href)) as src:
        return src.read(1).astype(np.int16)


def _extract_one(row: pd.Series) -> pd.DataFrame:
    period = pd.Period(pd.Timestamp(row["start_datetime"]), freq="M")
    year = period.year
    burn_href = row.get("burn_date_href")
    if not isinstance(burn_href, str) or not burn_href:
        return pd.DataFrame()

    with rasterio.open(_sign(burn_href)) as src:
        burn = src.read(1, masked=True).filled(0).astype(np.int16)
        mask = (burn >= BURN_MIN) & (burn <= BURN_MAX)
        if not mask.any():
            return pd.DataFrame()
        rr, cc = np.nonzero(mask)
        transform = src.transform
        xs = transform.c + (cc + 0.5) * transform.a
        ys = transform.f + (rr + 0.5) * transform.e
        lon, lat = warp_transform(src.crs, "EPSG:4326", xs, ys)
        lon = np.asarray(lon, dtype=float)
        lat = np.asarray(lat, dtype=float)
        doy = burn[rr, cc].astype(int)
        dates = pd.to_datetime(
            [f"{year}{int(value):03d}" for value in doy],
            format="%Y%j",
            errors="coerce",
        )
        keep = pd.DatetimeIndex(dates).to_period("M") == period
        if not keep.any():
            return pd.DataFrame()
        rr, cc = rr[keep], cc[keep]
        xs, ys = xs[keep], ys[keep]
        lon, lat = lon[keep], lat[keep]
        doy = doy[keep]
        dates = dates[keep]

        qa = _read_band(row["qa_href"])[rr, cc]
        uncertainty = _read_band(row["burn_date_uncertainty_href"])[rr, cc]
        first_day = _read_band(row["first_day_href"])[rr, cc]
        last_day = _read_band(row["last_day_href"])[rr, cc]

    return pd.DataFrame(
        {
            "tile": str(row["tile_id"]),
            "period": str(period),
            "pixel_row": rr.astype(int),
            "pixel_col": cc.astype(int),
            "x": xs,
            "y": ys,
            "latitude": lat,
            "longitude": lon,
            "burn_date": dates,
            "burn_doy": doy.astype(int),
            "qa": qa.astype(int),
            "qa_valid": ((qa.astype(int) & 0b10) != 0),
            "is_land": ((qa.astype(int) & 0b01) != 0),
            "uncertainty": uncertainty.astype(int),
            "first_day": first_day.astype(int),
            "last_day": last_day.astype(int),
            "source_file": str(row.get("item_id", "")),
        }
    )


def build_scar(
    metadata: pd.DataFrame,
    *,
    output_dir: Path,
    workers: int = 4,
    max_tile_months: int | None = None,
    filter_bbox: bool = True,
) -> dict[str, Any]:
    scar = metadata.copy()
    scar["start_datetime"] = pd.to_datetime(scar["start_datetime"], errors="coerce")
    scar = scar[scar["start_datetime"].notna()].copy()
    scar = scar.drop_duplicates(subset=["start_datetime", "tile_id"]).sort_values(
        ["start_datetime", "tile_id"]
    )
    if max_tile_months is not None:
        scar = scar.head(max_tile_months)

    rows = list(scar.iterrows())
    frames: list[pd.DataFrame] = []
    LOGGER.info("Ekstraksi scar: %d tile-month, %d worker", len(rows), workers)
    with ThreadPoolExecutor(max_workers=workers) as executor:
        futures = {
            executor.submit(_extract_one, row): index for index, (_, row) in enumerate(rows)
        }
        for done, future in enumerate(as_completed(futures), start=1):
            try:
                frame = future.result()
            except Exception as error:  # noqa: BLE001 - satu tile gagal tidak menghentikan batch
                LOGGER.error("Gagal tile-month index %s: %s", futures[future], error)
                continue
            if not frame.empty:
                frames.append(frame)
            if done % 50 == 0 or done == len(futures):
                LOGGER.info("Progres scar: %d/%d", done, len(futures))

    if frames:
        output = pd.concat(frames, ignore_index=True)
        output = output.drop_duplicates(
            subset=["tile", "pixel_row", "pixel_col", "burn_date"]
        )
        output = output.sort_values(["burn_date", "tile", "pixel_row", "pixel_col"])
    else:
        output = pd.DataFrame(
            columns=[
                "tile",
                "period",
                "pixel_row",
                "pixel_col",
                "x",
                "y",
                "latitude",
                "longitude",
                "burn_date",
                "burn_doy",
                "qa",
                "qa_valid",
                "is_land",
                "uncertainty",
                "first_day",
                "last_day",
                "source_file",
            ]
        )

    rows_before_bbox = int(len(output))
    if filter_bbox and len(output):
        west, south, east, north = INDONESIA_BBOX
        inside = (
            (output["longitude"] >= west - BBOX_PAD_DEG)
            & (output["longitude"] <= east + BBOX_PAD_DEG)
            & (output["latitude"] >= south - BBOX_PAD_DEG)
            & (output["latitude"] <= north + BBOX_PAD_DEG)
        )
        output = output.loc[inside].reset_index(drop=True)

    target = ensure_dir(Path(output_dir))
    path = target / "mcd64a1_burn_scar.parquet"
    output.to_parquet(path, index=False, engine="pyarrow")
    manifest = {
        "generated_at": utc_now_iso(),
        "source": "MCD64A1 Burn Date COG (Planetary Computer)",
        "bbox_filter": filter_bbox,
        "bbox": INDONESIA_BBOX if filter_bbox else None,
        "rows_before_bbox": rows_before_bbox,
        "rows": int(len(output)),
        "tiles": int(output["tile"].nunique()) if len(output) else 0,
        "periods": int(output["period"].nunique()) if len(output) else 0,
        "date_range": {
            "start": str(output["burn_date"].min().date()) if len(output) else None,
            "end": str(output["burn_date"].max().date()) if len(output) else None,
        },
        "qa_valid_rows": int(output["qa_valid"].sum()) if len(output) else 0,
        "land_rows": int(output["is_land"].sum()) if len(output) else 0,
        "output": str(path),
    }
    write_json(target / "manifest.json", manifest)
    return manifest


def build_coverage_table(
    coverage_matrix: pd.DataFrame,
    *,
    output_dir: Path,
) -> dict[str, Any]:
    rows: list[dict[str, Any]] = []
    for row in coverage_matrix.itertuples(index=False):
        missing = set(str(row.missing_tiles).split(",")) if row.missing_tiles else set()
        for tile in EXPECTED_TILES:
            if row.status == "available":
                status = "available"
            elif row.status == "partial":
                status = "missing" if tile in missing else "available"
            else:
                status = row.status
            rows.append({"tile": tile, "period": str(row.period), "status": status})
    output = pd.DataFrame(rows)
    target = ensure_dir(Path(output_dir))
    path = target / "mcd64a1_coverage.parquet"
    output.to_parquet(path, index=False, engine="pyarrow")
    manifest = {
        "generated_at": utc_now_iso(),
        "rows": int(len(output)),
        "periods": int(output["period"].nunique()),
        "tiles": int(output["tile"].nunique()),
        "status": output["status"].value_counts().to_dict(),
        "output": str(path),
    }
    write_json(target / "manifest.json", manifest)
    return manifest
