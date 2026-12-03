"""Pembacaan konfigurasi YAML dengan validasi eksplisit (tanpa asumsi)."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date
from pathlib import Path
from typing import Any

import yaml

from src.shared.config import REPO_ROOT, Settings, get_settings


class ConfigError(ValueError):
    """Konfigurasi YAML tidak valid."""


def load_yaml(path: Path | str) -> dict[str, Any]:
    target = Path(path)
    if not target.is_file():
        raise ConfigError(f"File konfigurasi tidak ditemukan: {target}")
    with target.open(encoding="utf-8") as handle:
        payload = yaml.safe_load(handle)
    if not isinstance(payload, dict):
        raise ConfigError(f"Konfigurasi harus berupa mapping: {target}")
    return payload


@dataclass(frozen=True)
class City:
    """Titik representatif satu provinsi (ibu kota)."""

    name: str
    province: str
    lat: float
    lon: float
    capital: str | None = None

    @classmethod
    def from_dict(cls, payload: dict[str, Any]) -> City:
        try:
            return cls(
                name=str(payload["name"]).strip(),
                province=str(payload["province"]).strip(),
                lat=float(payload["lat"]),
                lon=float(payload["lon"]),
                capital=str(payload["capital"]).strip() if payload.get("capital") else None,
            )
        except (KeyError, TypeError, ValueError) as error:
            raise ConfigError(f"Entri provinsi tidak valid: {payload!r}") from error

    def as_dict(self) -> dict[str, Any]:
        return {
            "name": self.name,
            "province": self.province,
            "capital": self.capital,
            "lat": self.lat,
            "lon": self.lon,
        }


@dataclass(frozen=True)
class Batch:
    name: str
    start: date
    end: date
    slot: str

    @property
    def days(self) -> int:
        return (self.end - self.start).days + 1


@dataclass(frozen=True)
class BackfillConfig:
    slot: str
    start: date
    end: date
    timezone: str
    cities: tuple[City, ...]
    raw: dict[str, Any]
    batches: dict[str, Batch] = field(default_factory=dict)
    history_copy: bool = True

    @property
    def days(self) -> int:
        return (self.end - self.start).days + 1

    def source(self, name: str) -> dict[str, Any]:
        sources = self.raw.get("sources") or {}
        if name not in sources:
            raise ConfigError(f"Sumber '{name}' tidak ada di konfigurasi backfill")
        return sources[name]

    def batch(self, name: str) -> Batch:
        key = str(name)
        if key not in self.batches:
            available = ", ".join(sorted(self.batches))
            raise ConfigError(f"Batch '{key}' tidak ada. Tersedia: {available}")
        return self.batches[key]


def _parse_date(value: Any, label: str) -> date:
    try:
        return date.fromisoformat(str(value))
    except ValueError as error:
        raise ConfigError(f"{label} bukan tanggal ISO: {value!r}") from error


def load_backfill_config(path: Path | str | None = None) -> BackfillConfig:
    settings: Settings = get_settings()
    target = Path(path) if path is not None else settings.backfill_config
    if not target.is_absolute():
        target = REPO_ROOT / target

    payload = load_yaml(target)

    try:
        start = _parse_date(payload["start"], "start")
        end = _parse_date(payload["end"], "end")
        slot = str(payload["slot"]).strip()
        timezone = str(payload.get("timezone", "UTC"))
    except KeyError as error:
        raise ConfigError(f"Bagian atas konfigurasi backfill tidak lengkap: {error}") from error

    if end < start:
        raise ConfigError("'end' harus >= 'start'")
    if not slot:
        raise ConfigError("'slot' tidak boleh kosong")

    cities_payload = payload.get("cities")
    if not isinstance(cities_payload, list) or not cities_payload:
        raise ConfigError("'cities' harus berupa list dan tidak kosong")
    cities = tuple(City.from_dict(item) for item in cities_payload)

    names = [city.name for city in cities]
    if len(names) != len(set(names)):
        raise ConfigError("Nama provinsi duplikat di konfigurasi backfill")

    batches_payload = payload.get("batches") or {}
    if not isinstance(batches_payload, dict):
        raise ConfigError("'batches' harus berupa mapping nama -> {start,end,slot}")
    batches: dict[str, Batch] = {}
    for name, item in batches_payload.items():
        if not isinstance(item, dict):
            raise ConfigError(f"Batch '{name}' harus berupa mapping")
        batch_start = _parse_date(item["start"], f"batches.{name}.start")
        batch_end = _parse_date(item["end"], f"batches.{name}.end")
        if batch_end < batch_start:
            raise ConfigError(f"Batch '{name}': end < start")
        batch_slot = str(item.get("slot", "")).strip()
        if not batch_slot:
            raise ConfigError(f"Batch '{name}': slot kosong")
        batches[str(name)] = Batch(
            name=str(name), start=batch_start, end=batch_end, slot=batch_slot
        )

    return BackfillConfig(
        slot=slot,
        start=start,
        end=end,
        timezone=timezone,
        cities=cities,
        batches=batches,
        history_copy=bool(payload.get("history_copy", True)),
        raw=payload,
    )


# --------------------------------------------------------------------------- #
# Konfigurasi training
# --------------------------------------------------------------------------- #


@dataclass(frozen=True)
class SplitRange:
    start: date
    end: date

    @property
    def days(self) -> int:
        return (self.end - self.start).days + 1


@dataclass(frozen=True)
class SplitConfig:
    train: SplitRange
    valid: SplitRange
    test: SplitRange
    purge_days: int


@dataclass(frozen=True)
class TrainConfig:
    dataset: dict[str, Any]
    numeric_features: tuple[str, ...]
    categorical_features: tuple[str, ...]
    excluded: tuple[str, ...]
    split: SplitConfig
    model: dict[str, Any]
    evaluation: dict[str, Any]
    raw: dict[str, Any]


def _load_split(payload: dict[str, Any], purge_days: int) -> SplitConfig:
    ranges: dict[str, SplitRange] = {}
    for name in ("train", "valid", "test"):
        item = payload.get(name) or {}
        ranges[name] = SplitRange(
            start=_parse_date(item.get("start"), f"split.{name}.start"),
            end=_parse_date(item.get("end"), f"split.{name}.end"),
        )

    if not (
        ranges["train"].end < ranges["valid"].start <= ranges["valid"].end < ranges["test"].start
    ):
        raise ConfigError("Split harus berurutan: train < valid < test")
    if purge_days < 0:
        raise ConfigError("purge_days tidak boleh negatif")

    return SplitConfig(
        train=ranges["train"], valid=ranges["valid"], test=ranges["test"], purge_days=purge_days
    )


def load_train_config(path: Path | str | None = None) -> TrainConfig:
    target = Path(path) if path is not None else (REPO_ROOT / "configs" / "train.yaml")
    if not target.is_absolute():
        target = REPO_ROOT / target

    payload = load_yaml(target)

    dataset = payload.get("dataset") or {}
    if not dataset.get("target"):
        raise ConfigError("dataset.target wajib diisi")

    features = payload.get("features") or {}
    numeric = tuple(str(item) for item in (features.get("numeric") or []))
    categorical = tuple(str(item) for item in (features.get("categorical") or []))
    excluded = tuple(str(item) for item in (features.get("excluded") or []))

    if not numeric:
        raise ConfigError("features.numeric tidak boleh kosong")
    if set(numeric) & set(categorical):
        raise ConfigError("Fitur numerik dan kategorikal tidak boleh tumpang tindih")
    if dataset["target"] in numeric or dataset["target"] in categorical:
        raise ConfigError("Target tidak boleh menjadi fitur")
    if dataset["target"] not in excluded:
        raise ConfigError("Target harus tercantum di features.excluded")

    split_payload = payload.get("split") or {}
    split = _load_split(split_payload, int(split_payload.get("purge_days", 0)))

    model = payload.get("model") or {}
    if model.get("type") != "lightgbm":
        raise ConfigError("model.type harus 'lightgbm' pada tahap ini")

    return TrainConfig(
        dataset=dataset,
        numeric_features=numeric,
        categorical_features=categorical,
        excluded=excluded,
        split=split,
        model=model,
        evaluation=payload.get("evaluation") or {},
        raw=payload,
    )
