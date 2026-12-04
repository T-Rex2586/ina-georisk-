"""Validasi label burned area MCD64A1 terhadap hotspot FIRMS dan label lama."""

from __future__ import annotations

import argparse
import json
import logging
import sys
from pathlib import Path

import numpy as np
import pandas as pd

from src.shared.config import REPO_ROOT
from src.shared.io import ensure_dir, utc_now_iso, write_json
from src.shared.logging import configure_logging

LOGGER = logging.getLogger("validate-burned")


def _resolve(path: str) -> Path:
    target = Path(path)
    return target if target.is_absolute() else REPO_ROOT / target


def haversine_km(lat1, lon1, lat2, lon2):
    lat1 = np.radians(np.asarray(lat1, dtype=float))
    lon1 = np.radians(np.asarray(lon1, dtype=float))
    lat2 = np.radians(np.asarray(lat2, dtype=float))
    lon2 = np.radians(np.asarray(lon2, dtype=float))
    dlat = lat2 - lat1
    dlon = lon2 - lon1
    a = np.sin(dlat / 2) ** 2 + np.cos(lat1) * np.cos(lat2) * np.sin(dlon / 2) ** 2
    return 6371.0 * 2 * np.arcsin(np.sqrt(np.minimum(1.0, a)))


def _firms_daily(firms: pd.DataFrame, locations: pd.DataFrame, radius_km: float) -> pd.DataFrame:
    rows: list[pd.DataFrame] = []
    for loc in locations.itertuples(index=False):
        dist = haversine_km(
            loc.latitude, loc.longitude, firms["latitude"].to_numpy(), firms["longitude"].to_numpy()
        )
        subset = firms.loc[dist <= radius_km, ["acq_date", "frp", "confidence"]].copy()
        if subset.empty:
            continue
        subset["date"] = pd.to_datetime(subset["acq_date"]).dt.normalize()
        grouped = (
            subset.groupby("date")
            .agg(
                hotspot_count=("frp", "size"),
                frp_sum=("frp", "sum"),
                confidence_mean=("confidence", "mean"),
            )
            .reset_index()
        )
        grouped["location"] = loc.location
        rows.append(grouped)
    if not rows:
        return pd.DataFrame(columns=["date", "hotspot_count", "frp_sum", "confidence_mean", "location"])
    return pd.concat(rows, ignore_index=True)


