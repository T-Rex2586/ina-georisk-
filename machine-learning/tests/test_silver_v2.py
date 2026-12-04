"""Tes Silver v2: FIRMS cleaning, weather/AQ daily, coverage table."""

from __future__ import annotations

import geopandas as gpd
import pandas as pd
from shapely.geometry import Polygon

from src.features.firms import clean_firms
from src.features.mcd64a1_scar import build_coverage_table
from src.features.openmeteo_daily import build_air_quality_daily, build_weather_daily


def _firms_frame() -> pd.DataFrame:
    return pd.DataFrame(
        {
            "sensor": ["MODIS_SP"] * 4,
            "latitude": [1.0, 2.1, 10.0, 1.0],
            "longitude": [1.0, 1.0, 10.0, 1.0],
            "brightness": [300.0] * 4,
            "acq_date": ["2023-01-01"] * 4,
            "acq_time": [100, 200, 300, 400],
            "satellite": ["Terra"] * 4,
            "instrument": ["MODIS"] * 4,
            "confidence": [60, 70, 80, 20],
            "frp": [10.0] * 4,
            "daynight": ["D"] * 4,
            "ingested_at_utc": ["2023-01-01T00:00:00Z"] * 4,
        }
    )


def _provinces() -> gpd.GeoDataFrame:
    return gpd.GeoDataFrame(
        {"province": ["Test"], "province_id": ["T"]},
        geometry=[Polygon([(0, 0), (2, 0), (2, 2), (0, 2)])],
        crs="EPSG:4326",
    )


def test_clean_firms_filters_and_assigns():
    result = clean_firms(_firms_frame(), _provinces(), min_confidence=50, snap_km=25)
    assert len(result) == 3
    assert result["hotspot_id"].is_unique
    assert result["confidence"].min() >= 50
    methods = set(result["assignment_method"])
    assert methods == {"inside", "nearest", "unassigned"}
    unassigned = result[result["assignment_method"] == "unassigned"]
    assert unassigned["province"].isna().all()


def test_weather_daily(tmp_path):
    dates = pd.date_range("2023-01-01", periods=24, freq="h")
    raw = pd.DataFrame(
        {
            "province": "Test",
            "timestamp_utc": dates,
            "temperature_2m": [25.0] * 24,
            "relative_humidity_2m": [60.0] * 24,
            "precipitation": [0.1] * 24,
            "wind_speed_10m": [5.0] * 24,
            "wind_direction_10m": [180.0] * 24,
            "surface_pressure": [1000.0] * 24,
        }
    )
    build_weather_daily(raw, output_dir=tmp_path)
    output = pd.read_parquet(tmp_path / "weather_daily.parquet")
    assert len(output) == 1
    row = output.iloc[0]
    assert row["weather_hours"] == 24
    assert bool(row["weather_complete"])
    assert abs(row["precip_sum"] - 2.4) < 1e-6


def test_air_quality_daily(tmp_path):
    dates = pd.date_range("2023-01-01", periods=24, freq="h")
    raw = pd.DataFrame(
        {
            "province": "Test",
            "timestamp_utc": dates,
            "pm2_5": [10.0] * 24,
            "pm10": [20.0] * 24,
            "carbon_monoxide": [1.0] * 24,
            "us_aqi": [50.0] * 24,
        }
    )
    build_air_quality_daily(raw, output_dir=tmp_path)
    output = pd.read_parquet(tmp_path / "air_quality_daily.parquet")
    assert len(output) == 1
    row = output.iloc[0]
    assert row["aq_hours"] == 24
    assert bool(row["aq_complete"])
    assert row["pm25_mean"] == 10.0


def test_coverage_table(tmp_path):
    matrix = pd.DataFrame(
        {
            "period": ["2023-01"],
            "status": ["partial"],
            "missing_tiles": ["h27v08,h27v09"],
        }
    )
    build_coverage_table(matrix, output_dir=tmp_path)
    output = pd.read_parquet(tmp_path / "mcd64a1_coverage.parquet")
    assert len(output) == 17
    assert (output["status"] == "available").sum() == 15
    assert (output["status"] == "missing").sum() == 2
