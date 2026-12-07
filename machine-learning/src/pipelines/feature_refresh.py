"""Refresh fitur Gold v2 dari Bronze terbaru dan publikasikan versi baru.

Alur:
1. Unduh snapshot Bronze dasar (2023-01-01..2026-11-30) dan slot harian baru.
2. Gabungkan per sumber dengan dedupe yang sudah dipakai ``merge_slots``.
3. Bangun ulang Silver v2 dan Gold v2 (fitur dikunci ke config yang ada).
4. Validasi Gold v2; jangan publikasikan bila gagal.
5. Unggah versi baru ke ``gold_v2/runs/<version>/`` dan refresh ``_serving``.

Scar MCD64A1 memakai snapshot yang di-seed karena latensinya bulanan dan
ekstraksi COG terlalu berat untuk dijalankan harian. Ini dicatat di manifest.
"""

from __future__ import annotations

import json
import logging
import shutil
from dataclasses import dataclass
from datetime import date, datetime
from pathlib import Path
from typing import Any

import geopandas as gpd
import pandas as pd
import yaml

from scripts.merge_slots import merge_frames
from src.features.firms import build_firms_silver
from src.features.hotspot_scar_label import build_hotspot_scar_label
from src.features.ml_province_day import build_ml_province_day
from src.features.openmeteo_daily import build_air_quality_daily, build_weather_daily
from src.features.province_daily import build_province_daily
from src.features.scar_province_daily import build_scar_province_daily
from src.shared.config import REPO_ROOT
from src.shared.io import ensure_dir, sha256_config, sha256_file, utc_now_iso, write_json

LOGGER = logging.getLogger("feature-refresh")

SOURCES = ("air_quality", "weather", "firms", "mcd_burned_scar")
FILENAMES = {
    "air_quality": "latest_air_quality.csv",
    "weather": "latest_weather.csv",
    "firms": "latest_hotspots.csv",
    "mcd_burned_scar": "latest_burned_scar.csv",
}
SEED_FILES = {
    "provinces.geojson": Path("provinces.geojson"),
    "mcd64a1_burn_scar.parquet": Path("mcd64a1_burn_scar.parquet"),
    "mcd64a1_tiles.parquet": Path("mcd64a1_tiles.parquet"),
    "mcd64a1_coverage.parquet": Path("mcd64a1_coverage.parquet"),
}
SEED_LOCAL = {
    "provinces.geojson": REPO_ROOT / "data/reference/provinces.geojson",
    "mcd64a1_burn_scar.parquet": REPO_ROOT
    / "data/processed/silver_v2/mcd64a1_burn_scar/mcd64a1_burn_scar.parquet",
    "mcd64a1_tiles.parquet": REPO_ROOT
    / "data/processed/silver_v2/mcd64a1_tiles/mcd64a1_tiles.parquet",
    "mcd64a1_coverage.parquet": REPO_ROOT
    / "data/processed/silver_v2/mcd64a1_coverage/mcd64a1_coverage.parquet",
}


@dataclass(frozen=True)
class FeatureRunConfig:
    """Parameter satu kali refresh fitur."""

    work_dir: Path
    start: str
    end: str
    version: str
    account: str = "georisk"
    artifact_container: str = "georisk-ml"
    artifact_prefix: str = "gold_v2"
    daily_container: str = "bronze"
    base_container: str = "georisk-ml"
    base_prefix: str = "bronze/runs/2023/01/01/0000"
    seed_prefix: str = "feature_seed"
    train_end: str = "2025-12-31"
    config_path: Path = REPO_ROOT / "experiments/lgbm-province-d0d2.yaml"


def _paths(root: Path) -> dict[str, Path]:
    return {
        "root": root,
        "base": root / "bronze/base",
        "slots": root / "bronze/slots",
        "seed": root / "seed",
        "silver": root / "silver",
        "gold": root / "gold",
        "experiments": root / "experiments",
        "reports": root / "reports",
    }


