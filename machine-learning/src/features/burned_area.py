"""Ekstraksi burned area MCD64A1 ke unit titik (radius).

Sumber data: metadata STAC MCD64A1 (`burn_date` COG 500 m) dari Microsoft
Planetary Computer. Setiap piksel dengan nilai `burn_date` 1..366 dianggap
terbakar pada hari tersebut. Luas piksel dihitung dari transform raster
(proyeksi sinusoidal, sekitar 21,47 ha per piksel).

Output utama: tabel harian `(location, date)` berisi luas terbakar dalam
radius tertentu. Tabel ini menjadi *label* untuk model risiko karhutla,
bukan lagi hotspot FIRMS.
"""

from __future__ import annotations

import logging
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
import planetary_computer as pc
import rasterio
from rasterio.warp import transform as warp_transform
from rasterio.windows import Window

from src.shared.io import ensure_dir, utc_now_iso, write_json

LOGGER = logging.getLogger("burned_area")

EARTH_RADIUS_KM = 6371.0
BURN_MIN = 1
BURN_MAX = 366
DEFAULT_RADIUS_KM = 50.0
DEFAULT_PAD_DEG = 0.6
UNCERTAINTY_MAX_DAYS = 2


def haversine_km(
    lat1: np.ndarray | float,
    lon1: np.ndarray | float,
    lat2: np.ndarray | float,
    lon2: np.ndarray | float,
) -> np.ndarray:
    """Jarak great-circle dalam km (vektor)."""
    lat1_arr = np.radians(np.asarray(lat1, dtype=float))
    lon1_arr = np.radians(np.asarray(lon1, dtype=float))
    lat2_arr = np.radians(np.asarray(lat2, dtype=float))
    lon2_arr = np.radians(np.asarray(lon2, dtype=float))
    dlat = lat2_arr - lat1_arr
    dlon = lon2_arr - lon1_arr
    a = (
        np.sin(dlat / 2.0) ** 2
        + np.cos(lat1_arr) * np.cos(lat2_arr) * np.sin(dlon / 2.0) ** 2
    )
    return EARTH_RADIUS_KM * 2.0 * np.arcsin(np.sqrt(np.minimum(1.0, a)))


def sign_href(href: str) -> str:
    """Tambahkan SAS token Planetary Computer bila belum ada."""
    if not href:
        return href
    if href.startswith("https://") and "?" not in href:
        return pc.sign_url(href)
    return href


def _clip_window(win: Window, width: int, height: int) -> Window | None:
    row0 = max(0, int(win.row_off))
    col0 = max(0, int(win.col_off))
    row1 = min(height, int(win.row_off + win.height))
    col1 = min(width, int(win.col_off + win.width))
    if row1 <= row0 or col1 <= col0:
        return None
    return Window(col0, row0, col1 - col0, row1 - row0)


def _window_for_point(src: rasterio.DatasetReader, lon: float, lat: float, radius_km: float) -> Window | None:
    xs, ys = warp_transform("EPSG:4326", src.crs, [lon], [lat])
    x, y = xs[0], ys[0]
    col = (x - src.transform.c) / src.transform.a
    row = (y - src.transform.f) / src.transform.e
    half = int(np.ceil(radius_km * 1000.0 / abs(src.transform.a))) + 2
    win = Window(int(col) - half, int(row) - half, 2 * half, 2 * half)
    return _clip_window(win, src.width, src.height)


def _read_int16(src: rasterio.DatasetReader, win: Window) -> np.ndarray:
    arr = src.read(1, window=win, masked=True)
    return arr.filled(0).astype(np.int16)


def _pixel_area_ha(src: rasterio.DatasetReader) -> float:
    return abs(float(src.transform.a) * float(src.transform.e)) / 10_000.0


def _dates_from_day_of_year(values: np.ndarray, year: int) -> pd.DatetimeIndex:
    """Konversi nilai day-of-year MCD64A1 ke tanggal kalender."""
    unique_values, inverse = np.unique(values, return_inverse=True)
    strings = [f"{year}{int(value):03d}" for value in unique_values]
    unique_dates = pd.to_datetime(strings, format="%Y%j", errors="coerce")
    return pd.DatetimeIndex(unique_dates[inverse])


def _tile_candidates(
    locations: pd.DataFrame, row: pd.Series, pad_deg: float
) -> pd.DataFrame:
    west = float(row["bbox_west"])
    south = float(row["bbox_south"])
    east = float(row["bbox_east"])
    north = float(row["bbox_north"])
    return locations[
        (locations["longitude"] >= west - pad_deg)
        & (locations["longitude"] <= east + pad_deg)
        & (locations["latitude"] >= south - pad_deg)
        & (locations["latitude"] <= north + pad_deg)
    ]


