"""Smoke test: modul inti dapat diimpor tanpa efek samping."""

from __future__ import annotations

from src.shared import config, configs, io
from src.shared import logging as app_logging


def test_core_modules_import() -> None:
    assert config.REPO_ROOT.is_dir()
    assert callable(config.get_settings)
    assert callable(configs.load_backfill_config)
    assert callable(io.sha256_file)
    assert callable(app_logging.configure_logging)


def test_repo_root_points_to_project() -> None:
    assert (config.REPO_ROOT / "pyproject.toml").is_file()
    assert (config.REPO_ROOT / "configs" / "backfill.yaml").is_file()
