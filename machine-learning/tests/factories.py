"""Pembangun DataFrame valid sesuai kontrak untuk pengujian."""

from __future__ import annotations

import pandas as pd

INGESTED = pd.Timestamp("2026-12-01T08:00:00Z")


def air_quality_frame(rows: int = 2) -> pd.DataFrame:
    timestamps = pd.date_range("2026-01-02T00:00", periods=rows, freq="h", tz="UTC")
    return pd.DataFrame(
        {
            "location": ["Pekanbaru"] * rows,
            "province": ["Riau"] * rows,
            "latitude": [0.5] * rows,
            "longitude": [101.399994] * rows,
            "timestamp_utc": timestamps,
            "pm10": [6.8 + index for index in range(rows)],
            "pm2_5": [6.7 + index for index in range(rows)],
            "carbon_monoxide": [256.0] * rows,
            "nitrogen_dioxide": [5.9] * rows,
            "sulphur_dioxide": [1.8] * rows,
            "ozone": [28.0] * rows,
            "us_aqi": pd.array([55] * rows, dtype="Int64"),
            "ingested_at_utc": [INGESTED] * rows,
        }
    )


def weather_frame(rows: int = 2) -> pd.DataFrame:
    timestamps = pd.date_range("2026-01-02T00:00", periods=rows, freq="h", tz="UTC")
    return pd.DataFrame(
        {
            "location": ["Pekanbaru"] * rows,
            "province": ["Riau"] * rows,
            "latitude": [0.52724075] * rows,
            "longitude": [101.41738] * rows,
            "timestamp_utc": timestamps,
            "temperature_2m": [24.8] * rows,
            "relative_humidity_2m": [97.0] * rows,
            "precipitation": [1.1] * rows,
            "wind_speed_10m": [8.4] * rows,
            "wind_direction_10m": [132.0] * rows,
            "surface_pressure": [1011.4] * rows,
            "ingested_at_utc": [INGESTED] * rows,
        }
    )


def firms_frame(rows: int = 2) -> pd.DataFrame:
    return pd.DataFrame(
        {
            "sensor": ["MODIS_SP"] * rows,
            "latitude": [1.06135, 1.10065][:rows],
            "longitude": [117.66885, 117.19391][:rows],
            "brightness": [312.91, 312.15][:rows],
            "acq_date": ["2026-01-02"] * rows,
            "acq_time": pd.array([49, 49][:rows], dtype="Int64"),
            "satellite": ["Terra"] * rows,
            "instrument": ["MODIS"] * rows,
            "confidence": pd.array([66, 45][:rows], dtype="Int64"),
            "frp": [6.7, 6.72][:rows],
            "daynight": ["D"] * rows,
            "ingested_at_utc": [INGESTED] * rows,
        }
    )


def scar_frame() -> pd.DataFrame:
    return pd.DataFrame(
        {
            "item_id": ["MCD64A1.A2026244.h27v08.061.2026314124227"],
            "collection": ["modis-64A1-061"],
            "platform": ["aqua,terra"],
            "tile_horizontal": pd.array([27], dtype="Int64"),
            "tile_vertical": pd.array([8], dtype="Int64"),
            "tile_id": ["h27v08"],
            "start_datetime": pd.to_datetime(["2026-09-01T00:00:00Z"], utc=True),
            "end_datetime": pd.to_datetime(["2026-09-30T23:59:59Z"], utc=True),
            "created": pd.to_datetime([None], utc=True),
            "bbox_west": [90.0],
            "bbox_south": [0.0],
            "bbox_east": [101.542661],
            "bbox_north": [10.0],
            "burn_date_href": ["https://example.test/burn.tif"],
            "burn_date_uncertainty_href": ["https://example.test/unc.tif"],
            "qa_href": ["https://example.test/qa.tif"],
            "first_day_href": ["https://example.test/first.tif"],
            "last_day_href": ["https://example.test/last.tif"],
            "hdf_href": ["https://example.test/hdf.hdf"],
            "ingested_at_utc": [INGESTED],
        }
    )