def _extract_one_tile_month(
    row: pd.Series,
    locations: pd.DataFrame,
    *,
    radius_km: float,
    pad_deg: float,
) -> tuple[list[pd.DataFrame], dict[tuple[str, pd.Period], set[str]]]:
    """Baca satu tile-month dan kembalikan event piksel terbakar per lokasi."""
    period = pd.Period(pd.Timestamp(row["start_datetime"]), freq="M")
    tile_id = str(row["tile_id"])
    burn_href = row.get("burn_date_href")
    if not isinstance(burn_href, str) or not burn_href:
        LOGGER.warning("Tile %s %s tidak punya burn_date_href", tile_id, period)
        return [], {}

    candidates = _tile_candidates(locations, row, pad_deg)
    if candidates.empty:
        return [], {}

    unc_href = row.get("burn_date_uncertainty_href")
    has_unc = isinstance(unc_href, str) and bool(unc_href)

    frames: list[pd.DataFrame] = []
    covered: dict[tuple[str, pd.Period], set[str]] = {}

    burn_src = rasterio.open(sign_href(burn_href))
    unc_src = rasterio.open(sign_href(unc_href)) if has_unc else None
    try:
        px_area = _pixel_area_ha(burn_src)
        for loc in candidates.itertuples(index=False):
            location = str(loc.location)
            lon = float(loc.longitude)
            lat = float(loc.latitude)
            win = _window_for_point(burn_src, lon, lat, radius_km)
            if win is None:
                continue
            covered.setdefault((location, period), set()).add(tile_id)

            burn = _read_int16(burn_src, win)
            mask = (burn >= BURN_MIN) & (burn <= BURN_MAX)
            if not mask.any():
                continue

            rr, cc = np.nonzero(mask)
            rows_abs = win.row_off + rr
            cols_abs = win.col_off + cc
            xs = burn_src.transform.c + (cols_abs + 0.5) * burn_src.transform.a
            ys = burn_src.transform.f + (rows_abs + 0.5) * burn_src.transform.e
            lon2, lat2 = warp_transform(burn_src.crs, "EPSG:4326", xs, ys)
            lon2 = np.asarray(lon2, dtype=float)
            lat2 = np.asarray(lat2, dtype=float)

            dist = haversine_km(lat, lon, lat2, lon2)
            keep = dist <= radius_km
            if not keep.any():
                continue

            values = burn[rr, cc][keep]
            dates = _dates_from_day_of_year(values, period.year)
            dates = pd.DatetimeIndex(dates)
            same_month = dates.to_period("M") == period
            if not same_month.any():
                continue

            dates = dates[same_month]
            lat_keep = lat2[keep][same_month]
            lon_keep = lon2[keep][same_month]

            if unc_src is not None:
                unc = _read_int16(unc_src, win)[rr, cc][keep][same_month]
            else:
                unc = np.zeros(len(dates), dtype=np.int16)
            unc_area = np.where(unc <= UNCERTAINTY_MAX_DAYS, px_area, 0.0)

            frames.append(
                pd.DataFrame(
                    {
                        "location": location,
                        "date": dates,
                        "burn_area_ha": px_area,
                        "burn_area_ha_unc_le2": unc_area,
                        "latitude": lat_keep,
                        "longitude": lon_keep,
                        "tile_id": tile_id,
                    }
                )
            )
    finally:
        burn_src.close()
        if unc_src is not None:
            unc_src.close()

    return frames, covered


def _build_grid(
    locations: pd.DataFrame,
    start: pd.Timestamp,
    end: pd.Timestamp,
) -> pd.DataFrame:
    dates = pd.date_range(start, end, freq="D")
    grid = pd.MultiIndex.from_product(
        [locations["location"].astype(str).tolist(), dates],
        names=["location", "date"],
    ).to_frame(index=False)
    grid["period"] = grid["date"].dt.to_period("M")
    return grid


