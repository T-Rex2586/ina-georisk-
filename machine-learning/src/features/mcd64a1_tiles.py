"""Bangun parameter grid tile MCD64A1 (sinusoidal)."""

from __future__ import annotations

import logging
from pathlib import Path
from typing import Any

import pandas as pd
import planetary_computer as pc
import rasterio

from src.shared.io import ensure_dir, utc_now_iso, write_json

LOGGER = logging.getLogger("mcd64a1_tiles")


def _sign(href: str) -> str:
    if href.startswith("https://") and "?" not in href:
        return pc.sign_url(href)
    return href


def build_tiles(metadata: pd.DataFrame, *, output_dir: Path) -> dict[str, Any]:
    rows: list[dict[str, Any]] = []
    frame = metadata.copy()
    frame["start_datetime"] = pd.to_datetime(frame["start_datetime"], errors="coerce")
    frame = frame[frame["start_datetime"].notna()].sort_values("start_datetime")
    for tile, group in frame.groupby("tile_id", sort=True):
        row = group.iloc[0]
        href = row.get("burn_date_href")
        if not isinstance(href, str) or not href:
            LOGGER.warning("Tile %s tidak punya burn_date_href", tile)
            continue
        try:
            with rasterio.open(_sign(href)) as src:
                transform = src.transform
                rows.append(
                    {
                        "tile": str(tile),
                        "ulx": float(transform.c),
                        "uly": float(transform.f),
                        "px": float(transform.a),
                        "py": float(abs(transform.e)),
                        "nx": int(src.width),
                        "ny": int(src.height),
                        "crs": str(src.crs),
                        "source_file": str(row.get("item_id", "")),
                    }
                )
        except Exception as error:  # noqa: BLE001
            LOGGER.error("Gagal membaca tile %s: %s", tile, error)

    output = pd.DataFrame(rows).sort_values("tile").reset_index(drop=True)
    target = ensure_dir(Path(output_dir))
    path = target / "mcd64a1_tiles.parquet"
    output.to_parquet(path, index=False, engine="pyarrow")
    manifest = {
        "generated_at": utc_now_iso(),
        "rows": int(len(output)),
        "tiles": output["tile"].tolist(),
        "px": round(float(output["px"].median()), 4),
        "py": round(float(output["py"].median()), 4),
        "nx": int(output["nx"].median()),
        "ny": int(output["ny"].median()),
        "output": str(path),
    }
    write_json(target / "manifest.json", manifest)
    LOGGER.info("Tiles: %d tile, px %.2f m", len(output), manifest["px"])
    return manifest
