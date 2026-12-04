"""Arsipkan snapshot data, model, dan laporan ke folder archive/<snapshot>/.

Contoh:
    python -m scripts.archive_snapshot --snapshot 2026-12-04
"""

from __future__ import annotations

import argparse
import hashlib
import json
import logging
import platform
import shutil
import subprocess
import sys
import zipfile
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from src.shared.config import REPO_ROOT
from src.shared.logging import configure_logging

LOGGER = logging.getLogger("archive")

LAYERS: tuple[dict[str, str], ...] = (
    {
        "name": "bronze",
        "path": "data/backfill/_merged",
        "manifest": "data/backfill/_merged/2023/01/01/0000/manifest.json",
        "note": "Raw CSV 4 sumber, 2023-2026",
    },
    {
        "name": "silver",
        "path": "data/processed/silver",
        "manifest": "data/processed/silver/manifest.json",
        "note": "Parquet per jam, 4 sumber",
    },
    {
        "name": "gold_v1",
        "path": "data/processed/gold/ml_georisk_features",
        "manifest": "data/processed/gold/manifest.json",
        "note": "Gold lama, label hotspot FIRMS",
    },
    {
        "name": "burned_area",
        "path": "data/processed/gold/ml_burned_area_daily",
        "manifest": "data/processed/gold/ml_burned_area_daily/manifest.json",
        "note": "Luas terbakar MCD64A1 per lokasi-hari",
    },
    {
        "name": "labels",
        "path": "data/processed/gold/ml_georisk_labels",
        "manifest": "data/processed/gold/ml_georisk_labels/manifest.json",
        "note": "Label H+1/H+3/H+7 dari burned area",
    },
    {
        "name": "gold_v2",
        "path": "data/processed/gold/ml_georisk_features_v2",
        "manifest": "data/processed/gold/ml_georisk_features_v2/manifest.json",
        "note": "Gold v2: fitur lama + riwayat burned area + label MCD64A1",
    },
    {
        "name": "model_hotspot",
        "path": "models/lgbm/20261201T050749Z",
        "manifest": "models/lgbm/20261201T050749Z/metrics.json",
        "note": "Baseline lama, label hotspot",
    },
    {
        "name": "model_mcd64a1",
        "path": "models/lgbm/20261203T174555Z",
        "manifest": "models/lgbm/20261203T174555Z/metrics.json",
        "note": "Model label MCD64A1",
    },
    {
        "name": "eval_two_tier",
        "path": "artifacts/evaluation/20261203T174555Z",
        "manifest": "artifacts/evaluation/20261203T174555Z/two_tier.json",
        "note": "Evaluasi dua tingkat + prediksi test",
    },
)

REPORT_FILES: tuple[str, ...] = (
    "docs/eksperimen-label-mcd64a1.md",
    "artifacts/validation/burned_area_report.json",
    "artifacts/training/20261203T174555Z/importance.csv",
    "artifacts/evaluation/20261203T174555Z/two_tier.json",
)

CONFIG_FILES: tuple[str, ...] = (
    "README.md",
    "requirements.txt",
    "pyproject.toml",
    "configs/base.yaml",
    "configs/backfill.yaml",
    "configs/gold.yaml",
    "configs/train.yaml",
    "configs/train_v2.yaml",
)

CODE_DIRS: tuple[str, ...] = ("src", "scripts", "tests", "configs", "docs")
CODE_FILES: tuple[str, ...] = ("README.md", "requirements.txt", "pyproject.toml")

SKIP_PARTS = {
    "__pycache__",
    ".ruff_cache",
    ".pytest_cache",
    ".mypy_cache",
    ".venv",
    "build",
    "mlruns",
    ".git",
}

KNOWN_GAPS = [
    "MCD64A1 tidak tersedia untuk 2023-09 dan 2025-05/08/09/10.",
    "2024-07 dan 2025-07 parsial (tile Sumatra/Kalimantan tidak lengkap).",
    "Label masih 50 km dari titik ibu kota provinsi, bukan polygon/grid.",
    "MCD64A1 underestimasi burned area (literatur 38-48% deteksi).",
    "Sensor FIRMS berubah MODIS_SP -> MODIS_NRT pada Sep 2026.",
]


def _sha256(path: Path, chunk_size: int = 1 << 20) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        while True:
            chunk = handle.read(chunk_size)
            if not chunk:
                break
            digest.update(chunk)
    return digest.hexdigest()


def _zip_dir(source: Path, destination: Path, arc_root: str) -> dict[str, Any]:
    files = 0
    source_bytes = 0
    destination.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(
        destination, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=1
    ) as archive:
        for path in sorted(source.rglob("*")):
            if not path.is_file() or any(part in SKIP_PARTS for part in path.parts):
                continue
            relative = path.relative_to(source)
            archive.write(path, arcname=str(Path(arc_root) / relative))
            files += 1
            source_bytes += path.stat().st_size
    return {
        "files": files,
        "source_bytes": source_bytes,
        "zip_bytes": destination.stat().st_size,
        "sha256": _sha256(destination),
    }


