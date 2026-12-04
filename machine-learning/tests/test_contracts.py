"""Pengujian kontrak skema bronze."""

from __future__ import annotations

import pandas as pd
import pytest

from src.data.backfill.contracts import ContractError, serialize_frame, validate_frame
from tests.factories import air_quality_frame, firms_frame, scar_frame, weather_frame


def test_air_quality_contract_passes() -> None:
    frame = validate_frame(air_quality_frame(), "air_quality")
    assert list(frame.columns)[0] == "location"
    assert list(frame.columns)[-1] == "ingested_at_utc"
    assert len(frame) == 2


def test_weather_contract_passes() -> None:
    frame = validate_frame(weather_frame(), "weather")
    assert frame["temperature_2m"].dtype == "float64"


def test_firms_contract_allows_nullable_columns() -> None:
    source = firms_frame()
    source.loc[:, "confidence"] = pd.NA
    frame = validate_frame(source, "firms")
    assert frame["confidence"].isna().all()


def test_scar_contract_passes() -> None:
    frame = validate_frame(scar_frame(), "mcd_burned_scar")
    assert frame["item_id"].iloc[0].startswith("MCD64A1")


def test_missing_column_is_rejected() -> None:
    source = air_quality_frame().drop(columns=["pm2_5"])
    with pytest.raises(ContractError, match="kolom hilang"):
        validate_frame(source, "air_quality")


def test_extra_column_is_rejected() -> None:
    source = air_quality_frame()
    source["unexpected"] = 1
    with pytest.raises(ContractError, match="kolom tidak dikenal"):
        validate_frame(source, "air_quality")


def test_required_null_is_rejected() -> None:
    source = air_quality_frame()
    source.loc[0, "pm10"] = None
    with pytest.raises(ContractError, match="wajib pm10"):
        validate_frame(source, "air_quality")


def test_non_numeric_value_is_rejected() -> None:
    source = air_quality_frame()
    source["pm10"] = source["pm10"].astype(object)
    source.loc[0, "pm10"] = "tidak-angka"
    with pytest.raises(ContractError, match="non-numerik"):
        validate_frame(source, "air_quality")


def test_column_order_is_normalized() -> None:
    source = air_quality_frame()
    shuffled = source[list(reversed(source.columns))]
    frame = validate_frame(shuffled, "air_quality")
    assert list(frame.columns) == list(validate_frame(source, "air_quality").columns)


def test_serialize_formats_time_and_ingested() -> None:
    frame = validate_frame(air_quality_frame(rows=1), "air_quality")
    serialized = serialize_frame(frame, "air_quality")

    assert serialized["timestamp_utc"].iloc[0] == "2026-01-02T00:00"
    assert serialized["ingested_at_utc"].iloc[0].endswith("+00:00")
    assert str(serialized["us_aqi"].iloc[0]) == "55"


def test_unknown_source_is_rejected() -> None:
    with pytest.raises(ContractError):
        validate_frame(air_quality_frame(), "tidak_ada")
