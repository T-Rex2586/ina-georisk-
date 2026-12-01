"""Pengujian konfigurasi: default, validasi, dan penanganan secret."""

from __future__ import annotations

import pytest
from pydantic import ValidationError

from src.shared.config import ConfigurationError, Settings


def make_settings(**overrides: object) -> Settings:
    """Settings tanpa membaca `.env`, agar hasil uji deterministik."""
    return Settings(_env_file=None, **overrides)


def test_defaults_are_safe() -> None:
    settings = make_settings()
    assert settings.split_strategy == "time"
    assert settings.azure_data_format == "parquet"
    assert settings.azure_storage_auth_mode == "azure_identity"
    assert settings.backfill_slot == "2026/01/01/0000"
    assert settings.azure_compute_min_instances == 0
    assert settings.safety_require_confirmation is True


def test_firms_key_optional_and_blank_is_none() -> None:
    assert make_settings().firms_map_key is None
    assert make_settings(firms_map_key="   ").firms_map_key is None


def test_firms_key_is_secret() -> None:
    settings = make_settings(firms_map_key="super-secret-value")
    assert settings.has_firms_key is True
    assert settings.firms_map_key is not None
    assert settings.firms_map_key.get_secret_value() == "super-secret-value"
    # Secret tidak boleh bocor lewat repr atau ringkasan log.
    assert "super-secret-value" not in repr(settings)
    assert settings.redacted()["firms_map_key"] == "***"


def test_require_azure_reports_missing_fields() -> None:
    with pytest.raises(ConfigurationError) as error:
        make_settings().require_azure()
    message = str(error.value)
    assert "AZURE_SUBSCRIPTION_ID" in message
    assert "AZURE_RESOURCE_GROUP" in message
    assert "AZURE_STORAGE_ACCOUNT" in message


def test_require_azure_passes_when_complete() -> None:
    settings = make_settings(
        azure_subscription_id="00000000-0000-0000-0000-000000000000",
        azure_resource_group="rg-test",
        azure_storage_account="sttest",
    )
    settings.require_azure()


def test_backfill_range_must_be_ordered() -> None:
    with pytest.raises(ValidationError):
        make_settings(backfill_start_date="2026-02-01", backfill_end_date="2026-01-01")


def test_backfill_range_accepts_equal_dates() -> None:
    settings = make_settings(backfill_start_date="2026-01-01", backfill_end_date="2026-01-01")
    assert settings.backfill_start_date == settings.backfill_end_date


def test_test_size_must_be_a_fraction() -> None:
    with pytest.raises(ValidationError):
        make_settings(test_size=1.5)


def test_relative_paths_resolve_against_repo_root() -> None:
    settings = make_settings(data_dir="data")
    assert settings.data_dir.is_absolute()
    assert settings.raw_dir == settings.data_dir / "raw"


def test_ensure_local_dirs_creates_expected_tree(tmp_path) -> None:
    settings = make_settings(
        data_dir=tmp_path / "data",
        model_dir=tmp_path / "models",
        artifact_dir=tmp_path / "artifacts",
        log_dir=tmp_path / "logs",
    )
    settings.ensure_local_dirs()
    for path in (
        settings.data_dir,
        settings.raw_dir,
        settings.interim_dir,
        settings.processed_dir,
        settings.model_dir,
        settings.artifact_dir,
        settings.log_dir,
    ):
        assert path.is_dir()