def _zip_paths(paths: list[Path], destination: Path, arc_root: str = "code") -> dict[str, Any]:
    files = 0
    source_bytes = 0
    destination.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(
        destination, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=1
    ) as archive:
        for source in paths:
            if not source.exists():
                continue
            if source.is_file():
                archive.write(source, arcname=str(Path(arc_root) / source.relative_to(REPO_ROOT)))
                files += 1
                source_bytes += source.stat().st_size
                continue
            for path in sorted(source.rglob("*")):
                if not path.is_file() or any(part in SKIP_PARTS for part in path.parts):
                    continue
                relative = path.relative_to(REPO_ROOT)
                archive.write(path, arcname=str(Path(arc_root) / relative))
                files += 1
                source_bytes += path.stat().st_size
    return {
        "files": files,
        "source_bytes": source_bytes,
        "zip_bytes": destination.stat().st_size,
        "sha256": _sha256(destination),
    }


def _git(*args: str) -> str | None:
    try:
        return subprocess.check_output(
            ["git", *args], cwd=REPO_ROOT, text=True, stderr=subprocess.DEVNULL
        ).strip()
    except (OSError, subprocess.CalledProcessError):
        return None


def _versions() -> dict[str, str]:
    import lightgbm
    import numpy
    import pandas
    import rasterio
    import sklearn

    return {
        "python": platform.python_version(),
        "pandas": pandas.__version__,
        "numpy": numpy.__version__,
        "scikit-learn": sklearn.__version__,
        "lightgbm": lightgbm.__version__,
        "rasterio": rasterio.__version__,
    }


def _read_json(path: Path) -> Any:
    if not path.is_file():
        return None
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None


def _write_readme(target: Path, manifest: dict[str, Any]) -> None:
    lines = [
        f"# Arsip Georisk ML - {manifest['snapshot']}",
        "",
        f"Dibuat: {manifest['created_at']}",
        f"Git SHA: `{manifest['git_sha']}`",
        f"Branch: `{manifest['git_branch']}`",
        f"Python: {manifest['versions']['python']}",
        "",
        "## Isi",
        "",
        "| Layer | Zip | File | Ukuran zip |",
        "|---|---|---:|---:|",
    ]
    for layer in manifest["layers"]:
        size_mb = layer["zip_bytes"] / (1024 * 1024)
        lines.append(
            f"| {layer['name']} | `zips/{layer['zip']}` | {layer['files']} | {size_mb:.1f} MB |"
        )
    if manifest.get("code"):
        size_mb = manifest["code"]["zip_bytes"] / (1024 * 1024)
        lines.append(
            f"| code | `zips/code.zip` | {manifest['code']['files']} | {size_mb:.1f} MB |"
        )
    lines.extend(
        [
            "",
            "## Verifikasi",
            "",
            "```powershell",
            "Get-FileHash -Algorithm SHA256 zips\\*.zip",
            "Get-Content SHA256SUMS",
            "```",
            "",
            "## Restore",
            "",
            "```powershell",
            "Expand-Archive zips\\bronze.zip -DestinationPath restore\\",
            "Expand-Archive zips\\silver.zip -DestinationPath restore\\",
            "Expand-Archive zips\\gold_v2.zip -DestinationPath restore\\",
            "Expand-Archive zips\\code.zip -DestinationPath restore\\",
            "```",
            "",
            "## Gap yang diketahui",
            "",
        ]
    )
    for gap in manifest["known_gaps"]:
        lines.append(f"- {gap}")
    lines.extend(
        [
            "",
            "## Catatan",
            "",
            "Data besar sengaja tidak di-commit ke Git. Folder `archive/` di-ignore.",
            "Checksum ada di `SHA256SUMS`; manifest lengkap ada di `MANIFEST.json`.",
            "",
        ]
    )
    target.write_text("\n".join(lines), encoding="utf-8")


