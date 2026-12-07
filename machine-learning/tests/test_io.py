"""Pengujian utilitas I/O: checksum, JSON atomik, dan direktori."""

from __future__ import annotations

from src.shared.io import (
    ensure_dir,
    file_size_mb,
    read_json,
    sha256_bytes,
    sha256_config,
    sha256_file,
    utc_now_iso,
    write_json,
)


def test_checksum_matches_bytes(tmp_path) -> None:
    payload = b"georisk-backfill"
    target = tmp_path / "sample.bin"
    target.write_bytes(payload)

    assert sha256_file(target) == sha256_bytes(payload)
    assert len(sha256_file(target)) == 64


def test_sha256_config_ignores_line_endings(tmp_path) -> None:
    lf = tmp_path / "config-lf.yaml"
    crlf = tmp_path / "config-crlf.yaml"
    lf.write_bytes(b"features:\n  - rain_3d\n")
    crlf.write_bytes(b"features:\r\n  - rain_3d\r\n")

    assert sha256_config(lf) == sha256_config(crlf)
    assert sha256_file(lf) != sha256_file(crlf)


def test_ensure_dir_is_idempotent(tmp_path) -> None:
    target = tmp_path / "a" / "b" / "c"
    assert ensure_dir(target) == target
    assert ensure_dir(target) == target
    assert target.is_dir()


def test_write_json_roundtrip(tmp_path) -> None:
    target = tmp_path / "nested" / "manifest.json"
    payload = {"run_slot": "2026/01/01/0000", "records": 123, "ok": True}

    write_json(target, payload)

    assert read_json(target) == payload
    assert target.read_text(encoding="utf-8").endswith("\n")
    assert not list(target.parent.glob(".*.tmp"))


def test_write_json_overwrites_atomically(tmp_path) -> None:
    target = tmp_path / "manifest.json"
    write_json(target, {"version": 1})
    write_json(target, {"version": 2})

    assert read_json(target) == {"version": 2}


def test_file_size_mb(tmp_path) -> None:
    target = tmp_path / "small.csv"
    target.write_bytes(b"x" * 2048)

    assert file_size_mb(target) == round(2048 / (1024 * 1024), 3)


def test_utc_now_iso_has_timezone() -> None:
    stamp = utc_now_iso()
    assert "T" in stamp
    assert stamp.endswith("+00:00")
