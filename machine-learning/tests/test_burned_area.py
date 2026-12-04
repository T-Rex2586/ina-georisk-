"""Tes utilitas burned area MCD64A1 (tanpa akses jaringan)."""

from __future__ import annotations

import numpy as np

from src.features.burned_area import _dates_from_day_of_year, haversine_km


def test_haversine_one_degree():
    distance = haversine_km(0.0, 0.0, 0.0, 1.0)
    assert 110.0 < float(distance) < 112.0


def test_day_of_year_to_date():
    dates = _dates_from_day_of_year(np.array([229, 230]), 2023)
    assert str(dates[0].date()) == "2023-08-17"
    assert str(dates[1].date()) == "2023-08-18"