def _blob_container(config: FeatureRunConfig, container: str):
    from azure.identity import DefaultAzureCredential
    from azure.storage.blob import BlobServiceClient

    service = BlobServiceClient(
        account_url=f"https://{config.account}.blob.core.windows.net",
        credential=DefaultAzureCredential(),
    )
    return service.get_container_client(container)


def _download(container, name: str, target: Path) -> Path:
    target = Path(target)
    if target.is_file() and target.stat().st_size > 0:
        return target
    ensure_dir(target.parent)
    with target.open("wb") as handle:
        container.get_blob_client(name).download_blob().readinto(handle)
    return target


def _upload(container, path: Path, name: str) -> None:
    with Path(path).open("rb") as handle:
        container.get_blob_client(name).upload_blob(handle, overwrite=True)


def _slot_date(slot: str) -> date | None:
    try:
        return datetime.strptime(slot[:10], "%Y/%m/%d").date()
    except ValueError:
        return None


def _copy_source_files(root: Path, target: Path) -> None:
    for source, filename in FILENAMES.items():
        source_path = root / source / filename
        if not source_path.is_file():
            raise FileNotFoundError(f"Sumber Bronze tidak ditemukan: {source_path}")
        destination = target / source / filename
        ensure_dir(destination.parent)
        shutil.copy2(source_path, destination)


def _base_end_date(base_dir: Path) -> date:
    """Tanggal terakhir snapshot dasar, diambil dari weather/AQ."""
    for source in ("weather", "air_quality"):
        path = base_dir / source / FILENAMES[source]
        if not path.is_file():
            continue
        column = "timestamp_utc"
        values = pd.read_csv(path, usecols=[column])[column]
        parsed = pd.to_datetime(values, errors="coerce").max()
        if pd.notna(parsed):
            return parsed.date()
    raise ValueError("Tidak bisa menentukan tanggal akhir Bronze dasar")


def _list_downloaded_slots(
    config: FeatureRunConfig, base_end: date
) -> list[str]:
    container = _blob_container(config, config.daily_container)
    slots: set[str] = set()
    for blob in container.list_blobs(name_starts_with="runs/"):
        if not blob.name.endswith("/manifest.json"):
            continue
        slot = blob.name[len("runs/") : -len("/manifest.json")]
        slot_date = _slot_date(slot)
        if slot_date is not None and base_end < slot_date <= date.fromisoformat(config.end):
            slots.add(slot)
    return sorted(slots)


def _copy_local_slots(
    root: Path, target: Path, base_end: date, end: date
) -> list[str]:
    slots: list[str] = []
    for manifest in sorted(root.rglob("manifest.json")):
        slot = manifest.parent.relative_to(root).as_posix()
        slot_date = _slot_date(slot)
        if slot_date is None or not (base_end < slot_date <= end):
            continue
        destination = target / slot
        copied = False
        for source, filename in FILENAMES.items():
            source_path = manifest.parent / source / filename
            if source_path.is_file():
                ensure_dir(destination / source)
                shutil.copy2(source_path, destination / source / filename)
                copied = True
        if copied:
            slots.append(slot)
    return sorted(slots)


def _download_slots(
    config: FeatureRunConfig, target: Path, slots: list[str]
) -> list[str]:
    from azure.core.exceptions import ResourceNotFoundError

    container = _blob_container(config, config.daily_container)
    downloaded: list[str] = []
    for slot in slots:
        copied = False
        for source, filename in FILENAMES.items():
            blob_name = f"runs/{slot}/{source}/{filename}"
            destination = target / slot / source / filename
            try:
                _download(container, blob_name, destination)
                copied = True
            except ResourceNotFoundError:
                continue
        if copied:
            downloaded.append(slot)
    return downloaded


