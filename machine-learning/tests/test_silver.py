"""Pengujian pembentukan silver dari bronze."""

from __future__ import annotations

from pathlib import Path

import pandas as pd

from src.features.silver import build_silver, clean_firms, clean_hourly, clean_scar


def _aq(rows: int = 2) -> pd.DataFrame:
    return pd.DataFrame(
        {
            "location": ["Aceh"] * rows,
            "province": ["Aceh"] * rows,
            "latitude": [5.55] * rows,
            "longitude": [95.32] * rows,
            "timestamp_utc": ["2026-01-01T00:00", "2026-01-01T01:00"][:rows],
            "pm10": [10.0] * rows,
            "pm2_5": [9.0] * rows,
            "carbon_monoxide": [300.0] * rows,
            "nitrogen_dioxide": [5.0] * rows,
            "sulphur_dioxide": [2.0] * rows,
            "ozone": [30.0] * rows,
            "us_aqi": [60] * rows,
            "ingested_at_utc": ["2026-12-01T00:00:00+00:00"] * rows,
        }
    )


def test_clean_hourly_dedupes_and_adds_partitions() -> None:
    frame = pd.concat([_aq(), _aq().iloc[[1]]], ignore_index=True)
    frame.loc[len(frame) - 1, "pm2_5"] = 99.0
    frame.loc[len(frame) - 1, "ingested_at_utc"] = "2026-12-02T00:00:00+00:00"

    cleaned = clean_hourly(
        frame,
        ("pm10", "pm2_5", "carbon_monoxide", "nitrogen_dioxide", "sulphur_dioxide", "ozone"),
    )

    assert len(cleaned) == 2
    duplicate = cleaned[cleaned["timestamp_utc"] == pd.Timestamp("2026-01-01T01:00Z")]
    assert duplicate["pm2_5"].iloc[0] == 99.0
    assert set(cleaned["year"]) == {2026}
    assert set(cleaned["month"]) == {1}
    assert "UTC" in str(cleaned["timestamp_utc"].dtype)


def test_clean_firms_dedupes_natural_key() -> None:
    frame = pd.DataFrame(
        {
            "sensor": ["MODIS_SP", "MODIS_SP"],
            "latitude": [1.0, 1.0],
            "longitude": [100.0, 100.0],
            "brightness": [310.0, 311.0],
            "acq_date": ["2026-01-01", "2026-01-01"],
            "acq_time": [49, 49],
            "satellite": ["Terra", "Terra"],
            "instrument": ["MODIS", "MODIS"],
            "confidence": [60, 60],
            "frp": [5.0, 6.0],
            "daynight": ["D", "D"],
            "ingested_at_utc": ["2026-12-01T00:00:00+00:00", "2026-12-02T00:00:00+00:00"],
        }
    )

    cleaned = clean_firms(frame)

    assert len(cleaned) == 1
    assert cleaned["frp"].iloc[0] == 6.0


def test_clean_scar_dedupes_items() -> None:
    frame = pd.DataFrame(
        {
            "item_id": ["A", "A"],
            "start_datetime": ["2026-01-01T00:00:00Z", "2026-01-01T00:00:00Z"],
            "bbox_west": [90.0, 90.0],
            "bbox_south": [0.0, 0.0],
            "bbox_east": [100.0, 100.0],
            "bbox_north": [10.0, 10.0],
            "tile_horizontal": [27, 27],
            "tile_vertical": [8, 8],
            "ingested_at_utc": ["2026-12-01T00:00:00+00:00", "2026-12-02T00:00:00+00:00"],
        }
    )

    cleaned = clean_scar(frame)

    assert len(cleaned) == 1


def _write_bronze(root: Path) -> None:
    for source, filename, frame in (
        ("air_quality", "latest_air_quality.csv", _aq()),
        (
            "weather",
            "latest_weather.csv",
            pd.DataFrame(
                {
                    "location": ["Aceh", "Aceh"],
                    "province": ["Aceh", "Aceh"],
                    "latitude": [5.55, 5.55],
                    "longitude": [95.32, 95.32],
                    "timestamp_utc": ["2026-01-01T00:00", "2026-01-01T01:00"],
                    "temperature_2m": [26.0, 27.0],
                    "relative_humidity_2m": [90, 88],
                    "precipitation": [0.0, 0.2],
                    "wind_speed_10m": [3.0, 3.5],
                    "wind_direction_10m": [180, 190],
                    "surface_pressure": [1010.0, 1010.2],
                    "ingested_at_utc": ["2026-12-01T00:00:00+00:00"] * 2,
                }
            ),
        ),
        (
            "firms",
            "latest_hotspots.csv",
            pd.DataFrame(
                {
                    "sensor": ["MODIS_SP"],
                    "latitude": [5.6],
                    "longitude": [95.4],
                    "brightness": [320.0],
                    "acq_date": ["2026-01-01"],
                    "acq_time": [100],
                    "satellite": ["Terra"],
                    "instrument": ["MODIS"],
                    "confidence": [70],
                    "frp": [8.0],
                    "daynight": ["D"],
                    "ingested_at_utc": ["2026-12-01T00:00:00+00:00"],
                }
            ),
        ),
        (
            "mcd_burned_scar",
            "latest_burned_scar.csv",
            pd.DataFrame(
                {
                    "item_id": ["A"],
                    "collection": ["modis-64A1-061"],
                    "platform": ["aqua,terra"],
                    "tile_horizontal": [27],
                    "tile_vertical": [8],
                    "tile_id": ["h27v08"],
                    "start_datetime": ["2026-01-01T00:00:00Z"],
                    "end_datetime": ["2026-01-31T23:59:59Z"],
                    "created": [None],
                    "bbox_west": [90.0],
                    "bbox_south": [0.0],
                    "bbox_east": [100.0],
                    "bbox_north": [10.0],
                    "burn_date_href": ["a"],
                    "burn_date_uncertainty_href": ["b"],
                    "qa_href": ["c"],
                    "first_day_href": ["d"],
                    "last_day_href": ["e"],
                    "hdf_href": ["f"],
                    "ingested_at_utc": ["2026-12-01T00:00:00+00:00"],
                }
            ),
        ),
    ):
        directory = root / source
        directory.mkdir(parents=True, exist_ok=True)
        frame.to_csv(directory / filename, index=False)


def test_build_silver_end_to_end(tmp_path: Path) -> None:
    bronze = tmp_path / "bronze"
    silver = tmp_path / "silver"
    _write_bronze(bronze)

    manifest = build_silver(bronze, silver)

    assert manifest["sources"]["air_quality"]["rows"] == 2
    assert manifest["sources"]["firms"]["rows"] == 1
    assert (silver / "air_quality").is_dir()
    loaded = pd.read_parquet(silver / "air_quality", engine="pyarrow")
    assert len(loaded) == 2
    assert "year" in loaded.columns
