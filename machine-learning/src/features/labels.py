"""Pembentukan label H+1..H+N dari tabel burned area MCD64A1.

Label `y_dN = 1` bila total luas terbakar pada H+1 sampai H+N melewati
ambang minimum (default satu piksel MCD64A1, sekitar 21,47 ha). Baris
dengan cakupan tile tidak lengkap diberi NaN, bukan 0.
"""

from __future__ import annotations

import logging
from collections.abc import Iterable
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

from src.shared.io import ensure_dir, utc_now_iso, write_json

LOGGER = logging.getLogger("labels")

DEFAULT_MIN_AREA_HA = 21.4659
DEFAULT_HORIZONS = (1, 3, 7)


def _forward_sum(series: pd.Series, horizon: int) -> pd.Series:
    parts = [series.shift(-step) for step in range(1, horizon + 1)]
    return pd.concat(parts, axis=1).sum(axis=1, min_count=horizon)


def _forward_all(series: pd.Series, horizon: int) -> pd.Series:
    parts = [series.shift(-step).astype(float) for step in range(1, horizon + 1)]
    total = pd.concat(parts, axis=1).sum(axis=1, min_count=horizon)
    return total == float(horizon)


def build_labels(
    burned: pd.DataFrame,
    *,
    min_area_ha: float = DEFAULT_MIN_AREA_HA,
    horizons: Iterable[int] = DEFAULT_HORIZONS,
    output_dir: Path,
) -> dict[str, Any]:
    """Bangun label harian dari tabel burned area."""
    frame = burned.sort_values(["location", "date"]).reset_index(drop=True).copy()
    frame["coverage_ok"] = frame["coverage_ok"].astype(bool)
    grouped = frame.groupby("location", sort=False)

    for horizon in horizons:
        area_col = f"burn_area_d{horizon}"
        coverage_col = f"coverage_ok_d{horizon}"
        label_col = f"y_d{horizon}"
        frame[area_col] = grouped["burn_area_ha"].transform(
            lambda values, h=horizon: _forward_sum(values, h)
        )
        frame[coverage_col] = grouped["coverage_ok"].transform(
            lambda values, h=horizon: _forward_all(values, h)
        )
        labels = (frame[area_col] >= float(min_area_ha)).astype("float")
        labels[~frame[coverage_col]] = np.nan
        labels[frame[area_col].isna()] = np.nan
        frame[label_col] = labels

    if 3 in horizons:
        frame["y_d3_2px"] = (frame["burn_area_d3"] >= 2.0 * float(min_area_ha)).astype(
            "float"
        )
        frame.loc[~frame["coverage_ok_d3"], "y_d3_2px"] = np.nan
        frame.loc[frame["burn_area_d3"].isna(), "y_d3_2px"] = np.nan

    output_columns = [
        "location",
        "province",
        "date",
        *[f"burn_area_d{h}" for h in horizons],
        *[f"y_d{h}" for h in horizons],
        *[f"coverage_ok_d{h}" for h in horizons],
    ]
    if "y_d3_2px" in frame.columns:
        output_columns.append("y_d3_2px")
    output = frame[output_columns].copy()

    target_dir = ensure_dir(Path(output_dir))
    output.to_parquet(target_dir / "labels_daily.parquet", index=False, engine="pyarrow")

    manifest: dict[str, Any] = {
        "generated_at": utc_now_iso(),
        "source": "ml_burned_area_daily (MCD64A1)",
        "min_area_ha": float(min_area_ha),
        "horizons": list(horizons),
        "rows": int(len(output)),
        "locations": int(output["location"].nunique()),
        "date_range": {
            "start": str(pd.to_datetime(output["date"]).min().date()),
            "end": str(pd.to_datetime(output["date"]).max().date()),
        },
        "positive": {},
    }
    for horizon in horizons:
        column = f"y_d{horizon}"
        valid = output[column].dropna()
        manifest["positive"][f"y_d{horizon}"] = {
            "labeled": int(valid.size),
            "positive": int(valid.sum()),
            "rate": round(float(valid.mean()), 4) if valid.size else None,
        }
        by_year = (
            output.assign(year=pd.to_datetime(output["date"]).dt.year)
            .groupby("year")[column]
            .agg(["size", "sum", "mean"])
            .round(4)
        )
        manifest["positive"][f"y_d{horizon}"]["by_year"] = {
            int(index): {
                "rows": int(row["size"]),
                "positive": int(row["sum"]),
                "rate": float(row["mean"]) if pd.notna(row["mean"]) else None,
            }
            for index, row in by_year.iterrows()
        }

    write_json(target_dir / "manifest.json", manifest)
    LOGGER.info(
        "Label: %d baris; %s",
        len(output),
        ", ".join(
            f"{key}={value['rate']:.3f}"
            for key, value in manifest["positive"].items()
            if value["rate"] is not None
        ),
    )
    return manifest
