"""Pengujian split temporal dan purge."""

from __future__ import annotations

from datetime import date

import pandas as pd
import pytest

from src.shared.configs import SplitConfig, SplitRange
from src.training.dataset import temporal_split


def _frame() -> pd.DataFrame:
    dates = pd.date_range("2023-01-01", periods=20, freq="D")
    return pd.DataFrame(
        {
            "location": ["Aceh"] * 20,
            "date": dates,
            "target_fire_risk_next_day": [0, 1] * 10,
        }
    )


def _config(purge: int = 1) -> SplitConfig:
    return SplitConfig(
        train=SplitRange(date(2023, 1, 1), date(2023, 1, 10)),
        valid=SplitRange(date(2023, 1, 11), date(2023, 1, 15)),
        test=SplitRange(date(2023, 1, 16), date(2023, 1, 20)),
        purge_days=purge,
    )


def test_split_respects_purge() -> None:
    split = temporal_split(_frame(), _config(purge=1))

    assert split.train["date"].max() == pd.Timestamp("2023-01-09")
    assert split.valid["date"].min() == pd.Timestamp("2023-01-11")
    assert split.valid["date"].max() == pd.Timestamp("2023-01-14")
    assert split.test["date"].min() == pd.Timestamp("2023-01-16")
    assert split.test["date"].max() == pd.Timestamp("2023-01-20")


def test_split_without_purge_keeps_boundaries() -> None:
    split = temporal_split(_frame(), _config(purge=0))

    assert split.train["date"].max() == pd.Timestamp("2023-01-10")
    assert split.valid["date"].max() == pd.Timestamp("2023-01-15")


def test_split_is_chronological_and_disjoint() -> None:
    split = temporal_split(_frame(), _config(purge=1))

    assert split.train["date"].max() < split.valid["date"].min()
    assert split.valid["date"].max() < split.test["date"].min()


def test_split_rejects_empty_window() -> None:
    config = SplitConfig(
        train=SplitRange(date(2024, 1, 1), date(2024, 1, 2)),
        valid=SplitRange(date(2024, 1, 3), date(2024, 1, 4)),
        test=SplitRange(date(2024, 1, 5), date(2024, 1, 6)),
        purge_days=1,
    )

    with pytest.raises(ValueError):
        temporal_split(_frame(), config)
