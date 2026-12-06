"""Validasi slot backfill sebelum diunggah ke Azure.

Membaca `manifest.json` + file CSV di slot lokal, menjalankan pemeriksaan
kelengkapan dan konsistensi, lalu menulis laporan JSON.
"""

from __future__ import annotations

import argparse
import json
import logging
import sys
from dataclasses import asdict, dataclass
from datetime import date
from pathlib import Path

import pandas as pd

from src.data.backfill.contracts import get_contract
from src.shared.config import get_settings
from src.shared.configs import load_backfill_config
from src.shared.io import file_size_mb, write_json
from src.shared.logging import configure_logging

LOGGER = logging.getLogger("validate")

MAX_NULL_RATE = 0.01
# Slot gabungan 2023-2026 memang lebih besar dari satu tahun; batas ini
# menjaga agar tidak ada file tak terduga yang ikut terunggah.
MAX_TOTAL_MB = 400.0
MIN_FIRMS_DAY_RATIO = 0.95
MIN_SCAR_MONTH_RATIO = 0.90

VALUE_COLUMNS = {
    "air_quality": (
        "pm10",
        "pm2_5",
        "carbon_monoxide",
        "nitrogen_dioxide",
        "sulphur_dioxide",
        "ozone",
        "us_aqi",
    ),
    "weather": (
        "temperature_2m",
        "relative_humidity_2m",
        "precipitation",
        "wind_speed_10m",
        "wind_direction_10m",
        "surface_pressure",
    ),
}


@dataclass(frozen=True)
class Check:
    name: str
    status: str  # pass | warn | fail
    detail: str


def _check(name: str, ok: bool, detail: str, *, warn_only: bool = False) -> Check:
    if ok:
        return Check(name, "pass", detail)
    return Check(name, "warn" if warn_only else "fail", detail)


def _read(frame_path: Path) -> pd.DataFrame:
    return pd.read_csv(frame_path)


def _sensor_family(sensor: str) -> str:
    """MODIS_SP dan MODIS_NRT dianggap satu keluarga produk."""
    text = str(sensor)
    for suffix in ("_SP", "_NRT"):
        if text.endswith(suffix):
            return text[: -len(suffix)]
    return text


def _hours_per_day(frame: pd.DataFrame) -> pd.Series:
    work = frame.copy()
    work["timestamp_utc"] = pd.to_datetime(work["timestamp_utc"], utc=True, errors="coerce")
    work["_date"] = work["timestamp_utc"].dt.date
    return work.groupby(["location", "_date"])["timestamp_utc"].nunique()


def check_hourly(
    frame: pd.DataFrame, source: str, days: int, expected_cities: int | None
) -> list[Check]:
    checks: list[Check] = []
    cities = int(frame["location"].nunique())
    timestamps = pd.to_datetime(frame["timestamp_utc"], utc=True, errors="coerce")
    expected_rows = cities * days * 24

    checks.append(
        _check(
            f"{source}.rows",
            len(frame) == expected_rows,
            f"{len(frame)} baris (harapan {expected_rows} = {cities} kota x {days} hari x 24 jam)",
        )
    )
    if expected_cities is not None:
        checks.append(
            _check(
                f"{source}.city_count",
                cities == expected_cities,
                f"{cities} kota (harapan {expected_cities})",
                warn_only=True,
            )
        )

    duplicates = int(frame.duplicated(subset=["location", "timestamp_utc"]).sum())
    checks.append(
        _check(
            f"{source}.duplicates", duplicates == 0, f"{duplicates} duplikat (location, timestamp)"
        )
    )

    hours = _hours_per_day(frame)
    incomplete = int((hours != 24).sum())
    checks.append(
        _check(
            f"{source}.hours_per_day",
            incomplete == 0,
            f"{incomplete} dari {len(hours)} kombinasi kota-hari tidak punya 24 jam",
        )
    )

    nulls = int(timestamps.isna().sum())
    checks.append(_check(f"{source}.timestamps", nulls == 0, f"{nulls} timestamp tidak valid"))

    for column in VALUE_COLUMNS[source]:
        if column not in frame.columns:
            checks.append(_check(f"{source}.{column}", False, "kolom tidak ada"))
            continue
        rate = float(frame[column].isna().mean())
        checks.append(
            _check(
                f"{source}.{column}.null_rate",
                rate <= MAX_NULL_RATE,
                f"{rate:.4%} null",
            )
        )
    return checks


def check_firms(frame: pd.DataFrame, start: date, end: date) -> list[Check]:
    checks: list[Check] = []
    days = (end - start).days + 1

    checks.append(_check("firms.rows", len(frame) > 0, f"{len(frame)} baris"))
    duplicates = int(
        frame.duplicated(subset=["sensor", "latitude", "longitude", "acq_date", "acq_time"]).sum()
    )
    checks.append(_check("firms.duplicates", duplicates == 0, f"{duplicates} duplikat kunci"))

    sensors = sorted(frame["sensor"].dropna().unique().tolist())
    families = {_sensor_family(sensor) for sensor in sensors}
    checks.append(
        _check(
            "firms.sensor_family",
            len(families) == 1,
            f"sensor: {', '.join(sensors) or '-'} (keluarga: {', '.join(sorted(families)) or '-'})",
        )
    )

    dates = pd.to_datetime(frame["acq_date"], errors="coerce").dt.date
    covered = len(set(dates.dropna()))
    ratio = covered / days if days else 0.0
    checks.append(
        _check(
            "firms.date_coverage",
            ratio >= MIN_FIRMS_DAY_RATIO,
            f"{covered}/{days} hari ({ratio:.1%})",
            warn_only=ratio >= 0.80,
        )
    )

    for column in ("latitude", "longitude", "acq_date"):
        nulls = int(frame[column].isna().sum())
        checks.append(_check(f"firms.{column}", nulls == 0, f"{nulls} null"))
    return checks


