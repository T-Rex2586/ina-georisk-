"""Pengujian analisis sinyal target (proxy radius hotspot)."""

from __future__ import annotations

from datetime import date

import numpy as np
import pandas as pd
import pytest

from scripts.analyze_signal import (
    complete_grid,
    daily_counts,
    haversine_km,
    resolve_range,
    summarize,
)
from src.shared.configs import City

CITIES = (
    City(name="Aceh", province="Aceh", lat=5.55, lon=95.32),
    City(name="Bali", province="Bali", lat=-8.65, lon=115.22),
)


def test_haversine_same_point_is_zero() -> None:
    assert haversine_km(np.array([5.55]), np.array([95.32]), 5.55, 95.32)[0] == pytest.approx(0.0)


def test_haversine_one_degree_latitude() -> None:
    distance = haversine_km(np.array([6.55]), np.array([95.32]), 5.55, 95.32)[0]
    assert 110.0 < distance < 112.0


def _firms() -> pd.DataFrame:
    return pd.DataFrame(
        {
            "latitude": [5.55, 5.56, -8.65, 0.0],
            "longitude": [95.32, 95.33, 115.22, 120.0],
            "acq_date": ["2026-01-01", "2026-01-01", "2026-01-02", "2026-01-02"],
        }
    )


def test_daily_counts_groups_near_cities() -> None:
    counts = daily_counts(_firms(), CITIES, 50.0).set_index(["province", "date"])["count"]

    assert counts[("Aceh", date(2026, 1, 1))] == 2
    assert counts[("Bali", date(2026, 1, 2))] == 1


def test_complete_grid_fills_missing_days_with_zero() -> None:
    counts = daily_counts(_firms(), CITIES, 50.0)
    grid = complete_grid(counts, CITIES, date(2026, 1, 1), date(2026, 1, 3))

    assert len(grid) == 2 * 3
    assert grid["count"].sum() == 3
    assert (grid[grid["province"] == "Bali"]["count"] == 0).sum() == 2


def test_summarize_reports_positive_rate() -> None:
    counts = daily_counts(_firms(), CITIES, 50.0)
    grid = complete_grid(counts, CITIES, date(2026, 1, 1), date(2026, 1, 3))

    report = summarize(grid, hotspots=4, radius_km=50.0)

    assert report["province_days"] == 6
    assert report["positive_days"] == 2
    assert report["positive_rate"] == pytest.approx(2 / 6, abs=1e-4)
    assert report["provinces"] == 2
    assert len(report["per_month"]) == 1


def test_resolve_range_prefers_manifest(tmp_path) -> None:
    import json

    payload = {"backfill_range": {"start": "2023-01-01", "end": "2023-12-31"}}
    (tmp_path / "manifest.json").write_text(json.dumps(payload), encoding="utf-8")

    start, end = resolve_range(tmp_path, date(2020, 1, 1), date(2020, 12, 31))

    assert start == date(2023, 1, 1)
    assert end == date(2023, 12, 31)


def test_resolve_range_falls_back_without_manifest(tmp_path) -> None:
    start, end = resolve_range(tmp_path, date(2020, 1, 1), date(2020, 12, 31))

    assert start == date(2020, 1, 1)
    assert end == date(2020, 12, 31)
