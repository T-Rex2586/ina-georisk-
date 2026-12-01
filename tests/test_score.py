"""Pengujian scoring lokal memakai artifact model yang ada."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from src.deployment import score

RUN_DIR = Path("models/lgbm/20261201T050749Z")

pytestmark = pytest.mark.skipif(
    not (RUN_DIR / "model.pkl").is_file(), reason="artifact model lokal tidak tersedia"
)


def _sample() -> dict:
    features = json.loads((RUN_DIR / "feature_list.json").read_text(encoding="utf-8"))["features"]
    row = {name: 0.0 for name in features}
    row["province"] = "DKI Jakarta"
    row["temp_mean"] = 27.0
    row["pm2_5_mean"] = 20.0
    row["hotspot_count_50km"] = 2
    return row


def test_init_and_run() -> None:
    score.init(RUN_DIR)

    result = score.run(json.dumps({"data": [_sample()]}))

    assert result["count"] == 1
    prediction = result["predictions"][0]
    assert 0.0 <= prediction["risk_probability"] <= 1.0
    assert prediction["risk_flag"] in (0, 1)
    assert 0.0 <= result["threshold"] <= 1.0


def test_run_accepts_list_payload() -> None:
    score.init(RUN_DIR)

    result = score.run([_sample(), _sample()])

    assert result["count"] == 2
    assert len(result["predictions"]) == 2


def test_missing_feature_is_rejected() -> None:
    score.init(RUN_DIR)
    row = _sample()
    row.pop("temp_mean")

    with pytest.raises(ValueError, match="Fitur hilang"):
        score.run({"data": [row]})


def test_empty_payload() -> None:
    score.init(RUN_DIR)

    result = score.run({"data": []})

    assert result["predictions"] == []
    assert result["count"] == 0


def test_init_rejects_bad_directory(tmp_path: Path) -> None:
    with pytest.raises(FileNotFoundError):
        score.init(tmp_path)
