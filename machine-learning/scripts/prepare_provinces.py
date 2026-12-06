"""Siapkan polygon 38 provinsi: validasi, perbaikan geometri, dan manifest.

Input: GeoJSON mentah 38 provinsi.
Output: GeoJSON bersih + manifest + laporan validasi.
"""

from __future__ import annotations

import argparse
import hashlib
import logging
import sys
from pathlib import Path
from typing import Any

import geopandas as gpd
import pandas as pd
from pyproj import Geod
from shapely.ops import nearest_points
from shapely.validation import make_valid

from src.shared.config import REPO_ROOT
from src.shared.io import ensure_dir, utc_now_iso, write_json
from src.shared.logging import configure_logging

LOGGER = logging.getLogger("prepare-provinces")

NAME_ALIASES = {
    "Daerah Istimewa Yogyakarta": "DI Yogyakarta",
    "Bangka Belitung": "Kepulauan Bangka Belitung",
    "Kepulauan Bangka Belitung": "Kepulauan Bangka Belitung",
}

GEOD = Geod(ellps="WGS84")
MAX_SNAP_KM = 25.0


def _resolve(path: str) -> Path:
    target = Path(path)
    return target if target.is_absolute() else REPO_ROOT / target


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _nearest_distance_km(point, geometry) -> float:
    nearest = nearest_points(point, geometry)[1]
    _, _, distance = GEOD.inv(point.x, point.y, nearest.x, nearest.y)
    return float(distance / 1000.0)


def prepare(
    *,
    input_path: Path,
    output_path: Path,
    manifest_path: Path,
    report_path: Path,
    gold_path: Path,
) -> dict[str, Any]:
    raw = gpd.read_file(input_path)
    if raw.crs is None:
        raw = raw.set_crs("EPSG:4326")
    elif raw.crs.to_epsg() != 4326:
        raw = raw.to_crs("EPSG:4326")

    if "PROVINSI" not in raw.columns:
        raise ValueError("Kolom PROVINSI tidak ditemukan")
    raw["province"] = raw["PROVINSI"].astype(str).str.strip().replace(NAME_ALIASES)
    raw["province_code"] = raw.get("KODE_PROV", pd.Series(index=raw.index, dtype=str)).astype(str)
    if "id" in raw.columns:
        raw["province_id"] = raw["id"].astype(str)
    else:
        raw["province_id"] = raw["province_code"]

    raw["geometry"] = raw.geometry.apply(make_valid)
    raw = raw[~raw.geometry.is_empty].copy()

    if raw["province"].duplicated().any():
        duplicates = raw.loc[raw["province"].duplicated(keep=False), "province"].tolist()
        raise ValueError(f"Nama provinsi duplikat: {duplicates}")
    if raw["province_id"].duplicated().any():
        duplicates = raw.loc[raw["province_id"].duplicated(keep=False), "province_id"].tolist()
        raise ValueError(f"province_id duplikat: {duplicates}")

    gold = pd.read_parquet(gold_path)
    locations = gold[["location", "province", "latitude", "longitude"]].drop_duplicates("location")
    points = gpd.GeoDataFrame(
        locations,
        geometry=gpd.points_from_xy(locations["longitude"], locations["latitude"]),
        crs="EPSG:4326",
    )

    joined = gpd.sjoin(
        points,
        raw[["province_id", "geometry"]],
        how="left",
        predicate="within",
    )
    inside = joined["province_id"].notna()
    assignments: list[dict[str, Any]] = []
    missing = joined[~inside].copy()
    for row in missing.itertuples(index=False):
        point = row.geometry
        distances = pd.Series(
            [_nearest_distance_km(point, geom) for geom in raw.geometry],
            index=raw.index,
        )
        nearest_index = distances.idxmin()
        nearest = raw.loc[nearest_index]
        distance = float(distances.loc[nearest_index])
        assignments.append(
            {
                "location": row.location,
                "declared_province": row.province,
                "assigned_province": nearest["province"],
                "distance_km": round(distance, 3),
                "method": "nearest" if distance <= MAX_SNAP_KM else "unassigned",
            }
        )

    clean = raw[["province", "province_code", "province_id", "geometry"]].copy()
    clean = clean.sort_values("province").reset_index(drop=True)
    ensure_dir(output_path.parent)
    clean.to_file(output_path, driver="GeoJSON")

    inside_count = int(inside.sum())
    report = {
        "generated_at": utc_now_iso(),
        "input": str(input_path),
        "output": str(output_path),
        "features": int(len(clean)),
        "valid_geometries": int(clean.geometry.is_valid.sum()),
        "duplicate_province_ids": int(clean["province_id"].duplicated().sum()),
        "gold_locations": int(len(points)),
        "points_inside": inside_count,
        "points_nearest": int(len(assignments)),
        "assignments": assignments,
        "province_codes": clean[["province", "province_code", "province_id"]].to_dict(
            orient="records"
        ),
    }
    ensure_dir(report_path.parent)
    write_json(report_path, report)

    manifest = {
        "generated_at": report["generated_at"],
        "source_url": "https://github.com/ardian28/GeoJson-Indonesia-38-Provinsi",
        "license": "MIT (repository); data atribusi ke sumber asli",
        "input_sha256": _sha256(input_path),
        "output_sha256": _sha256(output_path),
        "features": int(len(clean)),
        "crs": str(clean.crs),
        "columns": ["province", "province_code", "province_id", "geometry"],
        "validation_report": str(report_path),
    }
    ensure_dir(manifest_path.parent)
    write_json(manifest_path, manifest)

    LOGGER.info(
        "Polygon siap: %d provinsi, %d valid, %d titik di dalam, %d titik nearest",
        len(clean),
        int(clean.geometry.is_valid.sum()),
        inside_count,
        len(assignments),
    )
    return report


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Siapkan polygon 38 provinsi")
    parser.add_argument("--input", default="data/reference/provinces_raw.geojson")
    parser.add_argument("--output", default="data/reference/provinces.geojson")
    parser.add_argument("--manifest", default="data/reference/provinces.manifest.json")
    parser.add_argument(
        "--report", default="artifacts/validation/provinces_validation.json"
    )
    parser.add_argument(
        "--gold", default="data/processed/gold/ml_georisk_features"
    )
    parser.add_argument("--log-level", default="INFO")
    args = parser.parse_args(argv)

    configure_logging(args.log_level)
    prepare(
        input_path=_resolve(args.input),
        output_path=_resolve(args.output),
        manifest_path=_resolve(args.manifest),
        report_path=_resolve(args.report),
        gold_path=_resolve(args.gold),
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
