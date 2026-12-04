"""Pembentukan Gold v2: fitur lama + riwayat burned area MCD64A1 + label baru.

Perubahan utama dibanding Gold v1:
- `mcd_burned_scar_tiles_count` dan `mcd_latest_tile_date` dibuang karena hanya
  metadata tile, bukan luas terbakar.
- Ditambah fitur riwayat: luas terbakar tahun sebelumnya, hari sejak terakhir
  terbakar (dengan lag ketersediaan 60 hari), dan luas terbakar 60-90 hari lalu.
- Target `target_fire_risk_next_day` diisi dari `y_d3` (burned area H+1..H+3).
  Target lama tetap disimpan sebagai `old_target_hotspot` untuk pembanding.
"""

from __future__ import annotations

import logging
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

from src.shared.io import ensure_dir, utc_now_iso, write_json

LOGGER = logging.getLogger("gold_v2")

HISTORY_LAG_DAYS = 60
HISTORY_WINDOW_DAYS = 30
MAX_DAYS_SINCE_BURN = 9999.0


def _history_features(burned: pd.DataFrame) -> pd.DataFrame:
    """Fitur riwayat yang aman dipakai pada H (tanpa data masa depan)."""
    frame = burned.sort_values(["location", "date"]).reset_index(drop=True).copy()
    frame["date"] = pd.to_datetime(frame["date"]).dt.normalize()
    frame["year"] = frame["date"].dt.year

    previous = (
        frame.groupby(["location", "year"], as_index=False)["burn_area_ha"]
        .sum()
        .rename(columns={"burn_area_ha": "burn_area_prev_year"})
    )
    previous["year"] = previous["year"] + 1
    frame = frame.merge(previous, on=["location", "year"], how="left")
    frame["burn_area_prev_year"] = frame["burn_area_prev_year"].fillna(0.0)

    grouped = frame.groupby("location", sort=False)["burn_area_ha"]
    frame["burn_area_lag_60d"] = grouped.shift(HISTORY_LAG_DAYS).fillna(0.0)
    frame["burn_area_roll_60_90d"] = (
        grouped.shift(HISTORY_LAG_DAYS)
        .groupby(frame["location"])
        .transform(lambda values: values.rolling(HISTORY_WINDOW_DAYS, min_periods=1).sum())
        .fillna(0.0)
    )

    frame["days_since_burn"] = np.nan
    for _, group in frame.groupby("location", sort=False):
        dates = group["date"].to_numpy(dtype="datetime64[ns]")
        burn_dates = np.sort(
            group.loc[group["burn_area_ha"] > 0, "date"].to_numpy(dtype="datetime64[ns]")
        )
        if burn_dates.size == 0:
            frame.loc[group.index, "days_since_burn"] = MAX_DAYS_SINCE_BURN
            continue
        cutoff = dates - np.timedelta64(HISTORY_LAG_DAYS, "D")
        indices = np.searchsorted(burn_dates, cutoff, side="right") - 1
        last = np.where(
            indices >= 0,
            burn_dates[np.clip(indices, 0, burn_dates.size - 1)],
            np.datetime64("NaT"),
        )
        days = (dates - last) / np.timedelta64(1, "D")
        frame.loc[group.index, "days_since_burn"] = days
    frame["days_since_burn"] = frame["days_since_burn"].fillna(MAX_DAYS_SINCE_BURN)

    return frame[
        [
            "location",
            "date",
            "burn_area_prev_year",
            "burn_area_lag_60d",
            "burn_area_roll_60_90d",
            "days_since_burn",
        ]
    ]


def build_gold_v2(
    gold: pd.DataFrame,
    burned: pd.DataFrame,
    labels: pd.DataFrame,
    *,
    output_dir: Path,
) -> dict[str, Any]:
    frame = gold.copy()
    frame["date"] = pd.to_datetime(frame["date"]).dt.normalize()
    burned = burned.copy()
    burned["date"] = pd.to_datetime(burned["date"]).dt.normalize()
    labels = labels.copy()
    labels["date"] = pd.to_datetime(labels["date"]).dt.normalize()

    history = _history_features(burned)
    frame = frame.merge(history, on=["location", "date"], how="left")

    label_columns = [
        "location",
        "date",
        "burn_area_d1",
        "burn_area_d3",
        "y_d1",
        "y_d3",
        "coverage_ok_d1",
        "coverage_ok_d3",
        "y_d3_2px",
    ]
    label_columns = [column for column in label_columns if column in labels.columns]
    frame = frame.merge(labels[label_columns], on=["location", "date"], how="left")

    frame["old_target_hotspot"] = frame["target_fire_risk_next_day"]
    frame["old_target_hotspot_count"] = frame.get("target_hotspot_count_next_day")
    frame["target_fire_risk_next_day"] = frame["y_d3"]
    frame["target_burn_area_d3"] = frame["burn_area_d3"]

    drop_columns = ["mcd_burned_scar_tiles_count", "mcd_latest_tile_date"]
    frame = frame.drop(columns=[column for column in drop_columns if column in frame.columns])

    target_dir = ensure_dir(Path(output_dir))
    frame.to_parquet(
        target_dir / "gold_v2.parquet", index=False, engine="pyarrow"
    )

    valid = frame[frame["target_fire_risk_next_day"].notna()]
    manifest = {
        "generated_at": utc_now_iso(),
        "source_gold": "ml_georisk_features",
        "source_burned": "ml_burned_area_daily",
        "source_labels": "ml_georisk_labels",
        "rows": int(len(frame)),
        "labeled_rows": int(len(valid)),
        "locations": int(frame["location"].nunique()),
        "date_range": {
            "start": str(frame["date"].min().date()),
            "end": str(frame["date"].max().date()),
        },
        "target": "y_d3 (MCD64A1 burned area H+1..H+3 >= 1 pixel)",
        "positive": int(valid["target_fire_risk_next_day"].sum()),
        "positive_rate": round(float(valid["target_fire_risk_next_day"].mean()), 4),
        "old_positive_rate": round(float(valid["old_target_hotspot"].mean()), 4),
        "columns": list(frame.columns),
        "history": {
            "lag_days": HISTORY_LAG_DAYS,
            "window_days": HISTORY_WINDOW_DAYS,
        },
    }
    write_json(target_dir / "manifest.json", manifest)
    LOGGER.info(
        "Gold v2: %d baris, %d berlabel, positif %.2f%% (lama %.2f%%)",
        manifest["rows"],
        manifest["labeled_rows"],
        manifest["positive_rate"] * 100,
        manifest["old_positive_rate"] * 100,
    )
    return manifest
