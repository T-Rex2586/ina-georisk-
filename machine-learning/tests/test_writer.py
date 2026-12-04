"""Pengujian penulisan slot bronze: layout, manifest, checksum, resume."""

from __future__ import annotations

from datetime import UTC, date, datetime
from pathlib import Path

import pytest

from src.data.backfill.writer import build_slot, load_slot, upload_plan
from src.shared.configs import BackfillConfig
from tests.factories import air_quality_frame, firms_frame


def make_config(slot: str = "2026/01/01/0000") -> BackfillConfig:
    return BackfillConfig(
        slot=slot,
        start=date(2026, 1, 1),
        end=date(2026, 1, 3),
        timezone="UTC",
        cities=(),
        raw={},
    )


def test_build_slot_writes_layout_and_manifest(tmp_path: Path) -> None:
    stamp = datetime(2026, 12, 1, 8, 0, tzinfo=UTC)

    build = build_slot(
        {"air_quality": air_quality_frame(), "firms": firms_frame()},
        make_config(),
        tmp_path,
        generated_at=stamp,
    )

    latest = build.root / "air_quality" / "latest_air_quality.csv"
    history = build.root / "air_quality" / "history" / "air_quality_20261201T080000Z.csv"
    assert latest.is_file()
    assert history.is_file()
    assert latest.read_bytes() == history.read_bytes()

    manifest = build.manifest
    assert manifest["run_slot"] == "2026/01/01/0000"
    assert manifest["mode"] == "backfill"
    assert manifest["summary"] == {"total_sources": 2, "succeeded": 2, "failed": 0}
    assert manifest["totals"]["records"] == 4
    assert manifest["sources"]["air_quality"]["records"] == 2
    assert len(manifest["sources"]["air_quality"]["sha256"]) == 64


def test_upload_plan_uses_full_slot_path(tmp_path: Path) -> None:
    build = build_slot(
        {"air_quality": air_quality_frame()},
        make_config(),
        tmp_path,
        generated_at=datetime(2026, 12, 1, 8, 0, tzinfo=UTC),
    )

    plan = upload_plan(build)

    blobs = {blob for _, blob in plan}
    assert "runs/2026/01/01/0000/air_quality/latest_air_quality.csv" in blobs
    assert "runs/2026/01/01/0000/manifest.json" in blobs
    assert all(path.is_file() for path, _ in plan)


def test_resume_reuses_generated_at(tmp_path: Path) -> None:
    config = make_config()
    first = build_slot(
        {"air_quality": air_quality_frame()},
        config,
        tmp_path,
        generated_at=datetime(2026, 12, 1, 8, 0, tzinfo=UTC),
    )
    second = build_slot(
        {"air_quality": air_quality_frame()},
        config,
        tmp_path,
        generated_at=datetime(2026, 12, 2, 9, 30, tzinfo=UTC),
        resume=True,
    )

    assert second.manifest["generated_at"] == first.manifest["generated_at"]
    assert (
        second.manifest["sources"]["air_quality"]["sha256"]
        == first.manifest["sources"]["air_quality"]["sha256"]
    )


def test_merge_preserves_other_sources(tmp_path: Path) -> None:
    config = make_config()
    build_slot(
        {"air_quality": air_quality_frame()},
        config,
        tmp_path,
        generated_at=datetime(2026, 12, 1, 8, 0, tzinfo=UTC),
    )

    merged = build_slot(
        {"firms": firms_frame()},
        config,
        tmp_path,
        generated_at=datetime(2026, 12, 2, 9, 30, tzinfo=UTC),
        merge=True,
    )

    assert set(merged.manifest["sources"]) == {"air_quality", "firms"}
    assert merged.manifest["summary"]["succeeded"] == 2
    assert merged.manifest["totals"]["records"] == 4
    # generated_at lama dipertahankan agar ingested_at konsisten.
    assert merged.manifest["generated_at"] == "2026-12-01T08:00:00+00:00"


def test_without_merge_manifest_is_replaced(tmp_path: Path) -> None:
    config = make_config()
    build_slot({"air_quality": air_quality_frame()}, config, tmp_path)
    replaced = build_slot({"firms": firms_frame()}, config, tmp_path)

    assert set(replaced.manifest["sources"]) == {"firms"}
    assert replaced.manifest["totals"]["records"] == 2


def test_checksum_is_stable_for_same_timestamp(tmp_path: Path) -> None:
    stamp = datetime(2026, 12, 1, 8, 0, tzinfo=UTC)
    left = build_slot({"firms": firms_frame()}, make_config(), tmp_path / "a", generated_at=stamp)
    right = build_slot({"firms": firms_frame()}, make_config(), tmp_path / "b", generated_at=stamp)

    assert (
        left.manifest["sources"]["firms"]["sha256"] == right.manifest["sources"]["firms"]["sha256"]
    )


def test_failures_recorded_in_manifest(tmp_path: Path) -> None:
    build = build_slot(
        {"air_quality": air_quality_frame()},
        make_config(),
        tmp_path,
        generated_at=datetime(2026, 12, 1, 8, 0, tzinfo=UTC),
        failures={"firms": "RuntimeError: timeout"},
    )

    assert build.manifest["summary"] == {
        "total_sources": 2,
        "succeeded": 1,
        "failed": 1,
    }
    assert build.manifest["sources"]["firms"]["status"] == "failed"


def test_load_slot_requires_manifest(tmp_path: Path) -> None:
    with pytest.raises(FileNotFoundError):
        load_slot(tmp_path / "tidak-ada")


def test_load_slot_roundtrip(tmp_path: Path) -> None:
    build = build_slot(
        {"air_quality": air_quality_frame()},
        make_config(),
        tmp_path,
        generated_at=datetime(2026, 12, 1, 8, 0, tzinfo=UTC),
    )

    loaded = load_slot(build.root)

    assert loaded.manifest["run_slot"] == build.manifest["run_slot"]
    assert len(loaded.files) == len(build.files)


def test_history_copy_can_be_disabled(tmp_path: Path) -> None:
    build = build_slot(
        {"air_quality": air_quality_frame()},
        make_config(),
        tmp_path,
        generated_at=datetime(2026, 12, 1, 8, 0, tzinfo=UTC),
        history_copy=False,
    )

    source_dir = build.root / "air_quality"
    assert (source_dir / "latest_air_quality.csv").is_file()
    assert not (source_dir / "history").exists()
    assert build.manifest["sources"]["air_quality"]["history"] is None
