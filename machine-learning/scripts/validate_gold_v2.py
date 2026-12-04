"""Validasi Gold v2: label event, province_daily, ml_province_day."""

from __future__ import annotations

import argparse
import json
import logging
import sys
from pathlib import Path
from typing import Any

import pandas as pd
import yaml

from src.shared.config import REPO_ROOT
from src.shared.io import ensure_dir, utc_now_iso, write_json
from src.shared.logging import configure_logging

LOGGER = logging.getLogger("validate-gold-v2")

FORBIDDEN_FEATURES = {
    "hotspot_kuat",
    "hotspot_sedang",
    "n_confirmed",
    "label_same_day",
    "label_d0_d2",
    "label_d1_d3",
    "label_status",
    "label_complete",
    "tier",
    "burn_date",
    "gap_days",
}


def _resolve(path: str) -> Path:
    target = Path(path)
    return target if target.is_absolute() else REPO_ROOT / target


def _check(name: str, passed: bool, details: Any) -> dict[str, Any]:
    return {"name": name, "passed": bool(passed), "details": details}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Validasi Gold v2")
    parser.add_argument(
        "--labels",
        default="data/processed/silver_v2/hotspot_scar_label/hotspot_scar_label.parquet",
    )
    parser.add_argument(
        "--province",
        default="data/processed/gold_v2/province_daily/province_daily.parquet",
    )
    parser.add_argument(
        "--ml",
        default="data/processed/gold_v2/ml_province_day/ml_province_day.parquet",
    )
    parser.add_argument(
        "--config", default="experiments/lgbm-province-d0d2.yaml"
    )
    parser.add_argument(
        "--output", default="artifacts/validation/gold_v2_report.json"
    )
    parser.add_argument("--log-level", default="INFO")
    args = parser.parse_args(argv)

    configure_logging(args.log_level)
    labels = pd.read_parquet(_resolve(args.labels))
    province = pd.read_parquet(_resolve(args.province))
    ml = pd.read_parquet(_resolve(args.ml))
    config = yaml.safe_load(_resolve(args.config).read_text(encoding="utf-8"))
    features = config.get("features", [])

    checks: list[dict[str, Any]] = []
    checks.append(
        _check("label_event_unique", not labels["event_id"].duplicated().any(), int(labels["event_id"].duplicated().sum()))
    )
    checks.append(
        _check(
            "label_tier_allowed",
            set(labels["tier"].unique()).issubset({"kuat", "sedang", "lemah", "kandidat"}),
            labels["tier"].value_counts().to_dict(),
        )
    )
    gap = labels["gap_days"]
    tier = labels["tier"]
    tier_rules = (
        ((tier == "kuat") & gap.between(0, 3))
        | ((tier == "sedang") & gap.between(4, 7))
        | ((tier == "lemah") & gap.between(8, 14))
        | ((tier == "kandidat") & ((gap > 14) | gap.isna()))
    )
    checks.append(_check("label_tier_gap_consistent", bool(tier_rules.all()), int((~tier_rules).sum())))
    checks.append(
        _check(
            "label_reason_allowed",
            set(labels["label_reason"].unique()).issubset(
                {"matched", "scar_outside_window", "no_scar_match", "incomplete"}
            ),
            labels["label_reason"].value_counts().to_dict(),
        )
    )

    checks.append(
        _check(
            "province_unique_key",
            not province.duplicated(["province", "date"]).any(),
            int(province.duplicated(["province", "date"]).sum()),
        )
    )
    checks.append(
        _check(
            "province_count_sum",
            bool((province["hotspot_count"] == province[["hotspot_kuat", "hotspot_sedang", "hotspot_lemah", "hotspot_kandidat"]].sum(axis=1)).all()),
            int((province["hotspot_count"] != province[["hotspot_kuat", "hotspot_sedang", "hotspot_lemah", "hotspot_kandidat"]].sum(axis=1)).sum()),
        )
    )
    checks.append(
        _check(
            "province_confirmed_sum",
            bool((province["n_confirmed"] == province["hotspot_kuat"] + province["hotspot_sedang"]).all()),
            int((province["n_confirmed"] != province["hotspot_kuat"] + province["hotspot_sedang"]).sum()),
        )
    )
    checks.append(
        _check(
            "province_incomplete_null",
            bool(((province["label_status"] == "incomplete") == province["label_d0_d2"].isna()).all()),
            int(((province["label_status"] == "incomplete") != province["label_d0_d2"].isna()).sum()),
        )
    )
    complete = province[province["label_status"] != "incomplete"]
    checks.append(
        _check(
            "province_positive_consistent",
            bool(((complete["label_status"] == "positive") == (complete["confirmed_d0_d2"] > 0)).all()),
            int(((complete["label_status"] == "positive") != (complete["confirmed_d0_d2"] > 0)).sum()),
        )
    )
    checks.append(
        _check(
            "province_no_null_weather",
            int(province[["temp_max", "rh_min", "precip_sum", "pm25_mean"]].isna().sum().sum()) == 0,
            province[["temp_max", "rh_min", "precip_sum", "pm25_mean"]].isna().sum().to_dict(),
        )
    )
    checks.append(
        _check(
            "province_no_null_scar",
            int(province[["scar_pixels", "scar_pixels_cum", "days_since_scar"]].isna().sum().sum()) == 0,
            province[["scar_pixels", "scar_pixels_cum", "days_since_scar"]].isna().sum().to_dict(),
        )
    )

    checks.append(
        _check(
            "ml_unique_key",
            not ml.duplicated(["province", "date"]).any(),
            int(ml.duplicated(["province", "date"]).sum()),
        )
    )
    checks.append(
        _check(
            "ml_no_forbidden_features",
            not (set(features) & FORBIDDEN_FEATURES),
            sorted(set(features) & FORBIDDEN_FEATURES),
        )
    )
    checks.append(
        _check(
            "ml_feature_count",
            len(features) == int(config.get("feature_count", len(features))),
            {"features": len(features), "config": config.get("feature_count")},
        )
    )
    checks.append(
        _check(
            "ml_no_null_features",
            int(ml[features].isna().sum().sum()) == 0,
            ml[features].isna().sum()[ml[features].isna().sum() > 0].to_dict(),
        )
    )

    report = {
        "generated_at": utc_now_iso(),
        "tables": {
            "hotspot_scar_label": {
                "rows": int(len(labels)),
                "tier": labels["tier"].value_counts().to_dict(),
                "label_complete": int(labels["label_complete"].sum()),
                "label_reason": labels["label_reason"].value_counts().to_dict(),
            },
            "province_daily": {
                "rows": int(len(province)),
                "label_status": province["label_status"].value_counts().to_dict(),
                "label_rate": {
                    "same_day": round(float(province["label_same_day"].mean()), 4),
                    "d0_d2": round(float(province["label_d0_d2"].mean()), 4),
                    "d1_d3": round(float(province["label_d1_d3"].mean()), 4),
                },
                "coverage_rate": round(float(province["coverage_complete"].mean()), 4),
            },
            "ml_province_day": {
                "rows": int(len(ml)),
                "features": len(features),
                "label_rate_d0_d2": round(float(ml["label_d0_d2"].mean()), 4),
            },
        },
        "checks": checks,
        "passed": all(item["passed"] for item in checks),
    }
    output = _resolve(args.output)
    ensure_dir(output.parent)
    write_json(output, report)
    print(json.dumps(report, indent=2, default=str))
    LOGGER.info("Validasi Gold v2: %s", "LULUS" if report["passed"] else "GAGAL")
    return 0 if report["passed"] else 1


if __name__ == "__main__":
    sys.exit(main())
