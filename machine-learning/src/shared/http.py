"""Klien HTTP bersama untuk fetcher backfill."""

from __future__ import annotations

import time
from typing import Any

import requests

USER_AGENT = "georisk-backfill/0.1 (+https://github.com/rrrambatsigma/machinr-learning-georisk)"

RETRY_STATUS = {429, 500, 502, 503, 504}


def build_session(user_agent: str = USER_AGENT) -> requests.Session:
    session = requests.Session()
    session.headers.update({"User-Agent": user_agent, "Accept": "application/json, text/csv, */*"})
    return session


def get_with_retry(
    session: requests.Session,
    url: str,
    *,
    params: dict[str, Any] | None = None,
    timeout: int = 60,
    retries: int = 4,
    backoff: float = 1.5,
) -> requests.Response:
    """GET dengan retry untuk 429/5xx. URL tidak pernah dicatat di pesan error."""
    last_error: Exception | None = None
    for attempt in range(retries):
        try:
            response = session.get(url, params=params, timeout=timeout)
        except requests.RequestException as error:
            last_error = error
        else:
            if response.status_code < 400:
                return response
            if response.status_code not in RETRY_STATUS:
                response.raise_for_status()
            last_error = requests.HTTPError(f"HTTP {response.status_code}")
        if attempt < retries - 1:
            time.sleep(backoff**attempt)
    raise RuntimeError(f"Permintaan gagal setelah {retries} percobaan: {last_error}")


def post_with_retry(
    session: requests.Session,
    url: str,
    *,
    json_body: dict[str, Any],
    timeout: int = 60,
    retries: int = 4,
    backoff: float = 1.5,
) -> requests.Response:
    last_error: Exception | None = None
    for attempt in range(retries):
        try:
            response = session.post(url, json=json_body, timeout=timeout)
        except requests.RequestException as error:
            last_error = error
        else:
            if response.status_code < 400:
                return response
            if response.status_code not in RETRY_STATUS:
                response.raise_for_status()
            last_error = requests.HTTPError(f"HTTP {response.status_code}")
        if attempt < retries - 1:
            time.sleep(backoff**attempt)
    raise RuntimeError(f"Permintaan gagal setelah {retries} percobaan: {last_error}")
