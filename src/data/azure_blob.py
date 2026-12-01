"""Klien Azure Blob untuk upload bronze.

Dipisahkan dari fetcher supaya seluruh operasi tulis cloud terkumpul di satu tempat
dan selalu melewati guard: `require_azure()` + verifikasi subscription + `confirm`.
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass
from pathlib import Path

from src.shared.config import Settings


class AzureTargetError(RuntimeError):
    """Target Azure tidak sesuai atau izin belum dikonfirmasi."""


@dataclass(frozen=True)
class UploadResult:
    uploaded: tuple[str, ...]
    skipped: tuple[str, ...]

    @property
    def total(self) -> int:
        return len(self.uploaded) + len(self.skipped)


def get_credential():
    """DefaultAzureCredential: memakai login `az`, tanpa key/SAS."""
    from azure.identity import DefaultAzureCredential

    return DefaultAzureCredential(exclude_interactive_browser_credential=False)


def assert_active_subscription(settings: Settings) -> None:
    """Pastikan subscription di `.env` benar-benar terlihat oleh identitas aktif."""
    from azure.mgmt.resource import SubscriptionClient

    settings.require_azure()
    client = SubscriptionClient(get_credential())
    visible = [item.subscription_id for item in client.subscriptions.list()]
    expected = settings.azure_subscription_id
    if expected not in visible:
        raise AzureTargetError(
            "Subscription di .env tidak terlihat oleh login aktif. "
            f"diharapkan={expected}, tersedia={visible}. Jalankan `az login` akun yang benar."
        )


def blob_service(settings: Settings):
    from azure.storage.blob import BlobServiceClient

    settings.require_azure()
    assert settings.azure_storage_account is not None
    account_url = f"https://{settings.azure_storage_account}.blob.core.windows.net"
    return BlobServiceClient(
        account_url=account_url,
        credential=get_credential(),
        max_single_put_size=4 * 1024 * 1024,
        max_block_size=8 * 1024 * 1024,
    )


def upload_files(
    settings: Settings,
    plan: Iterable[tuple[Path, str]],
    container: str,
    *,
    confirm: bool,
    overwrite: bool = False,
    dry_run: bool = False,
) -> UploadResult:
    """Unggah file sesuai rencana. Menolak jalan tanpa `confirm` atau target salah."""
    if not confirm:
        raise AzureTargetError("Upload butuh --confirm (operasi tulis ke Azure)")
    if dry_run:
        names = tuple(blob for _, blob in plan)
        return UploadResult(uploaded=(), skipped=names)

    settings.require_azure()
    assert_active_subscription(settings)
    service = blob_service(settings)
    container_client = service.get_container_client(container)

    uploaded: list[str] = []
    skipped: list[str] = []
    for local_path, blob_name in plan:
        blob = container_client.get_blob_client(blob_name)
        if blob.exists() and not overwrite:
            skipped.append(blob_name)
            continue
        with Path(local_path).open("rb") as handle:
            blob.upload_blob(handle, overwrite=overwrite)
        uploaded.append(blob_name)

    return UploadResult(uploaded=tuple(uploaded), skipped=tuple(skipped))
