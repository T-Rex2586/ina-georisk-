"""Tes gate kesegaran data dan normalisasi Bronze."""

from __future__ import annotations

import json

import pandas as pd
import pytest

from scripts.check_freshness import main as check_main
from src.pipelines.feature_refresh import _normalize_raw_frame, assert_monotonic_latest
from src.pipelines.freshness import evaluate_freshness


def _manifest(**overrides):
    base = {
        "requested_end": "2026-12-06",
        "latest_date": "2026-12-06",
        "latest_label_complete_date": "2026-09-21",
        "rows": 55_000,
        "label_complete_rate": 0.78,
        "feature_count": 35,
        "sha256": "new-hash",
        "config_sha256": "config-hash",
        "source_latest": {
            "firms": "2026-12-05",
            "weather": "2026-12-06",
            "air_quality": "2026-12-06",
            "scar": "2026-09-30",
        },
        "validation": {"passed": True},
    }
    base.update(overrides)
    return base


def _state(**overrides):
    base = {
        "run_id": "20261206T054620Z",
        "latest_date": "2026-11-30",
        "latest_label_complete_date": "2026-09-21",
        "row_count": 54_340,
        "data_sha256": "old-hash",
        "feature_count": 35,
        "config_sha256": "config-hash",
    }
    base.update(overrides)
    return base


def test_bootstrap_passes_without_state() -> None:
    result = evaluate_freshness(_manifest())
    assert result["passed"] is True
    assert "bootstrap" in {check["name"] for check in result["checks"]}


def test_gate_skips_when_no_new_labels() -> None:
    result = evaluate_freshness(_manifest(), _state())
    assert result["passed"] is False
    assert "new_labels" in result["reasons"]


def test_gate_passes_with_new_labels_and_hash() -> None:
    manifest = _manifest(latest_label_complete_date="2026-10-31")
    result = evaluate_freshness(manifest, _state())
    assert result["passed"] is True


def test_gate_rejects_row_drop() -> None:
    manifest = _manifest(rows=40_000)
    result = evaluate_freshness(manifest, _state())
    assert "row_count_stable" in result["reasons"]


def test_gate_rejects_stale_weather() -> None:
    manifest = _manifest(
        source_latest={
            "firms": "2026-12-05",
            "weather": "2026-11-01",
            "air_quality": "2026-12-06",
            "scar": "2026-09-30",
        }
    )
    result = evaluate_freshness(manifest, _state())
    assert "weather_fresh" in result["reasons"]


def test_gate_rejects_failed_validation() -> None:
    manifest = _manifest(validation={"passed": False})
    result = evaluate_freshness(manifest, _state())
    assert "validation_passed" in result["reasons"]


def test_gate_rejects_feature_config_change() -> None:
    manifest = _manifest(config_sha256="different-config")
    result = evaluate_freshness(manifest, _state())
    assert "feature_config_stable" in result["reasons"]


def test_gate_rejects_stale_requested_end() -> None:
    manifest = _manifest(
        latest_date="2026-12-01",
        source_latest={
            "firms": "2026-12-01",
            "weather": "2026-12-01",
            "air_quality": "2026-12-01",
            "scar": "2026-09-30",
        },
    )
    result = evaluate_freshness(manifest, _state())
    assert "requested_end_reached" in result["reasons"]


def test_monotonic_guard_allows_forward_or_equal() -> None:
    assert_monotonic_latest(
        {"latest_date": "2026-11-30"}, {"latest_date": "2026-12-06"}
    )
    assert_monotonic_latest(
        {"latest_date": "2026-12-06"}, {"latest_date": "2026-12-06"}
    )


def test_monotonic_guard_rejects_backward() -> None:
    with pytest.raises(RuntimeError, match="mundur"):
        assert_monotonic_latest(
            {"latest_date": "2026-12-06"}, {"latest_date": "2026-12-01"}
        )


def test_monotonic_guard_allows_missing_previous() -> None:
    assert_monotonic_latest(None, {"latest_date": "2026-12-06"})


def test_normalize_daily_weather_adds_location() -> None:
    frame = pd.DataFrame({"province": ["Aceh"], "timestamp_utc": ["2026-12-06T00:00"]})
    normalized = _normalize_raw_frame(frame, "weather")
    assert normalized.loc[0, "location"] == "Aceh"


def test_normalize_base_weather_fills_missing_location() -> None:
    frame = pd.DataFrame(
        {"location": [None], "province": ["Aceh"], "timestamp_utc": ["2026-12-06T00:00"]}
    )
    normalized = _normalize_raw_frame(frame, "weather")
    assert normalized.loc[0, "location"] == "Aceh"


def test_check_freshness_cli_writes_outputs(tmp_path) -> None:
    manifest_path = tmp_path / "manifest.json"
    state_path = tmp_path / "state.json"
    output_path = tmp_path / "gate.json"
    github_output = tmp_path / "github_output.txt"
    manifest_path.write_text(json.dumps(_manifest()), encoding="utf-8")
    state_path.write_text(json.dumps(_state()), encoding="utf-8")

    status = check_main(
        [
            "--manifest",
            str(manifest_path),
            "--state",
            str(state_path),
            "--output",
            str(output_path),
            "--github-output",
            str(github_output),
        ]
    )

    assert status == 0
    result = json.loads(output_path.read_text(encoding="utf-8"))
    assert result["passed"] is False
    assert "new_labels" in result["reasons"]
    assert "passed=false" in github_output.read_text(encoding="utf-8")


def test_check_freshness_cli_can_fail_on_gate(tmp_path) -> None:
    manifest_path = tmp_path / "manifest.json"
    state_path = tmp_path / "state.json"
    output_path = tmp_path / "gate.json"
    manifest_path.write_text(json.dumps(_manifest()), encoding="utf-8")
    state_path.write_text(json.dumps(_state()), encoding="utf-8")

    status = check_main(
        [
            "--manifest",
            str(manifest_path),
            "--state",
            str(state_path),
            "--output",
            str(output_path),
            "--fail-on-gate",
        ]
    )

    assert status == 1
