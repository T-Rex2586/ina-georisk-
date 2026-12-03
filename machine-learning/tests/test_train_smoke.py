"""Smoke test: pipeline training end-to-end pada data sintetis."""

from __future__ import annotations

from pathlib import Path

import pandas as pd
import yaml

from src.shared.config import Settings
from src.training.train import train


def _frame() -> pd.DataFrame:
    dates = pd.date_range("2023-01-01", "2023-04-30", freq="D")
    rows = []
    for province, offset in (("Aceh", 0), ("Bali", 1)):
        for index, day in enumerate(dates):
            rows.append(
                {
                    "location": province,
                    "province": province,
                    "date": day,
                    "hotspot_count_50km": (index + offset) % 4,
                    "temp_mean": 25.0 + (index % 5),
                    "target_hotspot_count_next_day": float((index + 1) % 3),
                    "target_fire_risk_next_day": float((index + 1) % 2),
                    "year": day.year,
                    "month": day.month,
                }
            )
    return pd.DataFrame(rows)


def _config(path: Path) -> Path:
    payload = {
        "dataset": {
            "table": "ml_test",
            "time_column": "date",
            "entity_column": "location",
            "target": "target_fire_risk_next_day",
            "secondary_target": "target_hotspot_count_next_day",
        },
        "features": {
            "numeric": ["hotspot_count_50km", "temp_mean"],
            "categorical": ["province"],
            "excluded": [
                "date",
                "location",
                "mcd_latest_tile_date",
                "target_hotspot_count_next_day",
                "target_fire_risk_next_day",
            ],
        },
        "split": {
            "train": {"start": "2023-01-01", "end": "2023-02-28"},
            "valid": {"start": "2023-03-01", "end": "2023-03-31"},
            "test": {"start": "2023-04-01", "end": "2023-04-30"},
            "purge_days": 1,
        },
        "model": {
            "type": "lightgbm",
            "params": {
                "objective": "binary",
                "metric": "average_precision",
                "learning_rate": 0.1,
                "n_estimators": 20,
                "num_leaves": 7,
                "min_child_samples": 5,
                "feature_fraction": 0.9,
                "random_state": 42,
                "deterministic": True,
                "n_jobs": 1,
                "verbose": -1,
            },
            "early_stopping_rounds": 5,
            "tuning": {},
        },
        "evaluation": {"primary_metric": "pr_auc"},
    }
    path.write_text(yaml.safe_dump(payload), encoding="utf-8")
    return path


def test_training_smoke(tmp_path: Path) -> None:
    gold = tmp_path / "gold" / "ml_test"
    gold.mkdir(parents=True)
    _frame().to_parquet(gold / "data.parquet", index=False)

    config = _config(tmp_path / "train.yaml")
    settings = Settings(
        _env_file=None,
        artifact_dir=tmp_path / "artifacts",
        log_dir=tmp_path / "logs",
        data_dir=tmp_path / "data",
        model_dir=tmp_path / "models",
        mlflow_tracking_uri=f"file:{tmp_path / 'mlruns'}",
        mlflow_experiment_name="smoke",
    )

    result = train(
        config_path=config,
        gold_dir=gold,
        output_dir=tmp_path / "models",
        settings=settings,
    )

    run_dir = Path(result["run_dir"])
    assert (run_dir / "model.pkl").is_file()
    assert (run_dir / "preprocessor.pkl").is_file()
    assert (run_dir / "metrics.json").is_file()
    assert "lgbm" in result["metrics"]
    assert 0.0 <= result["metrics"]["lgbm"]["test"]["pr_auc"] <= 1.0
    assert result["metadata"]["threshold"] >= 0.0
