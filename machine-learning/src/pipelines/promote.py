"""Promosi model lean: bandingkan kandidat vs champion, upload, update pointer."""

from __future__ import annotations

import argparse
import json
import logging
import tempfile
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from azure.identity import DefaultAzureCredential
from azure.storage.blob import BlobServiceClient

LOGGER = logging.getLogger("promote")

MODEL_FILES = (
    "model.pkl",
    "preprocessor.pkl",
    "calibration.pkl",
    "feature_list.json",
    "thresholds.json",
    "metadata.json",
    "metrics.json",
    "importance.csv",
    "label_definition.json",
)
PREFIX = "models/province-d0d2"


def blob_container(account: str, container: str):
    service = BlobServiceClient(
        account_url=f"https://{account}.blob.core.windows.net",
        credential=DefaultAzureCredential(),
    )
    return service.get_container_client(container)


def read_json(container, name: str) -> dict[str, Any] | None:
    blob = container.get_blob_client(name)
    if not blob.exists():
        return None
    return json.loads(blob.download_blob().readall())


def download_prefix(container, prefix: str) -> Path:
    target_root = Path(tempfile.mkdtemp(prefix="georisk-candidate-"))
    for blob in container.list_blobs(name_starts_with=f"{prefix}/"):
        relative = blob.name[len(prefix) + 1 :]
        if not relative or relative.endswith("/"):
            continue
        target = target_root / relative
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(container.get_blob_client(blob.name).download_blob().readall())
    return target_root


def find_run_dir(model_dir: Path) -> Path:
    candidates = sorted(
        (
            path.parent
            for path in model_dir.rglob("metrics.json")
            if (path.parent / "model.pkl").is_file()
        ),
        key=lambda path: path.stat().st_mtime,
    )
    if not candidates:
        raise FileNotFoundError(f"metrics.json/model.pkl tidak ditemukan di {model_dir}")
    return candidates[-1]


def promote_run_dir(
    run_dir: Path,
    container,
    *,
    prefix: str = PREFIX,
) -> dict[str, Any]:
    """Promosikan satu run jika tidak inferior terhadap champion."""
    candidate_metrics = json.loads((run_dir / "metrics.json").read_text(encoding="utf-8"))
    run_id = str(candidate_metrics.get("run_id") or run_dir.name)
    champion = read_json(container, f"{prefix}/champion.json")
    candidate_data = candidate_metrics.get("data") or {}
    champion_data = ((champion or {}).get("metrics") or {}).get("data") or {}
    candidate_data_sha = candidate_data.get("sha256")
    champion_data_sha = champion_data.get("sha256")
    data_unchanged = bool(
        candidate_data_sha
        and champion_data_sha
        and candidate_data_sha == champion_data_sha
    )

    candidate_pr = float(candidate_metrics["test"]["pr_auc"])
    candidate_brier = float(candidate_metrics["test"]["brier"])
    if champion is None:
        promote = True
        reason = "belum ada champion"
        champion_pr = None
        champion_brier = None
    else:
        champion_pr = float(champion.get("metrics", {}).get("test", {}).get("pr_auc", 0.0))
        champion_brier = float(champion.get("metrics", {}).get("test", {}).get("brier", 1.0))
        promote = (
            candidate_pr >= champion_pr - 0.005
            and candidate_brier <= champion_brier + 0.005
            and candidate_pr >= 0.5
            and not data_unchanged
        )
        if data_unchanged:
            reason = "data belum berubah (sha256 sama); retrain tidak dipromosikan"
        else:
            reason = (
                f"PR-AUC {candidate_pr:.4f} vs {champion_pr:.4f}; "
                f"Brier {candidate_brier:.4f} vs {champion_brier:.4f}"
            )

    now = datetime.now(UTC).isoformat()
    if not promote:
        payload = {
            "run_id": run_id,
            "decision": "rejected",
            "reason": reason,
            "metrics": candidate_metrics,
            "at": now,
        }
        container.get_blob_client(f"{prefix}/candidate.json").upload_blob(
            json.dumps(payload, indent=2), overwrite=True
        )
        LOGGER.info("Kandidat ditolak: %s", reason)
        return {"decision": "rejected", "run_id": run_id, "reason": reason}

    for filename in MODEL_FILES:
        path = run_dir / filename
        if not path.is_file():
            continue
        container.get_blob_client(f"{prefix}/{run_id}/{filename}").upload_blob(
            path.read_bytes(), overwrite=True
        )
    champion_payload = {
        "run_id": run_id,
        "decision": "promoted",
        "reason": reason,
        "metrics": candidate_metrics,
        "promoted_at": now,
    }
    current_payload = {
        "run_id": run_id,
        "path": f"{prefix}/{run_id}",
        "model_version": candidate_metrics.get("run_id"),
        "updated_at": now,
    }
    state_payload = {
        "run_id": run_id,
        "data_version": candidate_data.get("version"),
        "latest_date": candidate_data.get("latest_date"),
        "latest_label_complete_date": candidate_data.get("latest_label_complete_date"),
        "row_count": candidate_data.get("rows"),
        "data_sha256": candidate_data.get("sha256"),
        "config_sha256": candidate_data.get("config_sha256"),
        "feature_count": candidate_data.get("feature_count"),
        "metrics": {"test": candidate_metrics.get("test", {})},
        "promoted_at": now,
    }
    container.get_blob_client(f"{prefix}/champion.json").upload_blob(
        json.dumps(champion_payload, indent=2), overwrite=True
    )
    container.get_blob_client(f"{prefix}/current.json").upload_blob(
        json.dumps(current_payload, indent=2), overwrite=True
    )
    container.get_blob_client(f"{prefix}/state.json").upload_blob(
        json.dumps(state_payload, indent=2), overwrite=True
    )
    LOGGER.info("Model dipromosikan: %s (%s)", run_id, reason)
    return {"decision": "promoted", "run_id": run_id, "reason": reason}


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--model-dir")
    parser.add_argument("--candidate-prefix")
    parser.add_argument("--candidate-pointer")
    parser.add_argument("--account", default="georisk")
    parser.add_argument("--container", default="georisk-ml")
    parser.add_argument("--prefix", default=PREFIX)
    args = parser.parse_args()

    logging.basicConfig(level=logging.INFO, format="%(asctime)s | %(levelname)s | %(message)s")
    logging.getLogger("azure").setLevel(logging.WARNING)
    if not args.model_dir and not args.candidate_prefix and not args.candidate_pointer:
        parser.error("butuh --model-dir, --candidate-prefix, atau --candidate-pointer")

    container = blob_container(args.account, args.container)
    candidate_prefix = args.candidate_prefix
    if args.candidate_pointer:
        pointer = read_json(container, args.candidate_pointer)
        if not pointer or not pointer.get("path"):
            raise FileNotFoundError(
                f"Pointer kandidat tidak ditemukan/invalid: {args.candidate_pointer}"
            )
        candidate_prefix = str(pointer["path"])

    model_dir = (
        download_prefix(container, candidate_prefix)
        if candidate_prefix
        else Path(args.model_dir)
    )
    run_dir = find_run_dir(model_dir)
    promote_run_dir(run_dir, container, prefix=args.prefix)


if __name__ == "__main__":
    main()
