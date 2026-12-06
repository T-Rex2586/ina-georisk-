"""Tes pembentukan ml_province_day dengan hari cuaca/AQ tidak lengkap."""

from __future__ import annotations

import pandas as pd
import yaml

from src.features.ml_province_day import CANDIDATE_FEATURES, build_ml_province_day


def test_incomplete_last_day_is_dropped(tmp_path) -> None:
    dates = pd.date_range("2024-01-01", periods=3, freq="D")
    rows = []
    for province in ("Aceh", "Bali"):
        for date in dates:
            incomplete = date == dates[-1]
            row = {
                "province": province,
                "date": date,
                "weather_complete": None if incomplete else True,
                "aq_complete": None if incomplete else True,
                "label_same_day": 0.0,
                "label_d0_d2": 0.0,
                "label_d1_d3": 0.0,
                "label_status": "negative",
                "label_complete": True,
                "coverage_complete": True,
            }
            row.update({feature: 1.0 for feature in CANDIDATE_FEATURES})
            rows.append(row)
    frame = pd.DataFrame(rows)

    config_path = tmp_path / "locked.yaml"
    config_path.write_text(
        yaml.safe_dump(
            {
                "features": CANDIDATE_FEATURES,
                "feature_count": len(CANDIDATE_FEATURES),
            }
        ),
        encoding="utf-8",
    )

    manifest = build_ml_province_day(
        frame,
        output_dir=tmp_path / "ml",
        config_dir=tmp_path / "experiments",
        train_end="2024-01-02",
        feature_config=config_path,
    )
    output = pd.read_parquet(tmp_path / "ml/ml_province_day.parquet")

    assert len(output) == 4
    assert output["date"].max() == dates[1]
    assert manifest["dropped_incomplete_rows"] == 2
    assert manifest["latest_date"] == dates[1].date().isoformat()
