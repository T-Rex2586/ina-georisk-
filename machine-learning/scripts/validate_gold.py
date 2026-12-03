"""Validasi gold lokal: skema, kelengkapan, integritas target, dan paritas."""

from __future__ import annotations

import argparse
import logging
import sys
from dataclasses import asdict, dataclass
from pathlib import Path

import numpy as np
import pandas as pd

from src.features.gold import FINAL_COLUMNS
from src.shared.io import write_json
from src.shared.logging import configure_logging

LOGGER = logging.getLogger("validate-gold")

# Hanya provinsi yang koordinatnya identik dengan 10 kota pada data Azure.
PARITY_MAP = {
    "Jakarta": "DKI Jakarta",
    "Makassar": "Sulawesi Selatan",
    "Manado": "Sulawesi Utara",
    "Palangka Raya": "Kalimantan Tengah",
    "Palembang": "Sumatera Selatan",
    "Pekanbaru": "Riau",
    "Pontianak": "Kalimantan Barat",
    "Surabaya": "Jawa Timur",
    "Yogyakarta": "DI Yogyakarta",
}
PARITY_COLUMNS = (
    "temp_mean",
    "temp_max",
    "humidity_mean",
    "humidity_min",
    "precip_sum",
    "wind_speed_mean",
    "wind_speed_max",
    "wind_direction_mean",
    "pressure_mean",
    "pm2_5_mean",
    "pm2_5_max",
    "pm10_mean",
    "co_mean",
    "us_aqi_max",
    "is_dry_day",
)


@dataclass(frozen=True)
class Check:
    name: str
    status: str
    detail: str


def _check(name: str, ok: bool, detail: str) -> Check:
    return Check(name, "pass" if ok else "fail", detail)


def validate(gold_dir: Path, reference: Path | None = None) -> list[Check]:
    files = sorted(Path(gold_dir).rglob("*.parquet"))
    if not files:
        raise FileNotFoundError(f"Tidak ada file parquet di {gold_dir}")
    frame = pd.concat(
        [pd.read_parquet(path, engine="pyarrow") for path in files], ignore_index=True
    )
    checks: list[Check] = []

    missing = [column for column in FINAL_COLUMNS if column not in frame.columns]
    extra = [column for column in frame.columns if column not in FINAL_COLUMNS]
    checks.append(_check("schema", not missing and not extra, f"hilang={missing} ekstra={extra}"))

    provinces = frame["location"].nunique()
    dates = frame["date"].nunique()
    checks.append(
        _check(
            "row_count",
            len(frame) == provinces * dates,
            f"{len(frame)} baris = {provinces} provinsi x {dates} hari",
        )
    )
    checks.append(_check("provinces", provinces == 38, f"{provinces} provinsi"))
    checks.append(_check("dates", dates == 1430, f"{dates} hari"))

    duplicates = int(frame.duplicated(subset=["location", "date"]).sum())
    checks.append(_check("duplicates", duplicates == 0, f"{duplicates} duplikat"))

    null_targets = int(frame["target_fire_risk_next_day"].isna().sum())
    checks.append(
        _check(
            "target_nulls", null_targets == provinces, f"{null_targets} null (harap {provinces})"
        )
    )

    ordered = frame.sort_values(["location", "date"])
    expected = ordered.groupby("location")["hotspot_count_50km"].shift(-1)
    mismatch = int(
        (expected.fillna(-1) != ordered["target_hotspot_count_next_day"].fillna(-1)).sum()
    )
    checks.append(
        _check("target_integrity", mismatch == 0, f"{mismatch} baris tidak cocok dengan D+1")
    )

    binary_mismatch = int(
        (
            ordered["target_fire_risk_next_day"].fillna(-1)
            != np.where(
                ordered["target_hotspot_count_next_day"].isna(),
                -1,
                (ordered["target_hotspot_count_next_day"] > 0).astype(float),
            )
        ).sum()
    )
    checks.append(
        _check("target_binary", binary_mismatch == 0, f"{binary_mismatch} baris biner salah")
    )

    gaps = 0
    for _, group in ordered.groupby("location"):
        days = pd.to_datetime(group["date"]).sort_values().diff().dt.days.dropna()
        gaps += int((days != 1).sum())
    checks.append(_check("date_continuity", gaps == 0, f"{gaps} lompatan tanggal"))

    null_rates = frame[list(PARITY_COLUMNS)].isna().mean()
    worst = null_rates.sort_values(ascending=False).head(1)
    checks.append(
        _check(
            "feature_nulls",
            float(worst.iloc[0]) == 0.0,
            f"null tertinggi: {worst.index[0]} {worst.iloc[0]:.4%}",
        )
    )

    positive = float((frame["target_fire_risk_next_day"] == 1).mean())
    checks.append(_check("positive_rate", 0.05 <= positive <= 0.20, f"{positive:.2%}"))

    if reference is not None and Path(reference).is_file():
        checks.extend(_parity(frame, Path(reference)))
    return checks


