"""Backup artifact model ke container Azure terpisah (georisk-ml)."""

from __future__ import annotations

import argparse
import hashlib
import logging
import sys
from pathlib import Path

from src.data.azure_blob import assert_active_subscription, blob_service, upload_files
from src.shared.config import REPO_ROOT, get_settings
from src.shared.io import sha256_file, utc_now_iso, write_json
from src.shared.logging import configure_logging

LOGGER = logging.getLogger("backup")

DEFAULT_CONTAINER = "georisk-ml"


def _resolve(path: str) -> Path:
    candidate = Path(path)
    return candidate if candidate.is_absolute() else REPO_ROOT / candidate


def latest_run(models_dir: Path) -> Path:
    runs = [path for path in models_dir.iterdir() if path.is_dir()]
    if not runs:
        raise FileNotFoundError(f"Tidak ada run di {models_dir}")
    return max(runs, key=lambda path: path.stat().st_mtime)


def build_plan(run_dir: Path, prefix: str) -> list[tuple[Path, str]]:
    files: list[tuple[Path, str]] = []
    for path in sorted(run_dir.iterdir()):
        if path.is_file():
            files.append((path, f"{prefix}/{path.name}"))

    importance = REPO_ROOT / "artifacts" / "training" / run_dir.name / "importance.csv"
    if importance.is_file():
        files.append((importance, f"{prefix}/importance.csv"))
    return files


def verify(service, container: str, blob: str, local: Path) -> bool:
    data = service.get_container_client(container).download_blob(blob).readall()
    return hashlib.sha256(data).hexdigest() == sha256_file(local)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Backup model ke Azure")
    parser.add_argument("--run-dir", default=None)
    parser.add_argument("--container", default=DEFAULT_CONTAINER)
    parser.add_argument("--prefix", default=None)
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--confirm", action="store_true")
    parser.add_argument("--log-level", default="INFO")
    args = parser.parse_args(argv)

    configure_logging(args.log_level)
    logging.getLogger("azure").setLevel(logging.WARNING)
    settings = get_settings()

    try:
        run_dir = (
            _resolve(args.run_dir) if args.run_dir else latest_run(REPO_ROOT / "models" / "lgbm")
        )
    except FileNotFoundError as error:
        LOGGER.error("%s", error)
        return 1

    prefix = args.prefix or f"models/lgbm/{run_dir.name}"
    plan = build_plan(run_dir, prefix)
    total_mb = round(sum(path.stat().st_size for path, _ in plan) / 1024 / 1024, 2)
    LOGGER.info(
        "Backup %s -> %s/%s (%d file, %.2f MB)",
        run_dir.name,
        args.container,
        prefix,
        len(plan),
        total_mb,
    )

    if args.dry_run:
        for path, blob in plan:
            LOGGER.info("  %s -> %s", path.name, blob)
        return 0

    if not args.confirm:
        LOGGER.error("Backup butuh --confirm")
        return 2

    settings.require_azure()
    assert_active_subscription(settings)

    manifest = {
        "created_at": utc_now_iso(),
        "run_id": run_dir.name,
        "container": args.container,
        "prefix": prefix,
        "files": [
            {
                "name": path.name,
                "size_bytes": path.stat().st_size,
                "sha256": sha256_file(path),
            }
            for path, _ in plan
        ],
    }
    local_manifest = REPO_ROOT / "artifacts" / "backup" / f"{run_dir.name}.json"
    write_json(local_manifest, manifest)

    result = upload_files(settings, plan, args.container, confirm=True, overwrite=True)
    LOGGER.info("Upload: %d baru, %d dilewati", len(result.uploaded), len(result.skipped))

    service = blob_service(settings)
    checks = [
        verify(service, args.container, blob, path) for path, blob in plan if path.suffix == ".pkl"
    ]
    if not all(checks):
        LOGGER.error("Verifikasi gagal: file .pkl tidak identik")
        return 1

    manifest_blob = f"{prefix}/backup-manifest.json"
    with local_manifest.open("rb") as handle:
        service.get_blob_client(args.container, manifest_blob).upload_blob(handle, overwrite=True)

    LOGGER.info("Verifikasi sha256 cocok (%d file .pkl)", len(checks))
    LOGGER.info("Manifest: %s", local_manifest)
    return 0


if __name__ == "__main__":
    sys.exit(main())
