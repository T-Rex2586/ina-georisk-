"""Gabungkan beberapa slot backfill tahunan menjadi satu slot lokal.

Dipakai sebelum upload agar bronze hanya menerima satu prefix
(`runs/2023/01/01/0000/`) untuk seluruh rentang 2023-2026.
"""

from __future__ import annotations

import argparse
import logging
import sys
from dataclasses import replace
from datetime import UTC, date, datetime
from pathlib import Path

import pandas as pd

from src.data.backfill import writer
from src.data.backfill.contracts import get_contract
from src.shared.config import REPO_ROOT, get_settings
from src.shared.configs import BackfillConfig, load_backfill_config
from src.shared.logging import configure_logging

LOGGER = logging.getLogger("merge")

SOURCES = ("air_quality", "weather", "firms", "mcd_burned_scar")

DUPLICATE_KEYS: dict[str, list[str]] = {
    "air_quality": ["location", "timestamp_utc"],
    "weather": ["location", "timestamp_utc"],
    "firms": ["sensor", "latitude", "longitude", "acq_date", "acq_time"],
    "mcd_burned_scar": ["item_id"],
}

SORT_KEYS: dict[str, list[str]] = {
    "air_quality": ["location", "timestamp_utc"],
    "weather": ["location", "timestamp_utc"],
    "firms": ["acq_date", "acq_time", "latitude"],
    "mcd_burned_scar": ["start_datetime", "tile_id"],
}


def slot_dir(data_dir: Path, slot: str) -> Path:
    return data_dir / slot


def source_path(root: Path, source: str) -> Path:
    contract = get_contract(source)
    return root / source / contract.filename


def load_source(roots: list[Path], source: str) -> pd.DataFrame:
    frames: list[pd.DataFrame] = []
    for root in roots:
        path = source_path(root, source)
        if not path.is_file():
            raise FileNotFoundError(path)
        frames.append(pd.read_csv(path))
    return merge_frames(frames, source)


def merge_frames(frames: list[pd.DataFrame], source: str) -> pd.DataFrame:
    """Concat, dedup berdasarkan kunci sumber, lalu urutkan secara deterministik."""
    non_empty = [frame for frame in frames if frame is not None and not frame.empty]
    if not non_empty:
        raise ValueError(f"Tidak ada data untuk sumber {source}")

    combined = pd.concat(non_empty, ignore_index=True)
    before = len(combined)
    combined = combined.drop_duplicates(subset=DUPLICATE_KEYS[source], keep="last")
    removed = before - len(combined)

    sort_keys = [key for key in SORT_KEYS[source] if key in combined.columns]
    if sort_keys:
        combined = combined.sort_values(sort_keys, na_position="last")

    LOGGER.info("%s: %d baris (duplikat dibuang: %d)", source, len(combined), removed)
    return combined.reset_index(drop=True)


def merged_config(base: BackfillConfig, slot: str, start: date, end: date) -> BackfillConfig:
    return replace(base, slot=slot, start=start, end=end)


def run(
    batches: list[str],
    slot: str,
    out_dir: Path,
    *,
    history_copy: bool = False,
) -> writer.SlotBuild:
    settings = get_settings()
    base = load_backfill_config()

    roots = [slot_dir(settings.data_dir / "backfill", base.batch(name).slot) for name in batches]
    for root in roots:
        if not root.is_dir():
            raise FileNotFoundError(f"Slot sumber tidak ditemukan: {root}")

    start = min(base.batch(name).start for name in batches)
    end = max(base.batch(name).end for name in batches)
    config = merged_config(base, slot, start, end)

    datasets = {source: load_source(roots, source) for source in SOURCES}
    build = writer.build_slot(
        datasets,
        config,
        out_dir,
        generated_at=datetime.now(UTC),
        history_copy=history_copy,
        mode="backfill-merged",
    )

    LOGGER.info("Slot gabungan: %s", build.root)
    LOGGER.info("Rentang: %s .. %s | total %d baris", start, end, build.total_rows)
    return build


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Gabungkan slot backfill tahunan")
    parser.add_argument("--batches", default="2023,2024,2025,2026")
    parser.add_argument("--slot", default="2023/01/01/0000")
    parser.add_argument("--out", default="data/backfill/_merged")
    parser.add_argument("--history-copy", action="store_true")
    parser.add_argument("--log-level", default="INFO")
    args = parser.parse_args(argv)

    configure_logging(args.log_level)
    out_dir = Path(args.out)
    if not out_dir.is_absolute():
        out_dir = REPO_ROOT / out_dir

    batches = [item.strip() for item in args.batches.split(",") if item.strip()]
    try:
        run(batches, args.slot, out_dir, history_copy=args.history_copy)
    except (FileNotFoundError, ValueError) as error:
        LOGGER.error("%s", error)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
