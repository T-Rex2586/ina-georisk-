"""Pengujian penggabungan slot backfill."""

from __future__ import annotations

import pandas as pd
import pytest

from scripts.merge_slots import merge_frames


def _frame(rows: list[dict]) -> pd.DataFrame:
    return pd.DataFrame(rows)


def test_merge_dedupes_air_quality() -> None:
    left = _frame(
        [
            {"location": "Aceh", "timestamp_utc": "2023-01-01T00:00", "pm10": 1.0},
            {"location": "Aceh", "timestamp_utc": "2023-01-01T01:00", "pm10": 2.0},
        ]
    )
    right = _frame(
        [
            {"location": "Aceh", "timestamp_utc": "2023-01-01T01:00", "pm10": 9.9},
            {"location": "Aceh", "timestamp_utc": "2023-01-01T02:00", "pm10": 3.0},
        ]
    )

    merged = merge_frames([left, right], "air_quality")

    assert len(merged) == 3
    duplicated = merged[merged["timestamp_utc"] == "2023-01-01T01:00"]
    assert duplicated["pm10"].iloc[0] == 9.9


def test_merge_sorts_firms_by_date() -> None:
    left = _frame(
        [
            {
                "sensor": "MODIS_SP",
                "latitude": 1.0,
                "longitude": 100.0,
                "acq_date": "2023-01-02",
                "acq_time": 100,
            }
        ]
    )
    right = _frame(
        [
            {
                "sensor": "MODIS_SP",
                "latitude": 1.0,
                "longitude": 100.0,
                "acq_date": "2023-01-01",
                "acq_time": 200,
            }
        ]
    )

    merged = merge_frames([left, right], "firms")

    assert list(merged["acq_date"]) == ["2023-01-01", "2023-01-02"]


def test_merge_rejects_empty() -> None:
    with pytest.raises(ValueError):
        merge_frames([pd.DataFrame()], "air_quality")
