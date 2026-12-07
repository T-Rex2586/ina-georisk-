"""Bootstrap ``state.json`` dari model champion yang sedang aktif.

Dipakai sekali saat mengaktifkan gate kesegaran, supaya pipeline tidak
melakukan retraining pertama hanya karena state belum ada. Nilai tanggal
label dihitung dari parquet fitur; hash data dari file yang sama.
"""

from __future__ import annotations

import argparse
import json
import logging
import sys
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from azure.identity import DefaultAzureCredential
from azure.storage.blob import BlobServiceClient

from src.shared.config import REPO_ROOT
from src.shared.io import sha256_config, sha256_file
from src.shared.logging import configure_logging

LOGGER = logging.getLogger("bootstrap-state")


def _resolve(path: str) -> Path:
    target = Path(path)
    return target if target.is_absolute() else (REPO_ROOT / target)


def _read_json(container, name: str) -> dict[str, Any] | None:
    blob = container.get_blob_client(name)
    if not blob.exists():
        return None
    return json.loads(blob.download_blob().readall())


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Bootstrap state.json model")
    parser.add_argument(
        "--dataset",
        default="data/processed/gold_v2/ml_province_day/ml_province_day.parquet",
    )
    parser.add_argument("--config", default="experiments/lgbm-province-d0d2.yaml")
    parser.add_argument("--data-version", default=None)
    parser.add_argument("--account", default="georisk")
    parser.add_argument("--container", default="georisk-ml")
    parser.add_argument("--prefix", default="models/province-d0d2")
    parser.add_argument("--confirm", action="store_true")
    parser.add_argument("--overwrite", action="store_true")
    parser.add_argument(
        "--config-only",
        action="store_true",
        help="Hanya perbarui config_sha256 pada state.json yang sudah ada.",
    )
    parser.add_argument("--log-level", default="INFO")
    args = parser.parse_args(argv)

    configure_logging(args.log_level)
    if not args.confirm:
        LOGGER.error("Operasi tulis butuh --confirm")
        return 2

    import pandas as pd
    import yaml

    dataset = _resolve(args.dataset)
    config_path = _resolve(args.config)
    if not config_path.is_file():
        LOGGER.error("Config tidak ditemukan: %s", config_path)
        return 2

    config_hash = sha256_config(config_path)

    service = BlobServiceClient(
        account_url=f"https://{args.account}.blob.core.windows.net",
        credential=DefaultAzureCredential(),
    )
    container = service.get_container_client(args.container)
    existing = _read_json(container, f"{args.prefix}/state.json")

    if args.config_only:
        if existing is None:
            LOGGER.error("state.json belum ada; jalankan bootstrap penuh dulu")
            return 1
        previous = existing.get("config_sha256")
        existing["config_sha256"] = config_hash
        existing["config_updated_at"] = datetime.now(UTC).isoformat()
        container.get_blob_client(f"{args.prefix}/state.json").upload_blob(
            json.dumps(existing, indent=2), overwrite=True
        )
        LOGGER.info("config_sha256 state.json: %s -> %s", previous, config_hash)
        return 0

    if not dataset.is_file():
        LOGGER.error("Dataset tidak ditemukan: %s", dataset)
        return 2

    frame = pd.read_parquet(dataset, columns=["date", "label_d0_d2"])
    dates = pd.to_datetime(frame["date"])
    latest = dates.max().date()
    labeled = dates[frame["label_d0_d2"].notna()]
    latest_label = labeled.max().date() if not labeled.empty else None
    config = yaml.safe_load(config_path.read_text(encoding="utf-8")) or {}

    if existing is not None and not args.overwrite:
        LOGGER.error(
            "state.json sudah ada (run_id=%s); pakai --overwrite bila memang mau mengganti",
            existing.get("run_id"),
        )
        return 1

    current = _read_json(container, f"{args.prefix}/current.json") or {}
    champion = _read_json(container, f"{args.prefix}/champion.json") or {}
    run_id = current.get("run_id") or champion.get("run_id")
    if not run_id:
        LOGGER.error("Tidak bisa menemukan run_id champion")
        return 1

    state = {
        "run_id": str(run_id),
        "data_version": args.data_version,
        "latest_date": latest.isoformat(),
        "latest_label_complete_date": (
            latest_label.isoformat() if latest_label else None
        ),
        "row_count": int(len(frame)),
        "data_sha256": sha256_file(dataset),
        "config_sha256": config_hash,
        "feature_count": int(config.get("feature_count") or 0),
        "metrics": {
            "test": (champion.get("metrics") or {}).get("test", {}),
        },
        "promoted_at": current.get("updated_at")
        or champion.get("promoted_at")
        or datetime.now(UTC).isoformat(),
        "bootstrapped_at": datetime.now(UTC).isoformat(),
        "source": "bootstrap-from-active-model",
    }
    container.get_blob_client(f"{args.prefix}/state.json").upload_blob(
        json.dumps(state, indent=2), overwrite=True
    )
    LOGGER.info(
        "state.json ditulis: run=%s, data terakhir=%s, label terakhir=%s, baris=%d",
        state["run_id"],
        state["latest_date"],
        state["latest_label_complete_date"],
        state["row_count"],
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