def _download_seed(
    config: FeatureRunConfig, target: Path
) -> None:
    container = _blob_container(config, config.artifact_container)
    for name, relative in SEED_FILES.items():
        _download(
            container,
            f"{config.seed_prefix.rstrip('/')}/{name}",
            target / relative,
        )


def _materialize_inputs(
    config: FeatureRunConfig,
    paths: dict[str, Path],
    *,
    local_base: Path | None,
    local_seed: Path | None,
    local_slots: Path | None,
    skip_download: bool,
) -> list[str]:
    ensure_dir(paths["base"])
    ensure_dir(paths["slots"])
    ensure_dir(paths["seed"])

    if local_base is not None:
        _copy_source_files(local_base, paths["base"])
    elif skip_download:
        _copy_source_files(
            REPO_ROOT / "data/backfill/_merged/2023/01/01/0000", paths["base"]
        )
    else:
        container = _blob_container(config, config.base_container)
        for source, filename in FILENAMES.items():
            _download(
                container,
                f"{config.base_prefix.rstrip('/')}/{source}/{filename}",
                paths["base"] / source / filename,
            )

    base_end = _base_end_date(paths["base"])
    LOGGER.info("Batas akhir Bronze dasar: %s", base_end)
    end = date.fromisoformat(config.end)

    if local_seed is not None:
        for name, relative in SEED_FILES.items():
            source_path = local_seed / name
            if not source_path.is_file():
                raise FileNotFoundError(f"Seed tidak ditemukan: {source_path}")
            destination = paths["seed"] / relative
            ensure_dir(destination.parent)
            shutil.copy2(source_path, destination)
    elif skip_download:
        for name, source_path in SEED_LOCAL.items():
            destination = paths["seed"] / SEED_FILES[name]
            ensure_dir(destination.parent)
            shutil.copy2(source_path, destination)
    else:
        _download_seed(config, paths["seed"])

    if local_slots is not None:
        slots = _copy_local_slots(local_slots, paths["slots"], base_end, end)
    elif skip_download:
        slots = []
    else:
        slots = _download_slots(
            config, paths["slots"], _list_downloaded_slots(config, base_end)
        )
    LOGGER.info("Slot harian dipakai: %s", ", ".join(slots) if slots else "(tidak ada)")
    return slots


def _normalize_raw_frame(frame: pd.DataFrame, source: str) -> pd.DataFrame:
    """Samakan skema Bronze lama dan slot harian sebelum dedupe."""
    if source not in {"weather", "air_quality"}:
        return frame
    data = frame.copy()
    if "location" not in data.columns:
        data["location"] = data["province"]
    else:
        data["location"] = data["location"].fillna(data["province"])
    return data


def _load_frames(
    paths: dict[str, Path], slots: list[str]
) -> dict[str, pd.DataFrame]:
    frames: dict[str, list[pd.DataFrame]] = {source: [] for source in SOURCES}
    roots = [paths["base"], *(paths["slots"] / slot for slot in slots)]
    for root in roots:
        for source, filename in FILENAMES.items():
            path = root / source / filename
            if not path.is_file():
                continue
            frames[source].append(
                _normalize_raw_frame(pd.read_csv(path), source)
            )

    return {source: merge_frames(frames[source], source) for source in SOURCES}


def _read_manifest(path: Path) -> dict[str, Any]:
    return json.loads(path.read_text(encoding="utf-8"))


def _last_complete_date(
    frame: pd.DataFrame,
    column: str,
    requested_end: date,
    expected_provinces: int,
) -> date | None:
    """Tanggal terakhir yang lengkap untuk semua provinsi."""
    if column not in frame.columns:
        return None
    subset = frame[pd.to_datetime(frame["date"]).dt.date <= requested_end]
    if subset.empty:
        return None
    per_date = subset.groupby("date").agg(
        provinces=("province", "nunique"),
        complete=(column, "all"),
    )
    valid = per_date[
        (per_date["provinces"] >= expected_provinces) & per_date["complete"]
    ]
    if valid.empty:
        return None
    return pd.to_datetime(valid.index).max().date()


