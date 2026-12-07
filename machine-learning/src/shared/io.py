"""Utilitas I/O: path, checksum, dan penulisan JSON atomik."""

from __future__ import annotations

import hashlib
import json
import os
import tempfile
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

CHUNK_SIZE = 1024 * 1024


def ensure_dir(path: Path | str) -> Path:
    """Buat direktori (idempoten) dan kembalikan Path-nya."""
    resolved = Path(path)
    resolved.mkdir(parents=True, exist_ok=True)
    return resolved


def utc_now_iso() -> str:
    """Timestamp UTC ISO 8601 dengan offset, konsisten untuk manifest."""
    return datetime.now(UTC).isoformat()


def sha256_file(path: Path | str) -> str:
    """Hash isi file, dipakai untuk checksum manifest & idempotensi."""
    digest = hashlib.sha256()
    with Path(path).open("rb") as handle:
        for block in iter(lambda: handle.read(CHUNK_SIZE), b""):
            digest.update(block)
    return digest.hexdigest()


def sha256_bytes(payload: bytes) -> str:
    return hashlib.sha256(payload).hexdigest()


def sha256_config(path: Path | str) -> str:
    """Hash konfigurasi dengan line ending dinormalkan ke LF.

    Checkout Windows (CRLF) dan runner Linux (LF) harus menghasilkan hash yang
    sama; kalau tidak, gate ``feature_config_stable`` gagal tanpa ada perubahan
    konfigurasi yang nyata.
    """
    payload = Path(path).read_bytes().replace(b"\r\n", b"\n")
    return sha256_bytes(payload)


def read_json(path: Path | str) -> Any:
    with Path(path).open(encoding="utf-8") as handle:
        return json.load(handle)


def write_json(path: Path | str, payload: Any, *, indent: int = 2) -> Path:
    """Tulis JSON secara atomik: file sementara lalu `os.replace`."""
    target = Path(path)
    ensure_dir(target.parent)
    descriptor, temp_name = tempfile.mkstemp(
        dir=target.parent, prefix=f".{target.name}.", suffix=".tmp"
    )
    try:
        with os.fdopen(descriptor, "w", encoding="utf-8", newline="\n") as handle:
            json.dump(payload, handle, ensure_ascii=False, indent=indent)
            handle.write("\n")
        os.replace(temp_name, target)
    except BaseException:
        Path(temp_name).unlink(missing_ok=True)
        raise
    return target


def file_size_mb(path: Path | str) -> float:
    return round(Path(path).stat().st_size / (1024 * 1024), 3)
