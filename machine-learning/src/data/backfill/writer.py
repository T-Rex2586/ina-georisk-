"""Penulisan slot backfill ke layout bronze + manifest."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

import pandas as pd

from src.data.backfill.contracts import get_contract, serialize_frame, validate_frame
from src.shared.configs import BackfillConfig
from src.shared.io import ensure_dir, file_size_mb, read_json, sha256_file, utc_now_iso, write_json

HISTORY_STAMP = "%Y%m%dT%H%M%SZ"


@dataclass(frozen=True)
class SlotBuild:
    root: Path
    manifest: dict
    files: tuple[Path, ...]

    @property
    def total_rows(self) -> int:
        return int(self.manifest["totals"]["records"])


def parse_generated_at(value: str) -> datetime:
    stamp = datetime.fromisoformat(value)
    return stamp if stamp.tzinfo else stamp.replace(tzinfo=UTC)


def build_slot(
    datasets: Mapping[str, pd.DataFrame],
    config: BackfillConfig,
    out_dir: Path,
    *,
    generated_at: datetime | None = None,
    resume: bool = False,
    merge: bool = False,
    history_copy: bool = True,
    mode: str = "backfill",
    failures: Mapping[str, str] | None = None,
) -> SlotBuild:
    """Tulis semua dataset ke `out_dir/<slot>/<sumber>/latest_*` + manifest.

    `resume=True` memakai `generated_at` dari manifest lama agar `ingested_at_utc`
    dan checksum stabil saat pengulangan. `merge=True` mempertahankan entri manifest
    untuk sumber yang tidak dibangun ulang.
    """
    slot_root = ensure_dir(Path(out_dir) / config.slot)
    manifest_path = slot_root / "manifest.json"
    failures = dict(failures or {})

    previous: dict | None = None
    if (resume or merge) and manifest_path.is_file():
        previous = read_json(manifest_path)
        generated_at = parse_generated_at(previous["generated_at"])

    stamp = (generated_at or datetime.now(UTC)).astimezone(UTC)
    stamp_iso = stamp.isoformat()
    history_suffix = stamp.strftime(HISTORY_STAMP)

    sources_manifest: dict[str, dict[str, object]] = {}
    if merge and previous is not None:
        sources_manifest.update(previous.get("sources") or {})

    total_records = 0

    for name, frame in datasets.items():
        contract = get_contract(name)
        validated = validate_frame(frame, name)
        serialized = serialize_frame(validated, name)

        source_dir = ensure_dir(slot_root / name)
        latest_path = source_dir / contract.filename
        serialized.to_csv(latest_path, index=False, encoding="utf-8", lineterminator="\n")

        history_name: str | None = None
        if history_copy:
            history_dir = ensure_dir(source_dir / "history")
            history_path = history_dir / f"{contract.history_prefix}_{history_suffix}.csv"
            history_path.write_bytes(latest_path.read_bytes())
            history_name = f"{name}/history/{history_path.name}"

        digest = sha256_file(latest_path)
        records = int(len(serialized))
        sources_manifest[name] = {
            "status": "success",
            "records": records,
            "output": f"{name}/{contract.filename}",
            "history": history_name,
            "sha256": digest,
            "size_mb": file_size_mb(latest_path),
        }

    for name, message in failures.items():
        sources_manifest[name] = {"status": "failed", "records": 0, "error": message}

    total_records = sum(
        int(meta.get("records") or 0)
        for meta in sources_manifest.values()
        if meta.get("status") == "success"
    )
    succeeded = sum(1 for meta in sources_manifest.values() if meta.get("status") == "success")
    failed = sum(1 for meta in sources_manifest.values() if meta.get("status") != "success")

    manifest = {
        "run_slot": config.slot,
        "generated_at": stamp_iso,
        "mode": mode,
        "backfill_range": {"start": config.start.isoformat(), "end": config.end.isoformat()},
        "summary": {
            "total_sources": len(sources_manifest),
            "succeeded": succeeded,
            "failed": failed,
        },
        "totals": {"records": total_records},
        "sources": sources_manifest,
        "written_at": utc_now_iso(),
    }
    write_json(manifest_path, manifest)
    files = tuple(sorted(path for path in slot_root.rglob("*") if path.is_file()))

    return SlotBuild(root=slot_root, manifest=manifest, files=files)


def load_slot(root: Path) -> SlotBuild:
    """Muat slot yang sudah dibangun (dipakai mode upload)."""
    root = Path(root)
    manifest_path = root / "manifest.json"
    if not manifest_path.is_file():
        raise FileNotFoundError(f"Slot belum dibangun: {manifest_path}")
    files = tuple(sorted(path for path in root.rglob("*") if path.is_file()))
    return SlotBuild(root=root, manifest=read_json(manifest_path), files=files)


def upload_plan(slot_build: SlotBuild, container_prefix: str = "runs") -> list[tuple[Path, str]]:
    """Pasangan (file lokal, path blob) untuk diunggah."""
    slot = str(slot_build.manifest["run_slot"]).strip("/")
    plan: list[tuple[Path, str]] = []
    for path in slot_build.files:
        relative = path.relative_to(slot_build.root).as_posix()
        plan.append((path, f"{container_prefix}/{slot}/{relative}"))
    return plan
