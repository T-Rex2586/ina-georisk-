"""Tes pembentukan label H+1..H+N dari burned area."""

from __future__ import annotations

import numpy as np
import pandas as pd

from src.features.labels import build_labels


def test_forward_labels_and_coverage(tmp_path):
    dates = pd.date_range("2023-08-01", periods=10, freq="D")
    burned = pd.DataFrame(
        {
            "location": "X",
            "province": "X",
            "date": dates,
            "burn_area_ha": [0, 0, 100.0, 0, 0, 0, 50.0, 0, 0, 0],
            "coverage_ok": True,
        }
    )

    build_labels(burned, min_area_ha=21.4659, horizons=(1, 3), output_dir=tmp_path)
    output = pd.read_parquet(tmp_path / "labels_daily.parquet")

    assert output.loc[0, "burn_area_d3"] == 100.0
    assert output.loc[0, "y_d3"] == 1.0
    assert output.loc[1, "y_d1"] == 1.0
    assert output.loc[4, "burn_area_d3"] == 50.0
    assert output.loc[4, "y_d3"] == 1.0
    assert np.isnan(output.loc[7, "y_d3"])
    assert not bool(output.loc[7, "coverage_ok_d3"])


def test_label_threshold_two_pixels(tmp_path):
    dates = pd.date_range("2023-08-01", periods=6, freq="D")
    burned = pd.DataFrame(
        {
            "location": "X",
            "province": "X",
            "date": dates,
            "burn_area_ha": [0, 30.0, 30.0, 0, 0, 0],
            "coverage_ok": True,
        }
    )

    build_labels(burned, min_area_ha=21.4659, horizons=(3,), output_dir=tmp_path)
    output = pd.read_parquet(tmp_path / "labels_daily.parquet")

    assert output.loc[0, "y_d3"] == 1.0
    assert output.loc[0, "y_d3_2px"] == 1.0
