"""Validasi tabel Silver v2 dan tulis laporan rekonsiliasi."""

from __future__ import annotations

import argparse
import json
import logging
import sys
from pathlib import Path
from typing import Any

import pandas as pd

from src.shared.config import REPO_ROOT
from src.shared.io import ensure_dir, utc_now_iso, write_json
from src.shared.logging import configure_logging

LOGGER = logging.getLogger("validate-silver-v2")


def _resolve(path: str) -> Path:
    target = Path(path)
    return target if target.is_absolute() else REPO_ROOT / target


def _check(name: str, passed: bool, details: Any) -> dict[str, Any]:
    return {"name": name, "passed": bool(passed), "details": details}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Validasi Silver v2")
    parser.add_argument(
        "--firms", default="data/processed/silver_v2/firms_hotspot/firms_hotspot.parquet"
    )
    parser.add_argument(
        "--scar",
        default="data/processed/silver_v2/mcd64a1_burn_scar/mcd64a1_burn_scar.parquet",
    )
    parser.add_argument(
        "--coverage",
        default="data/processed/silver_v2/mcd64a1_coverage/mcd64a1_coverage.parquet",
    )
    parser.add_argument(
        "--weather",
        default="data/processed/silver_v2/open_meteo_weather_daily/weather_daily.parquet",
    )
    parser.add_argument(
        "--air-quality",
        default="data/processed/silver_v2/open_meteo_air_quality_daily/air_quality_daily.parquet",
    )
    parser.add_argument(
        "--output", default="artifacts/validation/silver_v2_report.json"
    )
    parser.add_argument("--log-level", default="INFO")
    args = parser.parse_args(argv)

    configure_logging(args.log_level)
    firms = pd.read_parquet(_resolve(args.firms))
    scar = pd.read_parquet(_resolve(args.scar))
    coverage = pd.read_parquet(_resolve(args.coverage))
    weather = pd.read_parquet(_resolve(args.weather))
    air = pd.read_parquet(_resolve(args.air_quality))

    checks: list[dict[str, Any]] = []
    checks.append(
        _check(
            "firms_hotspot_id_unique",
            not firms["hotspot_id"].duplicated().any(),
            int(firms["hotspot_id"].duplicated().sum()),
        )
    )
    checks.append(
        _check(
            "firms_confidence_min",
            int(firms["confidence"].min()) >= 50,
            int(firms["confidence"].min()),
        )
    )
    checks.append(
        _check(
            "firms_province_or_unassigned",
            (
                firms["province"].notna()
                | (firms["assignment_method"] == "unassigned")
            ).all(),
            {
                "null_province": int(firms["province"].isna().sum()),
                "unassigned": int((firms["assignment_method"] == "unassigned").sum()),
            },
        )
    )
    checks.append(
        _check(
            "firms_no_duplicate_rows",
            not firms.duplicated().any(),
            int(firms.duplicated().sum()),
        )
    )

    key = ["tile", "pixel_row", "pixel_col", "burn_date"]
    checks.append(
        _check(
            "scar_unique_key",
            not scar.duplicated(key).any(),
            int(scar.duplicated(key).sum()),
        )
    )
    checks.append(
        _check(
            "scar_burn_doy_range",
            bool(scar["burn_doy"].between(1, 366).all()),
            {
                "min": int(scar["burn_doy"].min()),
                "max": int(scar["burn_doy"].max()),
            },
        )
    )
    period_match = (
        pd.to_datetime(scar["burn_date"]).dt.to_period("M").astype(str)
        == scar["period"]
    )
    checks.append(
        _check("scar_date_within_period", bool(period_match.all()), int((~period_match).sum()))
    )
    checks.append(
        _check(
            "scar_qa_boolean",
            scar["qa_valid"].isin([True, False]).all()
            and scar["is_land"].isin([True, False]).all(),
            {},
        )
    )

    checks.append(
        _check(
            "coverage_unique_key",
            not coverage.duplicated(["tile", "period"]).any(),
            int(coverage.duplicated(["tile", "period"]).sum()),
        )
    )
    allowed = {"available", "missing", "not_yet_available", "partial"}
    checks.append(
        _check(
            "coverage_status_allowed",
            set(coverage["status"].unique()).issubset(allowed),
            sorted(coverage["status"].unique().tolist()),
        )
    )

    checks.append(
        _check(
            "weather_unique_key",
            not weather.duplicated(["province", "date"]).any(),
            int(weather.duplicated(["province", "date"]).sum()),
        )
    )
    checks.append(
        _check(
            "weather_hours_range",
            bool(weather["weather_hours"].between(1, 24).all()),
            {
                "min": int(weather["weather_hours"].min()),
                "max": int(weather["weather_hours"].max()),
            },
        )
    )
    checks.append(
        _check(
            "air_quality_unique_key",
            not air.duplicated(["province", "date"]).any(),
            int(air.duplicated(["province", "date"]).sum()),
        )
    )
    checks.append(
        _check(
            "air_quality_hours_range",
            bool(air["aq_hours"].between(1, 24).all()),
            {"min": int(air["aq_hours"].min()), "max": int(air["aq_hours"].max())},
        )
    )

    report = {
        "generated_at": utc_now_iso(),
        "tables": {
            "firms": {
                "rows": int(len(firms)),
                "provinces": int(firms["province"].nunique()),
                "sensors": firms["sensor"].value_counts().to_dict(),
                "assignment": firms["assignment_method"].value_counts().to_dict(),
                "date_range": {
                    "start": str(firms["acq_date"].min().date()),
                    "end": str(firms["acq_date"].max().date()),
                },
            },
            "scar": {
                "rows": int(len(scar)),
                "tiles": int(scar["tile"].nunique()),
                "periods": int(scar["period"].nunique()),
                "qa_valid": int(scar["qa_valid"].sum()),
                "land": int(scar["is_land"].sum()),
                "date_range": {
                    "start": str(scar["burn_date"].min().date()),
                    "end": str(scar["burn_date"].max().date()),
                },
            },
            "coverage": {
                "rows": int(len(coverage)),
                "status": coverage["status"].value_counts().to_dict(),
            },
            "weather": {"rows": int(len(weather)), "complete_rate": round(float(weather["weather_complete"].mean()), 4)},
            "air_quality": {"rows": int(len(air)), "complete_rate": round(float(air["aq_complete"].mean()), 4)},
        },
        "checks": checks,
        "passed": all(item["passed"] for item in checks),
    }
    output = _resolve(args.output)
    ensure_dir(output.parent)
    write_json(output, report)
    print(json.dumps(report, indent=2, default=str))
    LOGGER.info("Validasi Silver: %s", "LULUS" if report["passed"] else "GAGAL")
    return 0 if report["passed"] else 1


if __name__ == "__main__":
    sys.exit(main())
