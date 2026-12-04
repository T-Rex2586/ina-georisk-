"""Kontrak skema bronze: urutan kolom, tipe, dan format serialisasi.

Skema diturunkan dari file bronze yang benar-benar ada di Azure
(`runs/2026/11/30/0600/...`), bukan dari asumsi atau dari repo ingest lama.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

import pandas as pd

Kind = Literal["string", "float", "int", "datetime"]


class ContractError(ValueError):
    """Data tidak sesuai kontrak bronze."""


@dataclass(frozen=True)
class Column:
    name: str
    kind: Kind
    required: bool = True
    # Format serialisasi CSV. None berarti dibiarkan apa adanya.
    fmt: str | None = None


@dataclass(frozen=True)
class SourceContract:
    name: str
    filename: str
    columns: tuple[Column, ...]
    history_prefix: str

    @property
    def column_names(self) -> tuple[str, ...]:
        return tuple(column.name for column in self.columns)


INGESTED_FMT = "%Y-%m-%dT%H:%M:%S.%f+00:00"
HOURLY_FMT = "%Y-%m-%dT%H:%M"
SCAR_FMT = "%Y-%m-%dT%H:%M:%S.%fZ"

AIR_QUALITY = SourceContract(
    name="air_quality",
    filename="latest_air_quality.csv",
    history_prefix="air_quality",
    columns=(
        Column("location", "string"),
        Column("province", "string"),
        Column("latitude", "float"),
        Column("longitude", "float"),
        Column("timestamp_utc", "datetime", fmt=HOURLY_FMT),
        Column("pm10", "float"),
        Column("pm2_5", "float"),
        Column("carbon_monoxide", "float"),
        Column("nitrogen_dioxide", "float"),
        Column("sulphur_dioxide", "float"),
        Column("ozone", "float"),
        Column("us_aqi", "int"),
        Column("ingested_at_utc", "datetime", fmt=INGESTED_FMT),
    ),
)

WEATHER = SourceContract(
    name="weather",
    filename="latest_weather.csv",
    history_prefix="weather",
    columns=(
        Column("location", "string"),
        Column("province", "string"),
        Column("latitude", "float"),
        Column("longitude", "float"),
        Column("timestamp_utc", "datetime", fmt=HOURLY_FMT),
        Column("temperature_2m", "float"),
        Column("relative_humidity_2m", "float"),
        Column("precipitation", "float"),
        Column("wind_speed_10m", "float"),
        Column("wind_direction_10m", "float"),
        Column("surface_pressure", "float"),
        Column("ingested_at_utc", "datetime", fmt=INGESTED_FMT),
    ),
)

FIRMS = SourceContract(
    name="firms",
    filename="latest_hotspots.csv",
    history_prefix="hotspots",
    columns=(
        Column("sensor", "string"),
        Column("latitude", "float"),
        Column("longitude", "float"),
        Column("brightness", "float"),
        Column("acq_date", "string"),
        Column("acq_time", "int"),
        Column("satellite", "string"),
        Column("instrument", "string"),
        # VIIRS memakai confidence kategorikal; biarkan nullable.
        Column("confidence", "int", required=False),
        Column("frp", "float", required=False),
        Column("daynight", "string", required=False),
        Column("ingested_at_utc", "datetime", fmt=INGESTED_FMT),
    ),
)

MCD_BURNED_SCAR = SourceContract(
    name="mcd_burned_scar",
    filename="latest_burned_scar.csv",
    history_prefix="burned_scar",
    columns=(
        Column("item_id", "string"),
        Column("collection", "string"),
        Column("platform", "string", required=False),
        Column("tile_horizontal", "int"),
        Column("tile_vertical", "int"),
        Column("tile_id", "string"),
        Column("start_datetime", "datetime", fmt=SCAR_FMT),
        Column("end_datetime", "datetime", fmt=SCAR_FMT),
        Column("created", "datetime", required=False, fmt=SCAR_FMT),
        Column("bbox_west", "float"),
        Column("bbox_south", "float"),
        Column("bbox_east", "float"),
        Column("bbox_north", "float"),
        Column("burn_date_href", "string", required=False),
        Column("burn_date_uncertainty_href", "string", required=False),
        Column("qa_href", "string", required=False),
        Column("first_day_href", "string", required=False),
        Column("last_day_href", "string", required=False),
        Column("hdf_href", "string", required=False),
        Column("ingested_at_utc", "datetime", fmt=INGESTED_FMT),
    ),
)

SOURCES: dict[str, SourceContract] = {
    contract.name: contract for contract in (AIR_QUALITY, WEATHER, FIRMS, MCD_BURNED_SCAR)
}


def get_contract(name: str) -> SourceContract:
    if name not in SOURCES:
        raise ContractError(f"Sumber tidak dikenal: {name}")
    return SOURCES[name]


def _coerce_datetime(series: pd.Series) -> pd.Series:
    converted = pd.to_datetime(series, errors="coerce", utc=True)
    invalid = series.notna() & converted.isna()
    if invalid.any():
        sample = series[invalid].head(3).tolist()
        raise ContractError(f"Nilai waktu tidak valid: {sample}")
    return converted


def validate_frame(
    frame: pd.DataFrame,
    source: str,
    *,
    allow_missing_ingested: bool = False,
) -> pd.DataFrame:
    """Validasi + normalisasi urutan kolom. Mengembalikan salinan baru."""
    contract = get_contract(source)
    expected = list(contract.column_names)

    if allow_missing_ingested and "ingested_at_utc" in expected:
        expected.remove("ingested_at_utc")

    missing = [name for name in expected if name not in frame.columns]
    if missing:
        raise ContractError(f"[{source}] kolom hilang: {missing}")

    extra = [name for name in frame.columns if name not in contract.column_names]
    if extra:
        raise ContractError(f"[{source}] kolom tidak dikenal: {extra}")

    result = frame.loc[:, expected].copy()

    for column in contract.columns:
        if column.name not in result.columns:
            continue
        series = result[column.name]

        if column.kind == "datetime":
            result[column.name] = _coerce_datetime(series)
        elif column.kind in {"float", "int"}:
            numeric = pd.to_numeric(series, errors="coerce")
            broken = series.notna() & numeric.isna()
            if broken.any():
                raise ContractError(f"[{source}] kolom {column.name} berisi nilai non-numerik")
            result[column.name] = numeric.astype("float64" if column.kind == "float" else "Int64")
        else:
            result[column.name] = series.astype("string")

        if column.required and result[column.name].isna().any():
            raise ContractError(f"[{source}] kolom wajib {column.name} berisi null")

    return result


def serialize_frame(frame: pd.DataFrame, source: str) -> pd.DataFrame:
    """Ubah frame tervalidasi menjadi string siap tulis CSV."""
    contract = get_contract(source)
    result = frame.copy()

    for column in contract.columns:
        if column.name not in result.columns or column.fmt is None:
            continue
        values = result[column.name]
        if column.kind == "datetime":
            result[column.name] = values.dt.strftime(column.fmt)
        else:
            result[column.name] = values.map(
                lambda value, fmt=column.fmt: "" if pd.isna(value) else format(value, fmt)
            )

    return result
