"""Pengujian guard CLI dan helper konfigurasi."""

from __future__ import annotations

import argparse
from datetime import date

import pytest

from scripts import backfill_bronze
from src.shared.configs import ConfigError


def test_upload_requires_confirm_flag() -> None:
    with pytest.raises(SystemExit) as error:
        backfill_bronze.main(["--upload"])

    assert error.value.code == 2


def test_unknown_source_is_rejected() -> None:
    with pytest.raises(ConfigError):
        backfill_bronze._selected_sources("air_quality,tidak_ada")


def test_limit_days_overrides_end() -> None:
    args = argparse.Namespace(start=date(2026, 1, 1), end=None, slot=None, limit_days=4, sources="")

    config = backfill_bronze._resolve_config(args)

    assert config.start == date(2026, 1, 1)
    assert config.end == date(2026, 1, 4)
    assert config.slot == "2023/01/01/0000"


def test_limit_days_must_be_positive() -> None:
    args = argparse.Namespace(start=date(2026, 1, 1), end=None, slot=None, limit_days=0, sources="")

    with pytest.raises(ConfigError):
        backfill_bronze._resolve_config(args)


def test_batch_overrides_range_and_slot() -> None:
    args = argparse.Namespace(
        start=None, end=None, slot=None, limit_days=None, sources="", batch="2026"
    )

    config = backfill_bronze._resolve_config(args)

    assert config.start == date(2026, 1, 1)
    assert config.end == date(2026, 11, 30)
    assert config.slot == "2026/01/01/0000"


def test_explicit_dates_override_batch() -> None:
    args = argparse.Namespace(
        start=date(2026, 2, 1),
        end=date(2026, 2, 10),
        slot="uji/2026",
        limit_days=None,
        sources="",
        batch="2026",
    )

    config = backfill_bronze._resolve_config(args)

    assert config.start == date(2026, 2, 1)
    assert config.end == date(2026, 2, 10)
    assert config.slot == "uji/2026"


def test_unknown_batch_is_rejected() -> None:
    args = argparse.Namespace(
        start=None, end=None, slot=None, limit_days=None, sources="", batch="2019"
    )

    with pytest.raises(ConfigError):
        backfill_bronze._resolve_config(args)
