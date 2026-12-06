"""CLI: bangun silver lokal dari slot bronze gabungan."""

from __future__ import annotations

import argparse
import logging
import sys
from pathlib import Path

from src.features.silver import SOURCES, build_silver
from src.shared.config import REPO_ROOT, get_settings
from src.shared.logging import configure_logging

LOGGER = logging.getLogger("silver-cli")


def _resolve(path: str) -> Path:
    target = Path(path)
    return target if target.is_absolute() else REPO_ROOT / target


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Bangun silver lokal dari bronze")
    parser.add_argument("--bronze", default="data/backfill/_merged/2023/01/01/0000")
    parser.add_argument("--output", default="data/processed/silver")
    parser.add_argument("--sources", default=",".join(SOURCES))
    parser.add_argument("--log-level", default="INFO")
    args = parser.parse_args(argv)

    configure_logging(args.log_level)
    get_settings().ensure_local_dirs()

    bronze_root = _resolve(args.bronze)
    output = _resolve(args.output)
    sources = tuple(item.strip() for item in args.sources.split(",") if item.strip())

    try:
        manifest = build_silver(bronze_root, output, sources=sources)
    except (FileNotFoundError, ValueError) as error:
        LOGGER.error("%s", error)
        return 1

    LOGGER.info("Silver selesai: %d baris total", manifest["total_rows"])
    return 0


if __name__ == "__main__":
    sys.exit(main())
