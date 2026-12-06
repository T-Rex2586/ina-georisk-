"""CLI: evaluasi gate kesegaran data dan tulis hasilnya ke JSON.

Contoh:
    python -m scripts.check_freshness \
        --manifest /tmp/feature_manifest.json \
        --state /tmp/state.json \
        --output /tmp/freshness_gate.json
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

from src.pipelines.freshness import FreshnessThresholds, evaluate_freshness
from src.shared.logging import configure_logging


def _load_json(path: Path) -> dict[str, Any]:
    return json.loads(path.read_text(encoding="utf-8"))


def _write_github_output(path: Path, result: dict[str, Any]) -> None:
    lines = [
        f"passed={'true' if result['passed'] else 'false'}",
        f"reasons={','.join(result['reasons'])}",
        f"latest_date={result.get('latest_date', '')}",
        f"label_complete_date={result.get('latest_label_complete_date', '')}",
    ]
    with path.open("a", encoding="utf-8") as handle:
        handle.write("\n".join(lines) + "\n")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Gate kesegaran data retraining")
    parser.add_argument("--manifest", required=True)
    parser.add_argument("--state", help="state.json model terakhir (opsional)")
    parser.add_argument("--output", required=True)
    parser.add_argument("--github-output", help="File $GITHUB_OUTPUT")
    parser.add_argument("--min-row-ratio", type=float, default=0.90)
    parser.add_argument("--min-label-complete-rate", type=float, default=0.75)
    parser.add_argument("--max-latest-lag-days", type=int, default=2)
    parser.add_argument("--max-firms-lag-days", type=int, default=3)
    parser.add_argument(
        "--allow-no-new-labels",
        action="store_true",
        help="Jangan wajibkan tanggal label baru (untuk bootstrap/uji).",
    )
    parser.add_argument(
        "--fail-on-gate",
        action="store_true",
        help="Keluar dengan kode 1 jika gate tidak lolos.",
    )
    parser.add_argument("--log-level", default="INFO")
    args = parser.parse_args(argv)

    configure_logging(args.log_level)
    manifest_path = Path(args.manifest)
    state_path = Path(args.state) if args.state else None
    output_path = Path(args.output)

    try:
        manifest = _load_json(manifest_path)
        last_state = (
            _load_json(state_path)
            if state_path is not None and state_path.is_file()
            else None
        )
    except (OSError, json.JSONDecodeError) as error:
        print(f"Gagal membaca input gate: {error}", file=sys.stderr)
        return 2

    thresholds = FreshnessThresholds(
        min_row_ratio=args.min_row_ratio,
        min_label_complete_rate=args.min_label_complete_rate,
        max_latest_lag_days=args.max_latest_lag_days,
        max_firms_lag_days=args.max_firms_lag_days,
        require_new_labels=not args.allow_no_new_labels,
    )
    result = evaluate_freshness(manifest, last_state, thresholds=thresholds)
    result["latest_date"] = manifest.get("latest_date")
    result["latest_label_complete_date"] = manifest.get("latest_label_complete_date")
    result["manifest"] = str(manifest_path)
    result["state"] = str(state_path) if state_path else None

    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(
        json.dumps(result, indent=2, default=str), encoding="utf-8"
    )
    if args.github_output:
        _write_github_output(Path(args.github_output), result)

    print(json.dumps(result, indent=2, default=str))
    if args.fail_on_gate and not result["passed"]:
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
