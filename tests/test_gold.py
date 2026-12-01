"""Pengujian pembentukan gold lokal."""

from __future__ import annotations

from datetime import date

import numpy as np
import pandas as pd
import pytest

from src.features.gold import (
    FINAL_COLUMNS,
    assemble,
    daily_environment,
    haversine_km,
    hotspot_daily,
    scar_daily,
)


def _hourly() -> tuple[pd.DataFrame, pd.DataFrame]:
    stamps = pd.to_datetime(["2026-01-01T00:00Z", "2026-01-01T01:00Z"], utc=True)
    aq = pd.DataFrame(
        {
            "location": ["Aceh", "Aceh"],
            "province": ["Aceh", "Aceh"],
            "latitude": [5.55, 5.55],
            "longitude": [95.32, 95.32],
            "timestamp_utc": stamps,
            "pm2_5": [10.0, 20.0],
            "pm10": [12.0, 22.0],
            "carbon_monoxide": [300.0, 400.0],
            "us_aqi": [60, 80],
        }
    )
    weather = pd.DataFrame(
        {
            "location": ["Aceh", "Aceh"],
            "timestamp_utc": stamps,
            "temperature_2m": [26.0, 28.0],
            "relative_humidity_2m": [90, 80],
            "precipitation": [0.0, 0.5],
            "wind_speed_10m": [3.0, 5.0],
            "wind_direction_10m": [180, 200],
            "surface_pressure": [1010.0, 1012.0],
        }
    )
    return aq, weather


def _daily() -> pd.DataFrame:
    dates = [date(2026, 1, day) for day in (1, 2, 3, 4)]
    return pd.DataFrame(
        {
            "location": ["Aceh"] * 4,
            "province": ["Aceh"] * 4,
            "latitude": [5.55] * 4,
            "longitude": [95.32] * 4,
            "date": dates,
            "temp_mean": [27.0] * 4,
            "temp_max": [28.0] * 4,
            "humidity_mean": [85.0] * 4,
            "humidity_min": [80.0] * 4,
            "precip_sum": [0.5, 0.5, 2.0, 0.2],
            "wind_speed_mean": [4.0] * 4,
            "wind_speed_max": [5.0] * 4,
            "wind_direction_mean": [190.0] * 4,
            "pressure_mean": [1011.0] * 4,
            "pm2_5_mean": [10.0, 20.0, 30.0, 40.0],
            "pm2_5_max": [12.0, 22.0, 32.0, 42.0],
            "pm10_mean": [13.0] * 4,
            "co_mean": [300.0] * 4,
            "us_aqi_max": [60.0] * 4,
            "is_dry_day": [1, 1, 0, 1],
        }
    )


def test_haversine_known_distance() -> None:
    assert haversine_km(np.array([5.55]), np.array([95.32]), 5.55, 95.32)[0] == pytest.approx(0.0)
    distance = haversine_km(np.array([6.55]), np.array([95.32]), 5.55, 95.32)[0]
    assert 110.0 < distance < 112.0


def test_daily_environment_aggregates() -> None:
    aq, weather = _hourly()

    daily = daily_environment(aq, weather, dry_day_precip_mm=1.0)

    assert len(daily) == 1
    row = daily.iloc[0]
    assert row["temp_mean"] == pytest.approx(27.0)
    assert row["temp_max"] == pytest.approx(28.0)
    assert row["precip_sum"] == pytest.approx(0.5)
    assert row["us_aqi_max"] == 80
    assert row["is_dry_day"] == 1


def test_hotspot_daily_counts_within_radius() -> None:
    firms = pd.DataFrame(
        {
            "latitude": [5.56, 6.60, 5.57, 5.54],
            "longitude": [95.33, 95.33, 95.31, 95.33],
            "acq_date": pd.to_datetime(
                ["2026-01-01", "2026-01-01", "2026-01-02", "2026-01-01"], utc=True
            ),
            "frp": [10.0, 99.0, 5.0, 5.0],
            "brightness": [320.0, 330.0, 310.0, 315.0],
        }
    )
    locations = pd.DataFrame(
        {
            "location": ["Aceh"],
            "province": ["Aceh"],
            "latitude": [5.55],
            "longitude": [95.32],
        }
    )

    counts = hotspot_daily(firms, locations, radius_km=50.0).set_index("date")

    assert counts.loc[date(2026, 1, 1), "hotspot_count_50km"] == 2
    assert counts.loc[date(2026, 1, 1), "frp_sum_50km"] == pytest.approx(15.0)
    assert counts.loc[date(2026, 1, 2), "hotspot_count_50km"] == 1


def test_scar_daily_uses_bbox() -> None:
    scar = pd.DataFrame(
        {
            "item_id": ["A", "B"],
            "bbox_west": [90.0, 0.0],
            "bbox_south": [0.0, 0.0],
            "bbox_east": [100.0, 1.0],
            "bbox_north": [10.0, 1.0],
            "start_datetime": pd.to_datetime(["2026-01-01", "2026-01-01"], utc=True),
        }
    )
    locations = pd.DataFrame(
        {"location": ["Aceh"], "province": ["Aceh"], "latitude": [5.55], "longitude": [95.32]}
    )

    result = scar_daily(scar, locations)

    assert result["mcd_burned_scar_tiles_count"].iloc[0] == 1


def test_assemble_lag_and_target() -> None:
    daily = _daily()
    hotspots = pd.DataFrame(
        {
            "location": ["Aceh"] * 4,
            "date": daily["date"],
            "hotspot_count_50km": [0, 3, 1, 0],
            "frp_sum_50km": [0.0, 30.0, 10.0, 0.0],
            "brightness_max_50km": [0.0, 320.0, 310.0, 0.0],
        }
    )
    scar = pd.DataFrame(
        {
            "location": ["Aceh"],
            "mcd_burned_scar_tiles_count": [2],
            "mcd_latest_tile_date": pd.to_datetime(["2025-09-01"], utc=True),
        }
    )

    gold = assemble(daily, hotspots, scar)

    assert list(gold.columns)[: len(FINAL_COLUMNS)] == list(FINAL_COLUMNS)
    assert gold["hotspot_lag_1d"].tolist() == [0, 0, 3, 1]
    assert gold["hotspot_lag_3d"].tolist() == [0, 0, 0, 0]
    assert gold["has_hotspot_today"].tolist() == [0, 1, 1, 0]
    assert gold["dry_days_3d"].tolist() == [1, 2, 2, 2]
    assert gold["target_hotspot_count_next_day"].iloc[:3].tolist() == [3.0, 1.0, 0.0]
    assert pd.isna(gold["target_hotspot_count_next_day"].iloc[3])
    assert gold["target_fire_risk_next_day"].iloc[:3].tolist() == [1.0, 1.0, 0.0]
    assert pd.isna(gold["target_fire_risk_next_day"].iloc[3])
    assert gold["mcd_burned_scar_tiles_count"].tolist() == [2, 2, 2, 2]
    assert gold["day_of_year"].tolist() == [1, 2, 3, 4]
