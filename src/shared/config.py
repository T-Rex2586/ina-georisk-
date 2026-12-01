"""Konfigurasi terpusat: satu sumber kebenaran untuk environment dan path."""

from __future__ import annotations

from datetime import date
from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

# Root repo = dua level di atas src/shared/config.py
REPO_ROOT = Path(__file__).resolve().parents[2]

_OPTIONAL_STRINGS = (
    "azure_subscription_id",
    "azure_tenant_id",
    "azure_resource_group",
    "azure_ml_workspace",
    "azure_ml_workspace_region",
    "azure_storage_account",
    "azure_keyvault_name",
    "target_column",
    "primary_metric",
)

_PATH_FIELDS = ("data_dir", "model_dir", "artifact_dir", "log_dir", "backfill_config")


class ConfigurationError(RuntimeError):
    """Dilempar ketika konfigurasi wajib belum tersedia."""


class Settings(BaseSettings):
    """Pengaturan proyek dari `.env` dan environment variable.

    Tidak ada secret yang di-log: `firms_map_key` bertipe `SecretStr`.
    """

    model_config = SettingsConfigDict(
        env_file=REPO_ROOT / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    # ------------------------------------------------------------------ Azure
    azure_subscription_id: str | None = None
    azure_tenant_id: str | None = None
    azure_resource_group: str | None = None
    azure_ml_workspace: str | None = None
    azure_ml_workspace_region: str | None = None

    # --------------------------------------------------------------- Storage
    azure_storage_account: str | None = None
    azure_storage_container: str = "gold"
    azure_bronze_container: str = "bronze"
    azure_silver_container: str = "silver"
    azure_gold_container: str = "gold"
    azure_data_prefix: str = "ml_karhutla_features/"
    azure_data_format: Literal["csv", "parquet"] = "parquet"
    azure_data_path_pattern: str = "year=*/month=*/*.parquet"
    azure_storage_auth_mode: Literal["azure_identity"] = "azure_identity"
    azure_keyvault_name: str | None = None

    # ----------------------------------------------------------- Local paths
    data_dir: Path = Path("data")
    model_dir: Path = Path("models")
    artifact_dir: Path = Path("artifacts")
    log_dir: Path = Path("logs")

    # ------------------------------------------------------------ Experiment
    mlflow_tracking_uri: str = "file:./mlruns"
    mlflow_experiment_name: str = "georisk-local"
    random_seed: int = 42

    # ------------------------------------------------------ Dataset/training
    time_column: str = "date"
    target_column: str | None = None
    split_strategy: Literal["time", "random"] = "time"
    test_size: float = Field(default=0.2, gt=0, lt=1)
    primary_metric: str | None = None

    # --------------------------------------------------------------- Backfill
    backfill_start_date: date = date(2026, 1, 1)
    backfill_end_date: date = date(2026, 11, 30)
    backfill_slot: str = "2026/01/01/0000"
    backfill_config: Path = Path("configs/backfill.yaml")

    # -------------------------------------------------------------- Deployment
    azure_model_name: str = "georisk-model"
    azure_endpoint_name: str = "georisk-endpoint"
    azure_deployment_name: str = "blue"
    azure_inference_env_name: str = "georisk-inference-env"
    azure_compute_name: str = "georisk-cluster"
    azure_compute_size: str = "Standard_DS3_v2"
    azure_compute_min_instances: int = 0
    azure_compute_max_instances: int = 2
    azure_compute_idle_seconds: int = 1800

    # ------------------------------------------------------------- Guardrails
    safety_require_confirmation: bool = True

    # ---------------------------------------------------------------- Secrets
    firms_map_key: SecretStr | None = None

    # ------------------------------------------------------------- Validators
    @field_validator(*_OPTIONAL_STRINGS, mode="before")
    @classmethod
    def _blank_string_to_none(cls, value: object) -> object:
        if isinstance(value, str) and not value.strip():
            return None
        return value

    @field_validator("firms_map_key", mode="before")
    @classmethod
    def _blank_secret_to_none(cls, value: object) -> object:
        if isinstance(value, SecretStr):
            return value
        if isinstance(value, str) and not value.strip():
            return None
        return value

    @field_validator(*_PATH_FIELDS, mode="after")
    @classmethod
    def _resolve_path(cls, value: Path) -> Path:
        return value if value.is_absolute() else (REPO_ROOT / value).resolve()

    @model_validator(mode="after")
    def _check_backfill_range(self) -> Settings:
        if self.backfill_end_date < self.backfill_start_date:
            raise ValueError("BACKFILL_END_DATE harus >= BACKFILL_START_DATE")
        return self

    # ---------------------------------------------------------------- Helpers
    @property
    def raw_dir(self) -> Path:
        return self.data_dir / "raw"

    @property
    def interim_dir(self) -> Path:
        return self.data_dir / "interim"

    @property
    def processed_dir(self) -> Path:
        return self.data_dir / "processed"

    @property
    def has_firms_key(self) -> bool:
        return self.firms_map_key is not None

    def ensure_local_dirs(self) -> None:
        for path in (
            self.data_dir,
            self.raw_dir,
            self.interim_dir,
            self.processed_dir,
            self.model_dir,
            self.artifact_dir,
            self.log_dir,
        ):
            path.mkdir(parents=True, exist_ok=True)

    def require_azure(self) -> None:
        """Pastikan identifier Azure wajib sudah diisi sebelum operasi cloud."""
        missing = [
            name
            for name, value in (
                ("AZURE_SUBSCRIPTION_ID", self.azure_subscription_id),
                ("AZURE_RESOURCE_GROUP", self.azure_resource_group),
                ("AZURE_STORAGE_ACCOUNT", self.azure_storage_account),
            )
            if not value
        ]
        if missing:
            raise ConfigurationError("Konfigurasi Azure belum lengkap: " + ", ".join(missing))

    def redacted(self) -> dict[str, object]:
        """Ringkasan aman untuk log (tanpa secret)."""
        return {
            "azure_subscription_id": self.azure_subscription_id,
            "azure_resource_group": self.azure_resource_group,
            "azure_ml_workspace": self.azure_ml_workspace,
            "azure_storage_account": self.azure_storage_account,
            "azure_data_format": self.azure_data_format,
            "backfill_start_date": self.backfill_start_date.isoformat(),
            "backfill_end_date": self.backfill_end_date.isoformat(),
            "backfill_slot": self.backfill_slot,
            "firms_map_key": "***" if self.has_firms_key else None,
            "random_seed": self.random_seed,
        }


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Settings di-cache agar `.env` hanya dibaca sekali per proses."""
    return Settings()


def reset_settings_cache() -> None:
    """Dipakai pengujian untuk memuat ulang environment."""
    get_settings.cache_clear()