def _effective_end(
    weather_path: Path,
    aq_path: Path,
    requested_end: date,
    expected_provinces: int,
) -> date:
    """Potong tanggal ke hari terakhir dengan cuaca dan AQ lengkap."""
    weather = pd.read_parquet(weather_path, columns=["province", "date", "weather_complete"])
    air_quality = pd.read_parquet(aq_path, columns=["province", "date", "aq_complete"])
    candidates = [
        requested_end,
        _last_complete_date(
            weather, "weather_complete", requested_end, expected_provinces
        ),
        _last_complete_date(
            air_quality, "aq_complete", requested_end, expected_provinces
        ),
    ]
    valid = [value for value in candidates if value is not None]
    if not valid:
        raise RuntimeError(
            "Tidak ada tanggal dengan cuaca/AQ lengkap untuk semua provinsi"
        )
    return min(valid)


def _build_features(
    config: FeatureRunConfig,
    paths: dict[str, Path],
    frames: dict[str, pd.DataFrame],
) -> dict[str, Any]:
    provinces = gpd.read_file(paths["seed"] / "provinces.geojson")
    scar = pd.read_parquet(paths["seed"] / "mcd64a1_burn_scar.parquet")
    tiles = pd.read_parquet(paths["seed"] / "mcd64a1_tiles.parquet")
    coverage = pd.read_parquet(paths["seed"] / "mcd64a1_coverage.parquet")

    silver = paths["silver"]
    gold = paths["gold"]

    build_firms_silver(
        frames["firms"], provinces, output_dir=silver / "firms_hotspot"
    )
    build_weather_daily(
        frames["weather"], output_dir=silver / "open_meteo_weather_daily"
    )
    del frames["weather"]
    build_air_quality_daily(
        frames["air_quality"], output_dir=silver / "open_meteo_air_quality_daily"
    )
    del frames["air_quality"]
    effective_end = _effective_end(
        silver / "open_meteo_weather_daily/weather_daily.parquet",
        silver / "open_meteo_air_quality_daily/air_quality_daily.parquet",
        date.fromisoformat(config.end),
        int(provinces["province"].nunique()),
    )
    LOGGER.info("Tanggal akhir efektif (cuaca/AQ lengkap): %s", effective_end)
    build_scar_province_daily(
        scar,
        provinces,
        start=config.start,
        end=effective_end.isoformat(),
        output_dir=silver / "scar_province_daily",
    )
    build_hotspot_scar_label(
        pd.read_parquet(silver / "firms_hotspot/firms_hotspot.parquet"),
        scar,
        tiles,
        coverage,
        output_dir=silver / "hotspot_scar_label",
    )

    build_province_daily(
        pd.read_parquet(silver / "hotspot_scar_label/hotspot_scar_label.parquet"),
        pd.read_parquet(silver / "firms_hotspot/firms_hotspot.parquet"),
        pd.read_parquet(silver / "open_meteo_weather_daily/weather_daily.parquet"),
        pd.read_parquet(silver / "open_meteo_air_quality_daily/air_quality_daily.parquet"),
        pd.read_parquet(silver / "scar_province_daily/scar_province_daily.parquet"),
        provinces,
        coverage,
        frames["mcd_burned_scar"],
        start=config.start,
        end=effective_end.isoformat(),
        output_dir=gold / "province_daily",
    )

    build_ml_province_day(
        pd.read_parquet(gold / "province_daily/province_daily.parquet"),
        output_dir=gold / "ml_province_day",
        config_dir=paths["experiments"],
        train_end=config.train_end,
        feature_config=config.config_path,
    )

    from scripts.build_serving_bundle import main as build_serving

    build_serving(
        [
            "--ml",
            str(gold / "ml_province_day/ml_province_day.parquet"),
            "--provinces",
            str(paths["seed"] / "provinces.geojson"),
            "--output",
            str(gold / "_serving"),
            "--log-level",
            "WARNING",
        ]
    )
    return {
        "province": gold / "province_daily/province_daily.parquet",
        "ml": gold / "ml_province_day/ml_province_day.parquet",
        "serving": gold / "_serving",
        "config": paths["experiments"] / "lgbm-province-d0d2.yaml",
        "silver": silver,
        "gold": gold,
        "seed": paths["seed"],
        "effective_end": effective_end.isoformat(),
    }


