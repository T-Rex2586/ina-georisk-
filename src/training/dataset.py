"""Muat gold dan bagi menjadi train/valid/test berbasis tanggal dengan purge."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from pathlib import Path

import pandas as pd

from src.shared.configs import SplitConfig, TrainConfig


@dataclass(frozen=True)
class DatasetSplit:
    train: pd.DataFrame
    valid: pd.DataFrame
    test: pd.DataFrame

    def summary(self) -> dict[str, dict]:
        return {
            name: {
                "rows": int(len(frame)),
                "start": str(frame["date"].min().date()),
                "end": str(frame["date"].max().date()),
                "positives": int(frame["target_fire_risk_next_day"].sum()),
            }
            for name, frame in (
                ("train", self.train),
                ("valid", self.valid),
                ("test", self.test),
            )
        }


def load_gold(gold_dir: Path) -> pd.DataFrame:
    files = sorted(Path(gold_dir).rglob("*.parquet"))
    if not files:
        raise FileNotFoundError(f"Tidak ada parquet di {gold_dir}")
    frame = pd.concat(
        [pd.read_parquet(path, engine="pyarrow") for path in files], ignore_index=True
    )
    frame["date"] = pd.to_datetime(frame["date"]).dt.normalize()
    # Kolom partisi tidak tersimpan di dalam file Parquet; turunkan ulang dari tanggal.
    if "year" not in frame.columns:
        frame["year"] = frame["date"].dt.year
    if "month" not in frame.columns:
        frame["month"] = frame["date"].dt.month
    frame = frame.dropna(subset=["target_fire_risk_next_day"])
    return frame.sort_values(["location", "date"]).reset_index(drop=True)


def _window(frame: pd.DataFrame, start: date, end: date, purge_days: int) -> pd.DataFrame:
    left = pd.Timestamp(start)
    right = pd.Timestamp(end) - pd.Timedelta(days=purge_days)
    return frame[(frame["date"] >= left) & (frame["date"] <= right)].copy()


def temporal_split(frame: pd.DataFrame, config: SplitConfig) -> DatasetSplit:
    """Split kronologis dengan purge di akhir train dan valid.

    `purge_days` membuang hari terakhir tiap split karena targetnya berasal dari
    periode berikutnya (target = besok).
    """
    train = _window(frame, config.train.start, config.train.end, config.purge_days)
    valid = _window(frame, config.valid.start, config.valid.end, config.purge_days)
    test = _window(frame, config.test.start, config.test.end, 0)

    if train.empty or valid.empty or test.empty:
        raise ValueError("Salah satu split kosong; periksa rentang tanggal")

    if train["date"].max() >= valid["date"].min():
        raise ValueError("Train dan valid tumpang tindih setelah purge")
    if valid["date"].max() >= test["date"].min():
        raise ValueError("Valid dan test tumpang tindih setelah purge")

    return DatasetSplit(train=train, valid=valid, test=test)


def select_features(frame: pd.DataFrame, config: TrainConfig) -> pd.DataFrame:
    """Ambil hanya kolom fitur yang diizinkan (tanpa target, tanpa tanggal)."""
    allowed = list(config.numeric_features) + list(config.categorical_features)
    missing = [column for column in allowed if column not in frame.columns]
    if missing:
        raise ValueError(f"Fitur tidak ditemukan di gold: {missing}")
    leaking = [column for column in allowed if column in config.excluded]
    if leaking:
        raise ValueError(f"Fitur terlarang ikut masuk: {leaking}")
    return frame.loc[:, allowed]
