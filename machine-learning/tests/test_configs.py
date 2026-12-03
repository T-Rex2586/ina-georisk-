"""Pengujian konfigurasi YAML: backfill.yaml dan train.yaml."""

from __future__ import annotations

import pytest
import yaml

from src.shared.config import REPO_ROOT
from src.shared.configs import (
    ConfigError,
    load_backfill_config,
    load_train_config,
    load_yaml,
)

BACKFILL_PATH = REPO_ROOT / "configs" / "backfill.yaml"
TRAIN_PATH = REPO_ROOT / "configs" / "train.yaml"
BASE_PATH = REPO_ROOT / "configs" / "base.yaml"


def test_backfill_config_loads_full_range() -> None:
    config = load_backfill_config(BACKFILL_PATH)

    assert config.start.isoformat() == "2023-01-01"
    assert config.end.isoformat() == "2026-11-30"
    assert config.days == 1430
    assert config.slot == "2023/01/01/0000"
    assert len(config.cities) == 38
    assert config.history_copy is False


def test_backfill_batches_are_defined() -> None:
    config = load_backfill_config(BACKFILL_PATH)

    assert sorted(config.batches) == ["2023", "2024", "2025", "2026"]
    assert config.batch("2026").days == 334
    assert config.batch("2024").days == 366
    assert config.batch("2025").days == 365
    assert config.batch("2026").slot == "2026/01/01/0000"


def test_backfill_unknown_batch_is_rejected() -> None:
    config = load_backfill_config(BACKFILL_PATH)

    with pytest.raises(ConfigError):
        config.batch("2019")


def test_backfill_provinces_are_unique_and_within_indonesia() -> None:
    config = load_backfill_config(BACKFILL_PATH)
    names = [city.name for city in config.cities]

    assert len(names) == len(set(names))
    for city in config.cities:
        assert -11.1 <= city.lat <= 6.1, city.name
        assert 94.5 <= city.lon <= 141.1, city.name
        assert city.capital, city.name


def test_backfill_uses_single_sensor_family() -> None:
    config = load_backfill_config(BACKFILL_PATH)
    sensors = config.raw["firms"]["sensors"]

    assert sensors == ["MODIS_SP", "MODIS_NRT"]


def test_backfill_sources_present() -> None:
    config = load_backfill_config(BACKFILL_PATH)

    assert config.source("air_quality")["file"] == "latest_air_quality.csv"
    assert config.source("weather")["file"] == "latest_weather.csv"
    assert config.source("firms")["file"] == "latest_hotspots.csv"
    assert config.source("mcd_burned_scar")["file"] == "latest_burned_scar.csv"


def test_backfill_config_rejects_unknown_file() -> None:
    with pytest.raises(ConfigError):
        load_backfill_config(REPO_ROOT / "configs" / "tidak-ada.yaml")


def test_train_config_loads() -> None:
    config = load_train_config(TRAIN_PATH)

    assert config.dataset["target"] == "target_fire_risk_next_day"
    assert len(config.numeric_features) == 26
    assert config.categorical_features == ("province",)
    assert "target_fire_risk_next_day" in config.excluded
    assert config.split.train.start.isoformat() == "2023-01-01"
    assert config.split.test.end.isoformat() == "2026-11-30"
    assert config.split.purge_days == 1
    assert config.model["params"]["learning_rate"] == 0.03


def test_train_config_splits_are_ordered() -> None:
    config = load_train_config(TRAIN_PATH)

    assert config.split.train.end < config.split.valid.start
    assert config.split.valid.end < config.split.test.start


def test_train_config_rejects_target_as_feature(tmp_path) -> None:
    payload = load_yaml(TRAIN_PATH)
    payload["features"]["numeric"].append("target_fire_risk_next_day")
    broken = tmp_path / "train.yaml"
    broken.write_text(yaml.safe_dump(payload), encoding="utf-8")

    with pytest.raises(ConfigError, match="Target"):
        load_train_config(broken)


def test_base_config_is_valid_yaml() -> None:
    payload = load_yaml(BASE_PATH)

    assert payload["dataset"]["table"] == "ml_karhutla_features"
    assert payload["split"]["strategy"] == "time"
