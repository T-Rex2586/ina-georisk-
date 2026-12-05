"""Tes scoring model lean provinsi."""

from __future__ import annotations

from pathlib import Path

import pandas as pd
import pytest

from src.deployment import score_province as sp

MODEL_DIR = Path("models/lgbm_province_lean/lean-20261204")
LATEST = Path("data/processed/gold_v2/_serving/latest.parquet")


@pytest.mark.skipif(
    not MODEL_DIR.is_dir() or not LATEST.is_file(),
    reason="artefak model/serving tidak tersedia",
)
def test_score_latest_batch():
    sp.init(MODEL_DIR)
    latest = pd.read_parquet(LATEST)
    payload = latest[sp._features + ["province", "date"]].to_dict(orient="records")
    result = sp.run({"data": payload})

    assert result["count"] == 38
    assert result["topk"]["siaga"] == 5
    assert result["topk"]["waspada"] == 10
    probabilities = [item["risk_probability"] for item in result["predictions"]]
    ranks = [item["rank"] for item in result["predictions"]]
    tiers = {item["tier"] for item in result["predictions"]}

    assert all(0.0 <= value <= 1.0 for value in probabilities)
    assert sorted(ranks) == list(range(1, 39))
    assert tiers <= {"SIAGA", "WASPADA", "NORMAL"}
