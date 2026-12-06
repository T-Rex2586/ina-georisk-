"""Build paket zip Azure Function App untuk model D-D+2 lean."""

from __future__ import annotations

import argparse
import logging
import shutil
import sys
import zipfile
from pathlib import Path

from src.shared.config import REPO_ROOT
from src.shared.logging import configure_logging

LOGGER = logging.getLogger("build-functionapp")


def _resolve(path: str) -> Path:
    target = Path(path)
    return target if target.is_absolute() else REPO_ROOT / target


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Build zip Function App")
    parser.add_argument("--source", default="azure/functions")
    parser.add_argument("--output", default="build/functionapp_v2")
    parser.add_argument("--zip", dest="zip_path", default="build/functionapp_v2.zip")
    parser.add_argument("--log-level", default="INFO")
    args = parser.parse_args(argv)

    configure_logging(args.log_level)
    source = _resolve(args.source)
    output = _resolve(args.output)
    zip_path = _resolve(args.zip_path)

    if output.exists():
        shutil.rmtree(output)
    output.mkdir(parents=True, exist_ok=True)

    for name in ("function_app.py", "host.json", "requirements.txt"):
        shutil.copy2(source / name, output / name)

    package_root = output / "src"
    (package_root / "deployment").mkdir(parents=True, exist_ok=True)
    (package_root / "training").mkdir(parents=True, exist_ok=True)
    (package_root / "__init__.py").write_text("", encoding="utf-8")
    (package_root / "deployment" / "__init__.py").write_text("", encoding="utf-8")
    (package_root / "training" / "__init__.py").write_text("", encoding="utf-8")
    shutil.copy2(
        REPO_ROOT / "src" / "deployment" / "score_province.py",
        package_root / "deployment" / "score_province.py",
    )
    shutil.copy2(
        REPO_ROOT / "src" / "training" / "preprocess.py",
        package_root / "training" / "preprocess.py",
    )

    if zip_path.exists():
        zip_path.unlink()
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        for path in sorted(output.rglob("*")):
            if path.is_file():
                archive.write(path, arcname=str(path.relative_to(output)))
    LOGGER.info(
        "Function App zip: %s (%.1f MB, %d file)",
        zip_path,
        zip_path.stat().st_size / 1024 / 1024,
        len([p for p in output.rglob("*") if p.is_file()]),
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
