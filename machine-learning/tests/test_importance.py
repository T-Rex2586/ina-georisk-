"""Pengujian pemetaan nama fitur pada importance."""

from __future__ import annotations

import numpy as np
import pytest
from lightgbm import LGBMClassifier

from src.training.train import importance_frame


def test_importance_uses_real_feature_names() -> None:
    rng = np.random.default_rng(42)
    x = rng.normal(size=(60, 3))
    y = (x[:, 0] > 0).astype(int)
    model = LGBMClassifier(n_estimators=10, verbose=-1)
    model.fit(x, y)

    frame = importance_frame(model, ["temp_mean", "hotspot_count_50km", "province"])

    assert list(frame.columns) == ["feature", "gain", "split"]
    assert set(frame["feature"]) == {"temp_mean", "hotspot_count_50km", "province"}
    assert not frame["feature"].str.startswith("Column").any()
    assert len(frame) == 3


def test_importance_rejects_name_mismatch() -> None:
    rng = np.random.default_rng(42)
    x = rng.normal(size=(20, 2))
    y = (x[:, 0] > 0).astype(int)
    model = LGBMClassifier(n_estimators=5, verbose=-1).fit(x, y)

    with pytest.raises(ValueError):
        importance_frame(model, ["hanya_satu"])
