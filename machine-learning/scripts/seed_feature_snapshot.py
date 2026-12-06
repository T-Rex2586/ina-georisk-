"""Seed snapshot fitur (provinsi + scar) ke Blob untuk feature job.

Jalankan sekali setelah perubahan skema atau saat scar MCD64A1 diperbarui:

    python -m scripts.seed_feature_snapshot --confirm --overwrite

Membutuhkan AZURE_SUBSCRIPTION_ID, AZURE_RESOURCE_GROUP, AZURE_STORAGE_ACCOUNT.
"""

from __future__ import annotations

import argparse
import logging
import sys
from pathlib import Path

from src.data.azure_blob import AzureTargetError, upload_files
from src.shared.config import REPO_ROOT, get_settings
from src.shared.logging import configure_logging

LOGGER = logging.getLogger("seed-features")

FILES = (
    ("data/reference/provinces.geojson", "provinces.geojson"),
    (
        "data/processed/silver_v2/mcd64a1_burn_scar/mcd64a1_burn_scar.parquet",
        "mcd64a1_burn_scar.parquet",
    ),
    (
        "data/processed/silver_v2/mcd64a1_tiles/mcd64a1_tiles.parquet",
        "mcd64a1_tiles.parquet",
    ),
    (
        "data/processed/silver_v2/mcd64a1_coverage/mcd64a1_coverage.parquet",
        "mcd64a1_coverage.parquet",
    ),
)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Seed snapshot fitur ke Blob")
    parser.add_argument("--container", default="georisk-ml")
    parser.add_argument("--prefix", default="feature_seed")
    parser.add_argument("--confirm", action="store_true")
    parser.add_argument("--overwrite", action="store_true")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--log-level", default="INFO")
    args = parser.parse_args(argv)

    configure_logging(args.log_level)
    plan: list[tuple[Path, str]] = []
    for relative, name in FILES:
        path = REPO_ROOT / relative
        if not path.is_file():
            LOGGER.error("File seed tidak ditemukan: %s", path)
            return 2
        plan.append((path, f"{args.prefix.rstrip('/')}/{name}"))

    for path, blob in plan:
        LOGGER.info("%s -> %s:%s", path.relative_to(REPO_ROOT), args.container, blob)

    try:
        result = upload_files(
            get_settings(),
            plan,
            args.container,
            confirm=args.confirm,
            overwrite=args.overwrite,
            dry_run=args.dry_run,
        )
    except (AzureTargetError, ValueError) as error:
        LOGGER.error("%s", error)
        return 1

    LOGGER.info(
        "Seed selesai: %d diunggah, %d dilewati",
        len(result.uploaded),
        len(result.skipped),
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
