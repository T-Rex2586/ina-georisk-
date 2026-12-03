"""Upload dataset lokal (bronze/silver/gold) ke container Azure terpisah.

Layout tujuan:
    <container>/bronze/runs/2023/01/01/0000/...
    <container>/silver/...
    <container>/gold/...
    <container>/upload-manifest.json
"""

from __future__ import annotations

import argparse
import logging
import sys
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

from src.data.azure_blob import assert_active_subscription, blob_service
from src.shared.config import REPO_ROOT, get_settings
from src.shared.io import file_size_mb, sha256_file, utc_now_iso, write_json
from src.shared.logging import configure_logging

LOGGER = logging.getLogger("upload")

DEFAULT_MAPPING = (
    ("data/backfill/_merged/2023/01/01/0000", "bronze/runs/2023/01/01/0000"),
    ("data/processed/silver", "silver"),
    ("data/processed/gold", "gold"),
)


@dataclass(frozen=True)
class UploadEntry:
    local: Path
    blob: str
    size_mb: float
    sha256: str


def _resolve(path: str) -> Path:
    candidate = Path(path)
    return candidate if candidate.is_absolute() else REPO_ROOT / candidate


def build_plan(mapping: tuple[tuple[str, str], ...]) -> list[UploadEntry]:
    entries: list[UploadEntry] = []
    for local_text, prefix in mapping:
        root = _resolve(local_text)
        if not root.is_dir():
            raise FileNotFoundError(root)
        for path in sorted(root.rglob("*")):
            if not path.is_file():
                continue
            relative = path.relative_to(root).as_posix()
            entries.append(
                UploadEntry(
                    local=path,
                    blob=f"{prefix.strip('/')}/{relative}",
                    size_mb=file_size_mb(path),
                    sha256=sha256_file(path),
                )
            )
    return entries


def _ensure_container(service, container: str) -> None:
    from azure.core.exceptions import ResourceExistsError

    client = service.get_container_client(container)
    try:
        client.create_container()
        LOGGER.info("Container dibuat: %s", container)
    except ResourceExistsError:
        LOGGER.info("Container sudah ada: %s", container)


def _upload(service, entries: list[UploadEntry], container: str, overwrite: bool) -> dict:
    import time

    from azure.core.exceptions import AzureError

    container_client = service.get_container_client(container)
    uploaded = 0
    skipped = 0
    failed: list[str] = []
    total_mb = 0.0

    for index, entry in enumerate(entries, start=1):
        blob = container_client.get_blob_client(entry.blob)
        if not overwrite and blob.exists():
            skipped += 1
            continue

        for attempt in range(1, 4):
            try:
                with entry.local.open("rb") as handle:
                    blob.upload_blob(
                        handle,
                        overwrite=True,
                        max_concurrency=2,
                        timeout=300,
                    )
                break
            except (AzureError, OSError) as error:
                if attempt == 3:
                    LOGGER.error("Gagal upload %s: %s", entry.blob, type(error).__name__)
                    failed.append(entry.blob)
                    break
                LOGGER.warning(
                    "Ulang %s (%d/3) setelah %s", entry.blob, attempt, type(error).__name__
                )
                time.sleep(2 * attempt)

        if entry.blob not in failed:
            uploaded += 1
            total_mb += entry.size_mb

        if index % 20 == 0 or index == len(entries):
            LOGGER.info("Progress %d/%d file (%.1f MB terkirim)", index, len(entries), total_mb)

    return {
        "uploaded": uploaded,
        "skipped": skipped,
        "failed": failed,
        "uploaded_mb": round(total_mb, 2),
    }


def _manifest(entries: list[UploadEntry], container: str, stats: dict) -> dict:
    return {
        "uploaded_at": utc_now_iso(),
        "container": container,
        "files": [
            {"blob": entry.blob, "size_mb": entry.size_mb, "sha256": entry.sha256}
            for entry in entries
        ],
        "totals": {
            "files": len(entries),
            "size_mb": round(sum(entry.size_mb for entry in entries), 2),
            **stats,
        },
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Upload dataset ke container Azure terpisah")
    parser.add_argument("--container", default="georisk-ml")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--confirm", action="store_true")
    parser.add_argument("--overwrite", action="store_true")
    parser.add_argument("--log-level", default="INFO")
    args = parser.parse_args(argv)

    configure_logging(args.log_level)
    logging.getLogger("azure").setLevel(logging.WARNING)
    settings = get_settings()

    try:
        entries = build_plan(DEFAULT_MAPPING)
    except FileNotFoundError as error:
        LOGGER.error("Folder tidak ditemukan: %s", error)
        return 1

    total_mb = round(sum(entry.size_mb for entry in entries), 2)
    LOGGER.info(
        "Rencana upload: %d file, %.1f MB ke container %s", len(entries), total_mb, args.container
    )

    if args.dry_run:
        for entry in entries[:10]:
            LOGGER.info("  %s -> %s", entry.local.name, entry.blob)
        LOGGER.info("  ... (%d file lainnya)", max(len(entries) - 10, 0))
        return 0

    if not args.confirm:
        LOGGER.error("Upload butuh --confirm")
        return 2

    assert_active_subscription(settings)
    service = blob_service(settings)
    _ensure_container(service, args.container)

    stats = _upload(service, entries, args.container, args.overwrite)

    manifest = _manifest(entries, args.container, stats)
    local_manifest = (
        settings.artifact_dir
        / "upload"
        / f"upload-manifest-{datetime.now(UTC).strftime('%Y%m%dT%H%M%SZ')}.json"
    )
    write_json(local_manifest, manifest)
    with local_manifest.open("rb") as handle:
        service.get_blob_client(args.container, "upload-manifest.json").upload_blob(
            handle, overwrite=True
        )

    LOGGER.info(
        "Selesai: %d baru, %d dilewati, %.1f MB",
        stats["uploaded"],
        stats["skipped"],
        stats["uploaded_mb"],
    )
    LOGGER.info("Manifest: %s", local_manifest)
    return 0


if __name__ == "__main__":
    sys.exit(main())