def check_scar(frame: pd.DataFrame, start: date, end: date) -> list[Check]:
    checks: list[Check] = []
    duplicates = int(frame.duplicated(subset=["item_id"]).sum())
    checks.append(_check("scar.duplicates", duplicates == 0, f"{duplicates} duplikat item_id"))

    months_expected = (end.year - start.year) * 12 + end.month - start.month + 1
    parsed = pd.to_datetime(frame["start_datetime"], utc=True, errors="coerce")
    months = {
        (int(year), int(month))
        for year, month in zip(parsed.dt.year, parsed.dt.month, strict=True)
        if pd.notna(year) and pd.notna(month)
    }
    ratio = len(months) / months_expected if months_expected else 0.0

    # Produk MCD64A1 terbit dengan jeda ~2 bulan, sehingga bulan terakhir memang
    # belum tersedia. Ketiadaan item bukan kesalahan pipeline.
    if frame.empty:
        checks.append(Check("scar.month_coverage", "fail", "tidak ada item sama sekali"))
    elif ratio >= MIN_SCAR_MONTH_RATIO:
        checks.append(
            Check(
                "scar.month_coverage",
                "pass",
                f"{len(months)}/{months_expected} bulan ({ratio:.1%})",
            )
        )
    else:
        checks.append(
            Check(
                "scar.month_coverage",
                "warn",
                f"{len(months)}/{months_expected} bulan ({ratio:.1%}) — kemungkinan jeda rilis MCD64A1",
            )
        )
    return checks


def check_size(files: list[Path]) -> list[Check]:
    total = sum(file_size_mb(path) for path in files)
    return [_check("slot.size_mb", total <= MAX_TOTAL_MB, f"{total:.1f} MB (batas {MAX_TOTAL_MB})")]


def check_secret(files: list[Path], secret: str | None) -> list[Check]:
    if not secret:
        return []
    hits = []
    for path in files:
        try:
            if secret in path.read_text(encoding="utf-8", errors="ignore"):
                hits.append(path.name)
        except OSError:
            continue
    return [_check("slot.secret_scan", not hits, f"bocor di: {hits}" if hits else "bersih")]


def validate_slot(
    root: Path,
    *,
    expected_cities: int | None = None,
    expected_sources: tuple[str, ...] | None = None,
    secret: str | None = None,
) -> list[Check]:
    manifest_path = root / "manifest.json"
    if not manifest_path.is_file():
        return [Check("manifest", "fail", f"tidak ditemukan: {manifest_path}")]

    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    start = date.fromisoformat(manifest["backfill_range"]["start"])
    end = date.fromisoformat(manifest["backfill_range"]["end"])
    days = (end - start).days + 1

    sources = manifest.get("sources") or {}
    checks: list[Check] = [
        _check(
            "manifest.summary",
            manifest["summary"]["failed"] == 0,
            f"{manifest['summary']['succeeded']} sukses, {manifest['summary']['failed']} gagal",
        )
    ]

    if expected_sources:
        missing = [name for name in expected_sources if name not in sources]
        checks.append(
            _check("manifest.sources", not missing, f"hilang: {missing}" if missing else "lengkap")
        )

    if "air_quality" in sources:
        checks.extend(
            check_hourly(
                _read(root / "air_quality" / get_contract("air_quality").filename),
                "air_quality",
                days,
                expected_cities,
            )
        )
    if "weather" in sources:
        checks.extend(
            check_hourly(
                _read(root / "weather" / get_contract("weather").filename),
                "weather",
                days,
                expected_cities,
            )
        )
    if "firms" in sources:
        checks.extend(
            check_firms(_read(root / "firms" / get_contract("firms").filename), start, end)
        )
    if "mcd_burned_scar" in sources:
        checks.extend(
            check_scar(
                _read(root / "mcd_burned_scar" / get_contract("mcd_burned_scar").filename),
                start,
                end,
            )
        )

    files = [path for path in root.rglob("*") if path.is_file()]
    checks.extend(check_size(files))
    checks.extend(check_secret(files, secret))
    return checks


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Validasi slot backfill")
    parser.add_argument("--slot", default=None)
    parser.add_argument("--data-dir", default=None)
    parser.add_argument("--report", default=None)
    parser.add_argument("--log-level", default="INFO")
    args = parser.parse_args(argv)

    settings = get_settings()
    configure_logging(args.log_level)
    slot = args.slot or settings.backfill_slot
    data_dir = Path(args.data_dir) if args.data_dir else settings.data_dir / "backfill"
    root = data_dir / slot
    report_path = (
        Path(args.report)
        if args.report
        else settings.artifact_dir / "backfill" / "dryrun-report.json"
    )

    secret = settings.firms_map_key.get_secret_value() if settings.firms_map_key else None
    expected_cities = len(load_backfill_config().cities)
    checks = validate_slot(
        root, expected_cities=expected_cities, expected_sources=None, secret=secret
    )

    failures = sum(1 for check in checks if check.status == "fail")
    warnings = sum(1 for check in checks if check.status == "warn")
    payload = {
        "slot": slot,
        "root": str(root),
        "summary": {"pass": len(checks) - failures - warnings, "warn": warnings, "fail": failures},
        "checks": [asdict(check) for check in checks],
    }
    write_json(report_path, payload)

    for check in checks:
        if check.status != "pass":
            LOGGER.warning("%-28s %-5s %s", check.name, check.status, check.detail)
    LOGGER.info("Laporan: %s", report_path)
    LOGGER.info("Hasil: %d pass, %d warn, %d fail", payload["summary"]["pass"], warnings, failures)
    return 0 if failures == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
