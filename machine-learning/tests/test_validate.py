"""Pengujian validator slot backfill."""

from __future__ import annotations

from datetime import UTC, date, datetime
from pathlib import Path

import pandas as pd

from scripts.validate_backfill import _sensor_family, check_firms, validate_slot
from src.data.backfill.writer import build_slot
from src.shared.configs import BackfillConfig
from tests.factories import air_quality_frame, firms_frame, scar_frame, weather_frame

DAY = date(2026, 1, 2)


def make_config() -> BackfillConfig:
    return BackfillConfig(
        slot="test/validate",
        start=DAY,
        end=DAY,
        timezone="UTC",
        cities=(),
        raw={},
    )


def build_test_slot(tmp_path: Path) -> Path:
    scar = scar_frame()
    scar["start_datetime"] = pd.to_datetime(["2026-01-15T00:00:00Z"], utc=True)
    scar["end_datetime"] = pd.to_datetime(["2026-01-31T23:59:59Z"], utc=True)

    build = build_slot(
        {
            "air_quality": air_quality_frame(rows=24),
            "weather": weather_frame(rows=24),
            "firms": firms_frame(),
            "mcd_burned_scar": scar,
        },
        make_config(),
        tmp_path,
        generated_at=datetime(2026, 12, 1, 8, 0, tzinfo=UTC),
    )
    return build.root


def test_valid_slot_passes(tmp_path: Path) -> None:
    root = build_test_slot(tmp_path)

    checks = validate_slot(
        root,
        expected_cities=1,
        expected_sources=("air_quality", "weather", "firms", "mcd_burned_scar"),
    )

    failures = [check for check in checks if check.status == "fail"]
    assert failures == []
    assert all(check.status == "pass" for check in checks)


def test_duplicate_row_is_detected(tmp_path: Path) -> None:
    root = build_test_slot(tmp_path)
    path = root / "air_quality" / "latest_air_quality.csv"
    frame = pd.read_csv(path)
    pd.concat([frame, frame.head(1)]).to_csv(path, index=False)

    checks = validate_slot(root)

    assert any(
        check.name == "air_quality.duplicates" and check.status == "fail" for check in checks
    )


def test_missing_hour_is_detected(tmp_path: Path) -> None:
    root = build_test_slot(tmp_path)
    path = root / "weather" / "latest_weather.csv"
    frame = pd.read_csv(path).iloc[1:]
    frame.to_csv(path, index=False)

    checks = validate_slot(root)

    names = {check.name for check in checks if check.status == "fail"}
    assert "weather.rows" in names
    assert "weather.hours_per_day" in names


def test_missing_source_is_reported(tmp_path: Path) -> None:
    root = build_test_slot(tmp_path)

    checks = validate_slot(root, expected_sources=("air_quality", "firms", "not_there"))

    assert any(check.name == "manifest.sources" and check.status == "fail" for check in checks)


def test_secret_scan_flags_leak(tmp_path: Path) -> None:
    root = build_test_slot(tmp_path)
    (root / "leak.txt").write_text("key=super-secret", encoding="utf-8")

    checks = validate_slot(root, secret="super-secret")

    assert any(check.name == "slot.secret_scan" and check.status == "fail" for check in checks)


def test_missing_manifest(tmp_path: Path) -> None:
    checks = validate_slot(tmp_path)

    assert checks[0].name == "manifest"
    assert checks[0].status == "fail"


def _firms_frame(sensors: list[str]) -> pd.DataFrame:
    return pd.DataFrame(
        {
            "sensor": sensors,
            "latitude": [0.5, 0.6],
            "longitude": [101.4, 101.5],
            "acq_date": ["2026-01-01", "2026-01-02"],
            "acq_time": [49, 120],
        }
    )


def test_sensor_family_groups_modis_products() -> None:
    assert _sensor_family("MODIS_SP") == "MODIS"
    assert _sensor_family("MODIS_NRT") == "MODIS"
    assert _sensor_family("VIIRS_NOAA21_NRT") == "VIIRS_NOAA21"


def test_firms_one_family_passes() -> None:
    checks = check_firms(
        _firms_frame(["MODIS_SP", "MODIS_NRT"]), date(2026, 1, 1), date(2026, 1, 2)
    )

    family = next(check for check in checks if check.name == "firms.sensor_family")
    assert family.status == "pass"


def test_firms_mixed_family_fails() -> None:
    checks = check_firms(
        _firms_frame(["MODIS_SP", "VIIRS_NOAA21_NRT"]), date(2026, 1, 1), date(2026, 1, 2)
    )

    family = next(check for check in checks if check.name == "firms.sensor_family")
    assert family.status == "fail"