def _validate(outputs: dict[str, Any], paths: dict[str, Path]) -> dict[str, Any]:
    from scripts.validate_gold_v2 import main as validate

    report_path = paths["reports"] / "gold_v2_report.json"
    status = validate(
        [
            "--labels",
            str(outputs["silver"] / "hotspot_scar_label/hotspot_scar_label.parquet"),
            "--province",
            str(outputs["province"]),
            "--ml",
            str(outputs["ml"]),
            "--config",
            str(outputs["config"]),
            "--output",
            str(report_path),
            "--log-level",
            "WARNING",
        ]
    )
    report = _read_manifest(report_path)
    if status != 0 or not report.get("passed"):
        raise RuntimeError(f"Validasi Gold v2 gagal: {report.get('checks')}")
    return report


def _manifest(
    config: FeatureRunConfig,
    outputs: dict[str, Any],
    slots: list[str],
    validation: dict[str, Any],
) -> dict[str, Any]:
    province = pd.read_parquet(outputs["province"])
    ml = pd.read_parquet(outputs["ml"])
    firms = pd.read_parquet(outputs["silver"] / "firms_hotspot/firms_hotspot.parquet")
    weather = pd.read_parquet(
        outputs["silver"] / "open_meteo_weather_daily/weather_daily.parquet"
    )
    air_quality = pd.read_parquet(
        outputs["silver"] / "open_meteo_air_quality_daily/air_quality_daily.parquet"
    )
    scar = pd.read_parquet(outputs["seed"] / "mcd64a1_burn_scar.parquet")
    config_yaml = yaml.safe_load(outputs["config"].read_text(encoding="utf-8")) or {}

    province_dates = pd.to_datetime(province["date"])
    ml_dates = pd.to_datetime(ml["date"])
    latest_date = ml_dates.max().date()
    labeled = ml_dates[ml["label_d0_d2"].notna()]
    latest_label = labeled.max().date() if not labeled.empty else None
    label_rate = float(province["label_d0_d2"].notna().mean())

    source_latest = {
        "firms": pd.to_datetime(firms["acq_date"]).max().date(),
        "weather": pd.to_datetime(weather["date"]).max().date(),
        "air_quality": pd.to_datetime(air_quality["date"]).max().date(),
        "scar": pd.to_datetime(scar["burn_date"]).max().date(),
    }

    return {
        "generated_at": utc_now_iso(),
        "data_version": config.version,
        "requested_end": config.end,
        "effective_end": outputs.get("effective_end"),
        "latest_date": latest_date.isoformat(),
        "province_latest_date": province_dates.max().date().isoformat(),
        "latest_label_complete_date": (
            latest_label.isoformat() if latest_label else None
        ),
        "rows": int(len(ml)),
        "province_daily_rows": int(len(province)),
        "label_complete_rate": round(label_rate, 4),
        "features": list(config_yaml.get("features") or []),
        "feature_count": int(config_yaml.get("feature_count") or 0),
        "sha256": sha256_file(outputs["ml"]),
        "config_sha256": sha256_config(config.config_path),
        "generated_config_sha256": sha256_file(outputs["config"]),
        "source_latest": {
            key: value.isoformat() for key, value in source_latest.items()
        },
        "bronze_slots": slots,
        "scar_source": "seed-snapshot",
        "validation": {
            "passed": bool(validation.get("passed")),
            "checks": validation.get("checks", []),
        },
        "config": str(outputs["config"]),
    }


