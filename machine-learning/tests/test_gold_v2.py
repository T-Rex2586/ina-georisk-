"""Tes Gold v2: tier, history features, VIF."""

from __future__ import annotations

import numpy as np
import pandas as pd

from src.features.hotspot_scar_label import _tier
from src.features.ml_province_day import _add_history, select_vif


def test_tier_mapping():
    gaps = pd.Series([0, 3, 4, 7, 8, 14, 15, None])
    tiers = _tier(gaps).tolist()
    assert tiers == [
        "kuat",
        "kuat",
        "sedang",
        "sedang",
        "lemah",
        "lemah",
        "kandidat",
        "kandidat",
    ]


def test_history_features():
    dates = pd.date_range("2023-01-01", periods=10, freq="D")
    frame = pd.DataFrame(
        {
            "province": "Test",
            "date": dates,
            "hotspot_count": list(range(1, 11)),
            "frp_sum": [10.0] * 10,
            "precip_sum": [1.0] * 10,
            "weather_complete": [True] * 10,
        }
    )
    output = _add_history(frame)
    assert output.loc[0, "hotspot_lag1"] == 0
    assert output.loc[1, "hotspot_lag1"] == 1
    assert output.loc[3, "hotspot_lag3"] == 1
    assert output.loc[2, "precip_3d"] == 3.0
    assert output.loc[6, "precip_7d"] == 7.0
    assert output.loc[6, "dry_days_7d"] == 0


def test_vif_protects_hotspot_count():
    rng = np.random.default_rng(42)
    frame = pd.DataFrame(
        {
            "hotspot_count": np.arange(100, dtype=float),
            "x": np.arange(100, dtype=float) * 2 + rng.normal(scale=0.1, size=100),
            "y": rng.normal(size=100),
        }
    )
    selected, dropped = select_vif(
        frame, ["hotspot_count", "x", "y"], threshold=10.0, target_count=2
    )
    assert "hotspot_count" in selected
    assert "x" not in selected
    assert len(selected) == 2
    assert any(item["feature"] == "x" for item in dropped)
