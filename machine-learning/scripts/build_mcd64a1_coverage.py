"""Bangun coverage matrix MCD64A1 per bulan × tile."""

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

LOGGER = logging.getLogger("mcd64a1-coverage")

EXPECTED_TILES = (
    "h27v08",
    "h27v09",
    "h27v10",
    "h28v08",
    "h28v09",
    "h28v10",
    "h29v08",
    "h29v09",
    "h29v10",
    "h30v08",
    "h30v09",
    "h30v10",
    "h31v08",
    "h31v09",
    "h31v10",
    "h32v08",
    "h32v09",
)


def _resolve(path: str) -> Path:
    target = Path(path)
    return target if target.is_absolute() else REPO_ROOT / target


def build_coverage(
    scar: pd.DataFrame,
    *,
    start: str,
    end: str,
    include_latency: bool = True,
) -> tuple[pd.DataFrame, dict[str, Any]]:
    frame = scar.copy()
    frame["start_datetime"] = pd.to_datetime(frame["start_datetime"], errors="coerce")
    frame = frame[frame["start_datetime"].notna()].copy()
    frame["period"] = frame["start_datetime"].dt.to_period("M")

    start_period = pd.Period(start, freq="M")
    end_period = pd.Period(end, freq="M")
    periods = pd.period_range(start_period, end_period, freq="M")

    expected = set(EXPECTED_TILES)
    observed = set(frame["tile_id"].dropna().astype(str).unique())
    if expected != observed:
        LOGGER.warning(
            "Tile tidak sama dengan daftar ekspektasi. Kurang: %s; lebih: %s",
            sorted(expected - observed),
            sorted(observed - expected),
        )

    rows: list[dict[str, Any]] = []
    for period in periods:
        present = set(
            frame.loc[frame["period"] == period, "tile_id"].dropna().astype(str).unique()
        )
        missing = sorted(expected - present)
        if not present:
            status = "missing"
        elif missing:
            status = "partial"
        else:
            status = "available"
        rows.append(
            {
                "period": str(period),
                "tiles_expected": len(expected),
                "tiles_present": len(present),
                "tiles_missing": len(missing),
                "missing_tiles": ",".join(missing),
                "status": status,
            }
        )

    if include_latency:
        for period in ("2026-10", "2026-11", "2026-12"):
            rows.append(
                {
                    "period": period,
                    "tiles_expected": len(expected),
                    "tiles_present": 0,
                    "tiles_missing": len(expected),
                    "missing_tiles": ",".join(sorted(expected)),
                    "status": "not_yet_available",
                }
            )

    matrix = pd.DataFrame(rows)
    summary = {
        "generated_at": utc_now_iso(),
        "start": str(start_period),
        "end": str(end_period),
        "expected_tiles": sorted(expected),
        "months": int(len(periods)),
        "available": int((matrix["status"] == "available").sum()),
        "partial": int((matrix["status"] == "partial").sum()),
        "missing": int((matrix["status"] == "missing").sum()),
        "not_yet_available": int((matrix["status"] == "not_yet_available").sum()),
        "missing_months": matrix.loc[matrix["status"] == "missing", "period"].tolist(),
        "partial_months": matrix.loc[matrix["status"] == "partial", "period"].tolist(),
        "coverage_rate": round(
            float(matrix["tiles_present"].sum() / (len(expected) * len(periods))),
            4,
        ),
    }
    return matrix, summary


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Coverage matrix MCD64A1")
    parser.add_argument(
        "--scar",
        default="data/backfill/_merged/2023/01/01/0000/mcd_burned_scar/latest_burned_scar.csv",
    )
    parser.add_argument(
        "--output", default="artifacts/validation/mcd64a1_coverage_matrix.csv"
    )
    parser.add_argument(
        "--summary", default="artifacts/validation/mcd64a1_coverage_summary.json"
    )
    parser.add_argument("--start", default="2023-01")
    parser.add_argument("--end", default="2026-09")
    parser.add_argument("--log-level", default="INFO")
    args = parser.parse_args(argv)

    configure_logging(args.log_level)
    scar = pd.read_csv(_resolve(args.scar))
    matrix, summary = build_coverage(
        scar, start=args.start, end=args.end, include_latency=True
    )
    output = _resolve(args.output)
    ensure_dir(output.parent)
    matrix.to_csv(output, index=False)
    summary["output"] = str(output)
    write_json(_resolve(args.summary), summary)
    print(json.dumps(summary, indent=2, default=str))
    LOGGER.info(
        "Coverage: %d available, %d partial, %d missing",
        summary["available"],
        summary["partial"],
        summary["missing"],
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