def assert_monotonic_latest(
    previous: dict[str, Any] | None, manifest: dict[str, Any]
) -> None:
    """Tolak publikasi yang membuat tanggal data terbaru mundur."""
    if not previous:
        return
    previous_latest = previous.get("latest_date")
    current_latest = manifest.get("latest_date")
    if previous_latest and current_latest and current_latest < previous_latest:
        raise RuntimeError(
            "Data terbaru mundur: "
            f"{current_latest} < {previous_latest}; publikasi dibatalkan"
        )


def _publish(
    config: FeatureRunConfig,
    outputs: dict[str, Any],
    manifest: dict[str, Any],
) -> None:
    container = _blob_container(config, config.artifact_container)
    version = config.version
    run_prefix = f"{config.artifact_prefix.rstrip('/')}/runs/{version}"
    pointer_name = f"{config.artifact_prefix.rstrip('/')}/latest.json"

    previous_pointer = container.get_blob_client(pointer_name)
    previous = (
        json.loads(previous_pointer.download_blob().readall())
        if previous_pointer.exists()
        else None
    )
    assert_monotonic_latest(previous, manifest)

    manifest_path = Path(outputs["gold"]) / "feature_manifest.json"
    write_json(manifest_path, manifest)
    report_path = Path(outputs["gold"]).parent / "reports/gold_v2_report.json"

    _upload(container, outputs["ml"], f"{run_prefix}/ml_province_day.parquet")
    _upload(container, outputs["province"], f"{run_prefix}/province_daily.parquet")
    _upload(container, outputs["config"], f"{run_prefix}/lgbm-province-d0d2.yaml")
    _upload(container, manifest_path, f"{run_prefix}/manifest.json")
    if report_path.is_file():
        _upload(container, report_path, f"{run_prefix}/validation.json")

    serving = Path(outputs["serving"])
    for name in ("latest.parquet", "history.parquet", "manifest.json"):
        path = serving / name
        if path.is_file():
            _upload(container, path, f"{config.artifact_prefix}/_serving/{name}")

    pointer = {
        "version": version,
        "path": f"{run_prefix}/ml_province_day.parquet",
        "manifest": f"{run_prefix}/manifest.json",
        "requested_end": manifest.get("requested_end"),
        "effective_end": manifest.get("effective_end"),
        "latest_date": manifest["latest_date"],
        "latest_label_complete_date": manifest["latest_label_complete_date"],
        "rows": manifest["rows"],
        "sha256": manifest["sha256"],
        "config_sha256": manifest["config_sha256"],
        "feature_count": manifest["feature_count"],
        "updated_at": utc_now_iso(),
    }
    pointer_path = Path(outputs["gold"]) / "latest.json"
    write_json(pointer_path, pointer)
    _upload(container, pointer_path, pointer_name)
    LOGGER.info("Fitur dipublikasikan: %s", run_prefix)


def run_feature_refresh(
    config: FeatureRunConfig,
    *,
    local_base: Path | None = None,
    local_seed: Path | None = None,
    local_slots: Path | None = None,
    skip_download: bool = False,
    skip_upload: bool = False,
) -> dict[str, Any]:
    paths = _paths(config.work_dir)
    for key in ("base", "slots", "seed", "silver", "gold", "experiments", "reports"):
        ensure_dir(paths[key])

    slots = _materialize_inputs(
        config,
        paths,
        local_base=local_base,
        local_seed=local_seed,
        local_slots=local_slots,
        skip_download=skip_download,
    )
    frames = _load_frames(paths, slots)
    outputs = _build_features(config, paths, frames)
    validation = _validate(outputs, paths)
    manifest = _manifest(config, outputs, slots, validation)
    write_json(paths["reports"] / "feature_manifest.json", manifest)
    if not skip_upload:
        _publish(config, outputs, manifest)
    else:
        LOGGER.info("--skip-upload: manifest lokal di %s", paths["reports"])
    return manifest