def build_burned_area(
    scar: pd.DataFrame,
    locations: pd.DataFrame,
    *,
    start: str | pd.Timestamp,
    end: str | pd.Timestamp,
    radius_km: float = DEFAULT_RADIUS_KM,
    pad_deg: float = DEFAULT_PAD_DEG,
    output_dir: Path,
    max_tile_months: int | None = None,
) -> dict[str, Any]:
    """Bangun tabel burned area harian untuk semua lokasi."""
    start_ts = pd.Timestamp(start)
    end_ts = pd.Timestamp(end)
    locations = locations.copy()
    locations["location"] = locations["location"].astype(str)
    locations = locations.drop_duplicates(subset=["location"]).reset_index(drop=True)

    scar = scar.copy()
    scar["start_datetime"] = pd.to_datetime(scar["start_datetime"], errors="coerce")
    scar = scar[scar["start_datetime"].notna()].copy()
    scar["period"] = scar["start_datetime"].dt.to_period("M")
    scar = scar[
        (scar["period"] >= start_ts.to_period("M"))
        & (scar["period"] <= end_ts.to_period("M"))
    ]
    scar = scar.drop_duplicates(subset=["period", "tile_id"]).sort_values(
        ["period", "tile_id"]
    )

    tile_months = list(scar.groupby(["period", "tile_id"], sort=True))
    if max_tile_months is not None:
        tile_months = tile_months[:max_tile_months]

    LOGGER.info(
        "Memproses %d tile-month untuk %d lokasi, radius %.1f km",
        len(tile_months),
        len(locations),
        radius_km,
    )

    all_frames: list[pd.DataFrame] = []
    covered: dict[tuple[str, pd.Period], set[str]] = {}
    for index, ((_, _), group) in enumerate(tile_months, start=1):
        row = group.iloc[0]
        try:
            frames, tile_covered = _extract_one_tile_month(
                row, locations, radius_km=radius_km, pad_deg=pad_deg
            )
        except Exception as error:  # noqa: BLE001 - satu tile gagal tidak menghentikan batch
            LOGGER.error(
                "Gagal memproses %s %s: %s",
                row.get("tile_id"),
                row.get("start_datetime"),
                error,
            )
            continue
        all_frames.extend(frames)
        for key, tiles in tile_covered.items():
            covered.setdefault(key, set()).update(tiles)
        if index % 50 == 0 or index == len(tile_months):
            LOGGER.info("Progres tile-month: %d/%d", index, len(tile_months))

    if all_frames:
        events = pd.concat(all_frames, ignore_index=True)
        events["lat_r"] = events["latitude"].round(4)
        events["lon_r"] = events["longitude"].round(4)
        events = events.drop_duplicates(
            subset=["location", "date", "lat_r", "lon_r"]
        )
        aggregated = (
            events.groupby(["location", "date"], as_index=False)
            .agg(
                burn_pixel_count=("burn_area_ha", "size"),
                burn_area_ha=("burn_area_ha", "sum"),
                burn_area_ha_unc_le2=("burn_area_ha_unc_le2", "sum"),
                tiles=("tile_id", lambda values: ",".join(sorted(set(values)))),
            )
            .sort_values(["location", "date"])
        )
    else:
        aggregated = pd.DataFrame(
            columns=[
                "location",
                "date",
                "burn_pixel_count",
                "burn_area_ha",
                "burn_area_ha_unc_le2",
                "tiles",
            ]
        )

    grid = _build_grid(locations, start_ts, end_ts)
    coverage = pd.DataFrame(
        [
            {
                "location": location,
                "period": period,
                "tiles_available": len(tiles),
            }
            for (location, period), tiles in covered.items()
        ]
    )
    if coverage.empty:
        grid["tiles_available"] = 0
        grid["coverage_ok"] = False
    else:
        grid = grid.merge(coverage, on=["location", "period"], how="left")
        grid["tiles_available"] = grid["tiles_available"].fillna(0).astype(int)
        grid["coverage_ok"] = grid["tiles_available"] > 0

    output = grid.merge(
        aggregated.drop(columns=["tiles"]),
        on=["location", "date"],
        how="left",
    )
    output = output.merge(
        locations[["location", "province"]], on="location", how="left"
    )
    for column in ("burn_pixel_count", "burn_area_ha", "burn_area_ha_unc_le2"):
        output[column] = output[column].fillna(0.0)
    output.loc[~output["coverage_ok"], ["burn_pixel_count", "burn_area_ha", "burn_area_ha_unc_le2"]] = np.nan
    output = output[
        [
            "location",
            "province",
            "date",
            "burn_pixel_count",
            "burn_area_ha",
            "burn_area_ha_unc_le2",
            "coverage_ok",
            "tiles_available",
        ]
    ].sort_values(["location", "date"])

    target_dir = ensure_dir(Path(output_dir))
    parquet_path = target_dir / "burned_area_daily.parquet"
    output.to_parquet(parquet_path, index=False, engine="pyarrow")

    valid = output[output["coverage_ok"]]
    manifest = {
        "generated_at": utc_now_iso(),
        "source": "MCD64A1 Burn Date (Planetary Computer COG)",
        "radius_km": radius_km,
        "start": str(start_ts.date()),
        "end": str(end_ts.date()),
        "locations": int(output["location"].nunique()),
        "dates": int(output["date"].nunique()),
        "rows": int(len(output)),
        "coverage_ok_rows": int(output["coverage_ok"].sum()),
        "coverage_rate": round(float(output["coverage_ok"].mean()), 4),
        "burn_days": int((valid["burn_area_ha"] > 0).sum()),
        "burn_pixels": int(valid["burn_pixel_count"].sum()),
        "burn_area_ha": round(float(valid["burn_area_ha"].sum()), 1),
        "burn_area_ha_unc_le2": round(float(valid["burn_area_ha_unc_le2"].sum()), 1),
        "first_burn_date": str(valid.loc[valid["burn_area_ha"] > 0, "date"].min().date())
        if (valid["burn_area_ha"] > 0).any()
        else None,
        "last_burn_date": str(valid.loc[valid["burn_area_ha"] > 0, "date"].max().date())
        if (valid["burn_area_ha"] > 0).any()
        else None,
        "tile_months_processed": len(tile_months),
    }
    write_json(target_dir / "manifest.json", manifest)
    LOGGER.info(
        "Burned area: %d baris, coverage %.1f%%, %d hari terbakar, %.1f ha",
        manifest["rows"],
        manifest["coverage_rate"] * 100,
        manifest["burn_days"],
        manifest["burn_area_ha"],
    )
    return manifest