def archive_snapshot(
    *,
    snapshot: str,
    archive_root: Path,
    force: bool = False,
    skip_zip: bool = False,
) -> dict[str, Any]:
    target = archive_root / snapshot
    if target.exists():
        if not force:
            raise FileExistsError(f"Arsip sudah ada: {target}. Pakai --force untuk menimpa.")
        shutil.rmtree(target)
    zips_dir = target / "zips"
    reports_dir = target / "reports"
    configs_dir = target / "configs"
    zips_dir.mkdir(parents=True, exist_ok=True)
    reports_dir.mkdir(parents=True, exist_ok=True)
    configs_dir.mkdir(parents=True, exist_ok=True)

    layers: list[dict[str, Any]] = []
    for layer in LAYERS:
        source = REPO_ROOT / layer["path"]
        if not source.exists():
            LOGGER.warning("Layer dilewati (tidak ada): %s", source)
            continue
        zip_name = f"{layer['name']}.zip"
        if skip_zip:
            info = {"files": 0, "source_bytes": 0, "zip_bytes": 0, "sha256": None}
        else:
            LOGGER.info("Zip %s ...", layer["name"])
            info = _zip_dir(source, zips_dir / zip_name, arc_root=layer["name"])
        layers.append(
            {
                "name": layer["name"],
                "source": layer["path"],
                "zip": zip_name,
                "note": layer["note"],
                "manifest": _read_json(REPO_ROOT / layer["manifest"]),
                **info,
            }
        )

    copied_reports: list[dict[str, Any]] = []
    for relative in REPORT_FILES:
        source = REPO_ROOT / relative
        if not source.exists():
            continue
        destination = reports_dir / source.name
        shutil.copy2(source, destination)
        copied_reports.append(
            {
                "source": relative,
                "archive": str(destination.relative_to(target)),
                "bytes": destination.stat().st_size,
                "sha256": _sha256(destination),
            }
        )

    plan_path = Path.home() / ".opencode" / "plan" / "georisk-perbaikan-data-ml.md"
    if plan_path.is_file():
        destination = reports_dir / "plan-georisk-perbaikan-data-ml.md"
        shutil.copy2(plan_path, destination)
        copied_reports.append(
            {
                "source": str(plan_path),
                "archive": str(destination.relative_to(target)),
                "bytes": destination.stat().st_size,
                "sha256": _sha256(destination),
            }
        )

    copied_configs: list[dict[str, Any]] = []
    for relative in CONFIG_FILES:
        source = REPO_ROOT / relative
        if not source.exists():
            continue
        destination = configs_dir / source.name
        shutil.copy2(source, destination)
        copied_configs.append(
            {
                "source": relative,
                "archive": str(destination.relative_to(target)),
                "bytes": destination.stat().st_size,
                "sha256": _sha256(destination),
            }
        )

    code_info: dict[str, Any] = {}
    if not skip_zip:
        LOGGER.info("Zip code ...")
        code_paths = [REPO_ROOT / name for name in CODE_DIRS] + [
            REPO_ROOT / name for name in CODE_FILES
        ]
        code_info = _zip_paths(code_paths, zips_dir / "code.zip")

    manifest: dict[str, Any] = {
        "snapshot": snapshot,
        "created_at": datetime.now(UTC).isoformat(),
        "repo_root": str(REPO_ROOT),
        "git_sha": _git("rev-parse", "HEAD"),
        "git_branch": _git("rev-parse", "--abbrev-ref", "HEAD"),
        "git_dirty": bool(_git("status", "--porcelain")),
        "versions": _versions(),
        "layers": layers,
        "code": code_info,
        "reports": copied_reports,
        "configs": copied_configs,
        "known_gaps": KNOWN_GAPS,
        "restore": "Expand-Archive zips/<layer>.zip -DestinationPath restore/",
    }
    (target / "MANIFEST.json").write_text(
        json.dumps(manifest, indent=2, ensure_ascii=False, default=str), encoding="utf-8"
    )
    _write_readme(target / "README.md", manifest)

    checksum_lines: list[str] = []
    for path in sorted(target.rglob("*")):
        if not path.is_file() or path.name == "SHA256SUMS":
            continue
        checksum_lines.append(f"{_sha256(path)}  {path.relative_to(target)}")
    (target / "SHA256SUMS").write_text("\n".join(checksum_lines) + "\n", encoding="utf-8")

    LOGGER.info("Arsip selesai: %s", target)
    LOGGER.info("Total file: %d", len(checksum_lines))
    return manifest


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Arsipkan snapshot data + model + laporan")
    parser.add_argument(
        "--snapshot", default=datetime.now(UTC).strftime("%Y-%m-%d")
    )
    parser.add_argument("--root", default="archive", help="Folder arsip relatif repo")
    parser.add_argument("--force", action="store_true", help="Timpa arsip yang sudah ada")
    parser.add_argument(
        "--no-zip", action="store_true", help="Hanya siapkan struktur (uji cepat)"
    )
    parser.add_argument("--log-level", default="INFO")
    args = parser.parse_args(argv)

    configure_logging(args.log_level)
    root = Path(args.root)
    if not root.is_absolute():
        root = REPO_ROOT / root
    try:
        archive_snapshot(
            snapshot=args.snapshot,
            archive_root=root,
            force=args.force,
            skip_zip=args.no_zip,
        )
    except FileExistsError as error:
        LOGGER.error("%s", error)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
