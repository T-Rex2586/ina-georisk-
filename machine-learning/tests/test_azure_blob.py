"""Pengujian guard Azure: tidak ada operasi jaringan tanpa konfirmasi."""

from __future__ import annotations

from pathlib import Path

import pytest

from src.data.azure_blob import AzureTargetError, upload_files
from src.shared.config import Settings


def make_settings() -> Settings:
    return Settings(
        _env_file=None,
        azure_subscription_id="00000000-0000-0000-0000-000000000000",
        azure_resource_group="rg-test",
        azure_storage_account="sttest",
    )


def test_upload_without_confirm_is_rejected(tmp_path: Path) -> None:
    payload = tmp_path / "file.txt"
    payload.write_text("x", encoding="utf-8")

    with pytest.raises(AzureTargetError):
        upload_files(make_settings(), [(payload, "runs/x")], "bronze", confirm=False)


def test_upload_dry_run_needs_no_network(tmp_path: Path) -> None:
    payload = tmp_path / "file.txt"
    payload.write_text("x", encoding="utf-8")

    result = upload_files(
        make_settings(), [(payload, "runs/x")], "bronze", confirm=True, dry_run=True
    )

    assert result.uploaded == ()
    assert result.skipped == ("runs/x",)
