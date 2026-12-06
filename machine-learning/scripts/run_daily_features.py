"""CLI: refresh fitur Gold v2 dari Bronze terbaru.

Contoh Azure ML:
    python -m scripts.run_daily_features \
        --end 2026-12-06 \
        --artifact-container georisk-ml \
        --base-container georisk-ml \
        --daily-container bronze

Contoh lokal (tanpa upload):
    python -m scripts.run_daily_features --end 2026-11-30 \
        --skip-download --skip-upload
"""

from __future__ import annotations

import argparse
import json
import logging
import os
import sys
from datetime import UTC, datetime
from pathlib import Path

from src.pipelines.feature_refresh import FeatureRunConfig, run_feature_refresh
from src.shared.config import REPO_ROOT
from src.shared.logging import configure_logging

LOGGER = logging.getLogger("daily-features")


def _resolve(path: str) -> Path:
    target = Path(path)
    return target if target.is_absolute() else (REPO_ROOT / target)


def _default_work_dir() -> str:
    return os.environ.get(
        "GEORISK_WORK_DIR", str(Path(os.environ.get("TEMP", "/tmp")) / "georisk-features")
    )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Refresh Gold v2 dari Bronze")
    parser.add_argument("--start", default="2023-01-01")
    parser.add_argument(
        "--end", default=os.environ.get("END") or datetime.now(UTC).date().isoformat()
    )
    parser.add_argument("--version", default=os.environ.get("VERSION", ""))
    parser.add_argument("--work-dir", default=_default_work_dir())
    parser.add_argument("--account", default=os.environ.get("AZURE_STORAGE_ACCOUNT", "georisk"))
    parser.add_argument("--artifact-container", default="georisk-ml")
    parser.add_argument("--artifact-prefix", default="gold_v2")
    parser.add_argument("--daily-container", default="bronze")
    parser.add_argument("--base-container", default="georisk-ml")
    parser.add_argument("--base-prefix", default="bronze/runs/2023/01/01/0000")
    parser.add_argument("--seed-prefix", default="feature_seed")
    parser.add_argument("--train-end", default="2025-12-31")
    parser.add_argument(
        "--config", default="experiments/lgbm-province-d0d2.yaml"
    )
    parser.add_argument("--local-base", help="Folder sumber Bronze dasar lokal")
    parser.add_argument("--local-seed", help="Folder seed lokal (4 file)")
    parser.add_argument("--local-slots", help="Folder slot harian lokal")
    parser.add_argument(
        "--skip-download",
        action="store_true",
        help="Pakai data repo lokal (untuk uji tanpa Azure).",
    )
    parser.add_argument("--skip-upload", action="store_true")
    parser.add_argument("--log-level", default="INFO")
    args = parser.parse_args(argv)

    configure_logging(args.log_level)
    version = args.version or datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")
    config = FeatureRunConfig(
        work_dir=_resolve(args.work_dir),
        start=args.start,
        end=args.end,
        version=version,
        account=args.account,
        artifact_container=args.artifact_container,
        artifact_prefix=args.artifact_prefix,
        daily_container=args.daily_container,
        base_container=args.base_container,
        base_prefix=args.base_prefix,
        seed_prefix=args.seed_prefix,
        train_end=args.train_end,
        config_path=_resolve(args.config),
    )

    try:
        manifest = run_feature_refresh(
            config,
            local_base=_resolve(args.local_base) if args.local_base else None,
            local_seed=_resolve(args.local_seed) if args.local_seed else None,
            local_slots=_resolve(args.local_slots) if args.local_slots else None,
            skip_download=args.skip_download,
            skip_upload=args.skip_upload,
        )
    except Exception:  # noqa: BLE001 - CLI harus menampilkan traceback lengkap
        LOGGER.exception("Refresh fitur gagal")
        return 1

    summary = {
        "version": manifest["data_version"],
        "latest_date": manifest["latest_date"],
        "latest_label_complete_date": manifest["latest_label_complete_date"],
        "rows": manifest["rows"],
        "feature_count": manifest["feature_count"],
        "sha256": manifest["sha256"],
        "validation_passed": manifest["validation"]["passed"],
        "uploaded": not args.skip_upload,
    }
    print(json.dumps(summary, indent=2))
    LOGGER.info(
        "Selesai: versi %s, %d baris, data terakhir %s, label terakhir %s",
        summary["version"],
        summary["rows"],
        summary["latest_date"],
        summary["latest_label_complete_date"],
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