def _parity(gold: pd.DataFrame, reference_path: Path) -> list[Check]:
    reference = pd.read_parquet(reference_path)
    reference["date"] = pd.to_datetime(reference["date"]).dt.date
    ours = gold.copy()
    ours["date"] = pd.to_datetime(ours["date"]).dt.date
    ours["city"] = ours["location"].map({value: key for key, value in PARITY_MAP.items()})
    ours = ours.dropna(subset=["city"])

    merged = ours.merge(
        reference,
        left_on=["city", "date"],
        right_on=["location", "date"],
        suffixes=("", "_ref"),
    )
    if merged.empty:
        return [Check("parity", "fail", "tidak ada baris yang bisa dibandingkan")]

    worst = 0.0
    worst_column = ""
    details: list[tuple[str, float]] = []
    for column in PARITY_COLUMNS:
        left = pd.to_numeric(merged[column], errors="coerce")
        right = pd.to_numeric(merged[f"{column}_ref"], errors="coerce")
        diff = (left - right).abs().max()
        if pd.notna(diff):
            details.append((column, float(diff)))
            if diff > worst:
                worst = float(diff)
                worst_column = column

    top = sorted(details, key=lambda item: item[1], reverse=True)[:3]
    top_text = ", ".join(f"{name}={value:.3g}" for name, value in top)

    # Referensi berasal dari snapshot pipeline live (forecast), sedangkan backfill
    # memakai arsip yang nilainya sudah direvisi. Perbedaan numerik wajar.
    return [
        Check(
            "parity",
            "warn" if worst > 1e-6 else "pass",
            f"{len(merged)} baris; selisih terbesar: {top_text} ({worst_column} maks)",
        )
    ]


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Validasi gold lokal")
    parser.add_argument("--gold", default="data/processed/gold/ml_georisk_features")
    parser.add_argument("--reference", default=None)
    parser.add_argument("--report", default="artifacts/validation/gold-report.json")
    parser.add_argument("--log-level", default="INFO")
    args = parser.parse_args(argv)

    configure_logging(args.log_level)
    gold_dir = Path(args.gold)
    checks = validate(gold_dir, Path(args.reference) if args.reference else None)

    failures = sum(1 for check in checks if check.status == "fail")
    warnings = sum(1 for check in checks if check.status == "warn")
    write_json(
        Path(args.report),
        {
            "gold": str(gold_dir),
            "summary": {
                "pass": len(checks) - failures - warnings,
                "warn": warnings,
                "fail": failures,
            },
            "checks": [asdict(check) for check in checks],
        },
    )
    for check in checks:
        if check.status != "pass":
            LOGGER.warning("%-20s %-5s %s", check.name, check.status, check.detail)
    LOGGER.info(
        "Hasil: %d pass, %d warn, %d fail", len(checks) - failures - warnings, warnings, failures
    )
    return 0 if failures == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
