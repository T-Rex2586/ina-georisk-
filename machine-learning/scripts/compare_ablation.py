"""Bandingkan model penuh dengan hasil ablation (tanpa fitur tertentu)."""

from __future__ import annotations

import argparse
import json
import logging
import sys
from pathlib import Path

from src.shared.io import write_json
from src.shared.logging import configure_logging

LOGGER = logging.getLogger("ablation")

METRICS = (
    ("test_pr_auc", ("lgbm", "test", "pr_auc")),
    ("test_roc_auc", ("lgbm", "test", "roc_auc")),
    ("test_brier", ("lgbm", "test", "brier")),
    ("test_f1", ("lgbm", "test_at_threshold", "f1")),
    ("valid_pr_auc", ("lgbm", "valid", "pr_auc")),
)


def _read(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def _extract(payload: dict) -> dict[str, float]:
    values: dict[str, float] = {}
    for name, path in METRICS:
        node = payload
        for key in path:
            node = node[key]
        values[name] = float(node)
    values["precision_at_100"] = float(payload["lgbm"]["precision_at_100"])
    return values


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Bandingkan model penuh vs ablation")
    parser.add_argument("--full", required=True, help="metrics.json model penuh")
    parser.add_argument("--ablated", required=True, help="metrics.json model ablation")
    parser.add_argument("--out", default="artifacts/ablation/compare.json")
    parser.add_argument("--log-level", default="INFO")
    args = parser.parse_args(argv)

    configure_logging(args.log_level)
    full = _extract(_read(Path(args.full)))
    ablated = _extract(_read(Path(args.ablated)))

    delta = {key: round(ablated[key] - full[key], 4) for key in full}
    drop = -delta["test_pr_auc"]
    if drop < 0.02:
        verdict = "province tidak esensial; model belajar pola"
    elif drop <= 0.05:
        verdict = "sebagian memorisasi provinsi"
    else:
        verdict = "model bergantung pada identitas provinsi"

    payload = {"full": full, "ablated": ablated, "delta": delta, "verdict": verdict}
    write_json(Path(args.out), payload)

    LOGGER.info("%-16s %10s %10s %10s", "metrik", "penuh", "ablation", "delta")
    for key in full:
        LOGGER.info("%-16s %10.4f %10.4f %+10.4f", key, full[key], ablated[key], delta[key])
    LOGGER.info("Putusan: %s", verdict)
    return 0


if __name__ == "__main__":
    sys.exit(main())