def _window_hit_rate(
    frame: pd.DataFrame,
    source_col: str,
    target_col: str,
    window_days: int,
) -> float:
    hits = 0
    total = 0
    for _, group in frame.groupby("location"):
        source_dates = set(group.loc[group[source_col] > 0, "date"])
        target_dates = set(group.loc[group[target_col] > 0, "date"])
        for date in source_dates:
            total += 1
            if any(abs((date - other).days) <= window_days for other in target_dates):
                hits += 1
    return round(hits / total, 4) if total else None


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Validasi label burned area MCD64A1")
    parser.add_argument(
        "--burned",
        default="data/processed/gold/ml_burned_area_daily/burned_area_daily.parquet",
    )
    parser.add_argument(
        "--labels", default="data/processed/gold/ml_georisk_labels/labels_daily.parquet"
    )
    parser.add_argument(
        "--gold", default="data/processed/gold/ml_georisk_features"
    )
    parser.add_argument(
        "--firms",
        default="data/backfill/_merged/2023/01/01/0000/firms/latest_hotspots.csv",
    )
    parser.add_argument("--output", default="artifacts/validation/burned_area_report.json")
    parser.add_argument("--radius-km", type=float, default=50.0)
    parser.add_argument("--window-days", type=int, default=3)
    parser.add_argument("--log-level", default="INFO")
    args = parser.parse_args(argv)

    configure_logging(args.log_level)
    burned = pd.read_parquet(_resolve(args.burned))
    burned["date"] = pd.to_datetime(burned["date"]).dt.normalize()
    labels = pd.read_parquet(_resolve(args.labels))
    labels["date"] = pd.to_datetime(labels["date"]).dt.normalize()
    gold = pd.read_parquet(_resolve(args.gold))
    gold["date"] = pd.to_datetime(gold["date"]).dt.normalize()
    locations = gold[["location", "latitude", "longitude"]].drop_duplicates("location")

    firms = pd.read_csv(_resolve(args.firms), parse_dates=["acq_date"])
    firms = firms[firms["acq_date"].between(burned["date"].min(), burned["date"].max())]
    firms_daily = _firms_daily(firms, locations, args.radius_km)

    frame = burned.merge(firms_daily, on=["location", "date"], how="left")
    frame["hotspot_count"] = frame["hotspot_count"].fillna(0)
    frame["frp_sum"] = frame["frp_sum"].fillna(0.0)
    frame["burn_flag"] = (frame["burn_area_ha"].fillna(0) > 0).astype(int)
    frame["firms_flag"] = (frame["hotspot_count"] > 0).astype(int)

    valid = frame[frame["coverage_ok"]]
    monthly = (
        valid.assign(year=valid["date"].dt.year, month=valid["date"].dt.month)
        .groupby(["year", "month"])
        .agg(
            burn_area_ha=("burn_area_ha", "sum"),
            burn_days=("burn_flag", "sum"),
            hotspot_count=("hotspot_count", "sum"),
            hotspots=("firms_flag", "sum"),
        )
        .reset_index()
    )
    corr = monthly[["burn_area_ha", "hotspot_count"]].corr().iloc[0, 1]

    old = gold[["location", "date", "target_fire_risk_next_day"]].rename(
        columns={"target_fire_risk_next_day": "old_label"}
    )
    merged = labels.merge(old, on=["location", "date"], how="left")

    report = {
        "generated_at": utc_now_iso(),
        "radius_km": args.radius_km,
        "window_days": args.window_days,
        "rows": int(len(burned)),
        "coverage_rate": round(float(burned["coverage_ok"].mean()), 4),
        "burn_days": int(frame["burn_flag"].sum()),
        "burn_area_ha_total": round(float(valid["burn_area_ha"].sum()), 1),
        "firms_days": int(frame["firms_flag"].sum()),
        "burn_to_firms_hit_rate": _window_hit_rate(
            frame, "burn_flag", "firms_flag", args.window_days
        ),
        "firms_to_burn_hit_rate": _window_hit_rate(
            frame, "firms_flag", "burn_flag", args.window_days
        ),
        "monthly_burn_area_vs_hotspot_corr": round(float(corr), 4) if pd.notna(corr) else None,
        "monthly": monthly.round(3).to_dict(orient="records"),
        "old_label_rate": round(float(old["old_label"].mean()), 4),
        "new_y_d3_rate": round(float(merged["y_d3"].mean()), 4),
        "new_y_d3_labeled": int(merged["y_d3"].notna().sum()),
        "overlap_old_new": {
            "both_positive": int(((merged["old_label"] == 1) & (merged["y_d3"] == 1)).sum()),
            "old_only": int(((merged["old_label"] == 1) & (merged["y_d3"] == 0)).sum()),
            "new_only": int(((merged["old_label"] == 0) & (merged["y_d3"] == 1)).sum()),
            "both_negative": int(((merged["old_label"] == 0) & (merged["y_d3"] == 0)).sum()),
        },
        "coverage_by_month": (
            burned.assign(year=burned["date"].dt.year, month=burned["date"].dt.month)
            .groupby(["year", "month"])["coverage_ok"]
            .mean()
            .round(4)
            .reset_index()
            .to_dict(orient="records")
        ),
    }

    output = _resolve(args.output)
    ensure_dir(output.parent)
    write_json(output, report)
    print(json.dumps(report, indent=2, default=str))
    return 0


if __name__ == "__main__":
    sys.exit(main())
