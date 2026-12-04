"""Setup logging dengan redaksi nilai sensitif."""

from __future__ import annotations

import logging
import sys
from collections.abc import Iterable, Sequence
from pathlib import Path

LOG_FORMAT = "%(asctime)s | %(levelname)-7s | %(name)s | %(message)s"
DATE_FORMAT = "%Y-%m-%d %H:%M:%S"


class SecretRedactionFilter(logging.Filter):
    """Ganti nilai sensitif yang tidak sengaja ikut ter-format ke `***`."""

    def __init__(self, secrets: Iterable[str] = ()) -> None:
        super().__init__()
        self._secrets = sorted({s for s in secrets if s and len(s) >= 4}, key=len, reverse=True)

    def filter(self, record: logging.LogRecord) -> bool:
        if not self._secrets:
            return True
        message = record.getMessage()
        redacted = message
        for secret in self._secrets:
            redacted = redacted.replace(secret, "***")
        if redacted != message:
            record.msg = redacted
            record.args = ()
        return True


def configure_logging(
    level: str | int = "INFO",
    log_file: Path | None = None,
    secrets: Sequence[str] = (),
) -> logging.Logger:
    """Konfigurasi root logger, idempoten.

    `secrets` diisi nilai sensitif (mis. FIRMS key) agar tidak muncul di log.
    """
    root = logging.getLogger()
    root.setLevel(level if isinstance(level, int) else level.upper())

    if not any(isinstance(h, logging.StreamHandler) for h in root.handlers):
        stream = logging.StreamHandler(sys.stdout)
        stream.setFormatter(logging.Formatter(LOG_FORMAT, DATE_FORMAT))
        root.addHandler(stream)

    if log_file is not None:
        log_file = Path(log_file)
        log_file.parent.mkdir(parents=True, exist_ok=True)
        if not any(
            isinstance(h, logging.FileHandler) and getattr(h, "baseFilename", None) == str(log_file)
            for h in root.handlers
        ):
            file_handler = logging.FileHandler(log_file, encoding="utf-8")
            file_handler.setFormatter(logging.Formatter(LOG_FORMAT, DATE_FORMAT))
            root.addHandler(file_handler)

    if secrets:
        redaction = SecretRedactionFilter(secrets)
        for handler in root.handlers:
            handler.addFilter(redaction)

    return root
