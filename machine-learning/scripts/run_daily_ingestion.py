"""Wrapper harian: fetch Bronze untuk satu slot lalu upload ke Azure."""

from __future__ import annotations

import argparse
import json
import logging
import os
import re
import subprocess
import sys
from datetime import date
from pathlib import Path

from src.shared.config import REPO_ROOT
from src.shared.logging import configure_logging

LOGGER = logging.getLogger("daily-ingestion")
SLOT_RE = re.compile(r"^(?P<year>\d{4})/(?P<month>\d{2})/(?P<day>\d{2})/(?P<hour>\d{4})$")


def _slot_date(slot: str) -> date:
    match = SLOT_RE.match(slot)
    if not match:
        raise ValueError(f"Format slot harus YYYY/MM/DD/HHMM, dapat: {slot}")
    return date(
        int(match.group("year")),
        int(match.group("month")),
        int(match.group("day")),
    )


def _run(command: list[str]) -> None:
    LOGGER.info("Menjalankan: %s", " ".join(command[:4]))
    completed = subprocess.run(command, cwd=REPO_ROOT, check=False)
    if completed.returncode != 0:
        raise SystemExit(completed.returncode)


def _ensure_magma(slot: str) -> None:
    """Salin magma terakhir ke slot baru; ingest utama tidak mengambil magma."""
    data_dir = Path(os.environ.get("DATA_DIR", "data"))
    slot_root = data_dir / "backfill" / slot
    target = slot_root / "magma" / "latest.json"
    if target.exists():
        return
    target.parent.mkdir(parents=True, exist_ok=True)

    account = os.environ.get("AZURE_STORAGE_ACCOUNT", "georisk")
    container_name = os.environ.get("AZURE_BRONZE_CONTAINER", "bronze")
    from azure.identity import DefaultAzureCredential
    from azure.storage.blob import BlobServiceClient

    service = BlobServiceClient(
        account_url=f"https://{account}.blob.core.windows.net",
        credential=DefaultAzureCredential(),
    )
    container = service.get_container_client(container_name)
    candidates = sorted(
        blob.name
        for blob in container.list_blobs(name_starts_with="runs/")
        if blob.name.endswith("/magma/latest.json")
    )
    if candidates:
        target.write_bytes(
            container.get_blob_client(candidates[-1]).download_blob().readall()
        )
        LOGGER.info("Magma direuse dari %s", candidates[-1])
    else:
        target.write_text(json.dumps({"records": []}), encoding="utf-8")
        LOGGER.warning("Tidak ada magma lama; menulis placeholder kosong")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Fetch + upload Bronze satu slot")
    parser.add_argument("--slot", required=True, help="Slot Bronze, mis. 2026/12/04/0600")
    parser.add_argument("--start", help="Tanggal mulai YYYY-MM-DD; default dari slot")
    parser.add_argument("--end", help="Tanggal selesai YYYY-MM-DD; default dari slot")
    parser.add_argument("--sources", default="air_quality,weather,firms,mcd_burned_scar")
    parser.add_argument("--skip-upload", action="store_true")
    parser.add_argument("--log-level", default="INFO")
    args = parser.parse_args(argv)

    configure_logging(args.log_level)
    slot_date = _slot_date(args.slot)
    start = args.start or slot_date.isoformat()
    end = args.end or slot_date.isoformat()

    base = [
        sys.executable,
        "-m",
        "scripts.backfill_bronze",
        "--dry-run",
        "--start",
        start,
        "--end",
        end,
        "--slot",
        args.slot,
        "--sources",
        args.sources,
    ]
    _run(base)
    _ensure_magma(args.slot)

    if not args.skip_upload:
        _run(
            [
                sys.executable,
                "-m",
                "scripts.backfill_bronze",
                "--upload",
                "--slot",
                args.slot,
                "--confirm",
            ]
        )
    LOGGER.info("Ingestion slot %s selesai (start=%s end=%s)", args.slot, start, end)
    return 0


if __name__ == "__main__":
    sys.exit(main())
