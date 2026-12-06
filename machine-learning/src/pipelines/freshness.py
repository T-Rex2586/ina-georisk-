"""Gate kesegaran data sebelum retraining.

Gate ini sengaja dipisahkan dari job feature supaya bisa diuji tanpa Azure.
Aturannya dibuat konservatif: lebih baik melewati retraining daripada
melatih ulang model dengan data yang sama/lebih buruk.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, date, datetime
from typing import Any

MIN_LABEL_COMPLETE_RATE = 0.75


@dataclass(frozen=True)
class FreshnessThresholds:
    """Ambang batas gate; bisa dioverride lewat CLI."""

    min_row_ratio: float = 0.90
    min_label_complete_rate: float = MIN_LABEL_COMPLETE_RATE
    max_latest_lag_days: int = 2
    max_firms_lag_days: int = 3
    require_new_labels: bool = True


def _parse_date(value: Any) -> date | None:
    if value in (None, ""):
        return None
    if isinstance(value, date) and not isinstance(value, datetime):
        return value
    text = str(value)[:10]
    try:
        return date.fromisoformat(text)
    except ValueError:
        return None


def _check(name: str, passed: bool, details: Any) -> dict[str, Any]:
    return {"name": name, "passed": bool(passed), "details": details}


def _lag_days(latest: date | None, source: date | None) -> int | None:
    if latest is None or source is None:
        return None
    return (latest - source).days


def evaluate_freshness(
    manifest: dict[str, Any],
    last_state: dict[str, Any] | None = None,
    *,
    thresholds: FreshnessThresholds | None = None,
) -> dict[str, Any]:
    """Evaluasi manifest fitur terhadap state model terakhir.

    ``manifest`` adalah output ``scripts.run_daily_features``.
    ``last_state`` adalah ``models/province-d0d2/state.json`` (boleh None).
    """

    limits = thresholds or FreshnessThresholds()
    checks: list[dict[str, Any]] = []

    validation = manifest.get("validation") or {}
    checks.append(
        _check(
            "validation_passed",
            validation.get("passed") is True,
            validation.get("passed"),
        )
    )

    rows = int(manifest.get("rows") or 0)
    checks.append(_check("rows_positive", rows > 0, rows))

    label_rate = manifest.get("label_complete_rate")
    try:
        label_rate_value = float(label_rate) if label_rate is not None else None
    except (TypeError, ValueError):
        label_rate_value = None
    checks.append(
        _check(
            "label_complete_rate",
            label_rate_value is not None
            and label_rate_value >= limits.min_label_complete_rate,
            label_rate_value,
        )
    )

    latest = _parse_date(manifest.get("latest_date"))
    sources = manifest.get("source_latest") or {}
    firms = _parse_date(sources.get("firms"))
    weather = _parse_date(sources.get("weather"))
    air_quality = _parse_date(sources.get("air_quality"))
    scar = _parse_date(sources.get("scar"))

    checks.append(
        _check("latest_date", latest is not None, manifest.get("latest_date"))
    )
    requested_end = _parse_date(manifest.get("requested_end"))
    if requested_end is not None and latest is not None:
        end_lag = (requested_end - latest).days
        checks.append(
            _check(
                "requested_end_reached",
                0 <= end_lag <= limits.max_latest_lag_days,
                {
                    "requested_end": requested_end.isoformat(),
                    "latest": latest.isoformat(),
                    "lag_days": end_lag,
                },
            )
        )
    else:
        checks.append(
            _check("requested_end_reached", True, "manifest tanpa requested_end")
        )
    for name, source, max_lag in (
        ("weather_fresh", weather, limits.max_latest_lag_days),
        ("air_quality_fresh", air_quality, limits.max_latest_lag_days),
        ("firms_fresh", firms, limits.max_firms_lag_days),
    ):
        lag = _lag_days(latest, source)
        checks.append(
            _check(
                name,
                lag is not None and 0 <= lag <= max_lag,
                {"source": source.isoformat() if source else None, "lag_days": lag},
            )
        )

    # Scar memang punya latensi MCD64A1; jangan dijadikan gate retraining.
    checks.append(
        _check(
            "scar_available",
            scar is not None,
            scar.isoformat() if scar else None,
        )
    )

    if last_state:
        last_latest = _parse_date(last_state.get("latest_date"))
        checks.append(
            _check(
                "new_features",
                last_latest is None or (latest is not None and latest > last_latest),
                {
                    "current": latest.isoformat() if latest else None,
                    "last": last_latest.isoformat() if last_latest else None,
                },
            )
        )

        last_rows = int(last_state.get("row_count") or 0)
        checks.append(
            _check(
                "row_count_stable",
                last_rows == 0 or rows >= int(last_rows * limits.min_row_ratio),
                {"current": rows, "last": last_rows},
            )
        )

        current_hash = manifest.get("sha256")
        last_hash = last_state.get("data_sha256")
        checks.append(
            _check(
                "new_hash",
                bool(current_hash) and (not last_hash or current_hash != last_hash),
                {"current": current_hash, "last": last_hash},
            )
        )

        current_label = _parse_date(manifest.get("latest_label_complete_date"))
        last_label = _parse_date(last_state.get("latest_label_complete_date"))
        if limits.require_new_labels and last_label is not None:
            checks.append(
                _check(
                    "new_labels",
                    current_label is not None and current_label > last_label,
                    {
                        "current": current_label.isoformat() if current_label else None,
                        "last": last_label.isoformat(),
                    },
                )
            )
        else:
            checks.append(
                _check("new_labels", True, "dilewati (state lama belum punya tanggal label)")
            )

        current_features = manifest.get("feature_count")
        last_features = last_state.get("feature_count")
        checks.append(
            _check(
                "feature_schema_stable",
                last_features is None or current_features == last_features,
                {"current": current_features, "last": last_features},
            )
        )

        current_config = manifest.get("config_sha256")
        last_config = last_state.get("config_sha256")
        checks.append(
            _check(
                "feature_config_stable",
                not last_config or not current_config or current_config == last_config,
                {"current": current_config, "last": last_config},
            )
        )
    else:
        checks.append(
            _check("bootstrap", True, "state.json belum ada; jalankan retrain pertama")
        )

    reasons = [item["name"] for item in checks if not item["passed"]]
    return {
        "passed": not reasons,
        "checks": checks,
        "reasons": reasons,
        "evaluated_at": datetime.now(UTC).isoformat(),
        "last_run_id": (last_state or {}).get("run_id"),
        "thresholds": {
            "min_row_ratio": limits.min_row_ratio,
            "min_label_complete_rate": limits.min_label_complete_rate,
            "max_latest_lag_days": limits.max_latest_lag_days,
            "max_firms_lag_days": limits.max_firms_lag_days,
            "require_new_labels": limits.require_new_labels,
        },
    }
