"""Pengujian fetcher Open-Meteo dengan respons tersimpan (tanpa jaringan)."""

from __future__ import annotations

import json
from datetime import date
from pathlib import Path

from src.data.backfill import openmeteo
from src.shared.configs import City

FIXTURES = Path(__file__).parent / "fixtures"
STAMP = "2026-12-01T08:00:00Z"

CITIES = (
    City(name="Pekanbaru", province="Riau", lat=0.51, lon=101.45),
    City(name="Jakarta", province="DKI Jakarta", lat=-6.21, lon=106.85),
)


class FakeResponse:
    def __init__(self, payload: object) -> None:
        self._payload = payload

    def json(self) -> object:
        return self._payload


def _patch(monkeypatch, fixture: str) -> list[dict]:
    payload = json.loads((FIXTURES / fixture).read_text(encoding="utf-8"))
    calls: list[dict] = []

    def fake_get(session, url, params=None, timeout=60):  # noqa: ANN001
        calls.append({"url": url, "params": params})
        return FakeResponse(payload)

    monkeypatch.setattr(openmeteo, "get_with_retry", fake_get)
    return calls


def test_fetch_air_quality_maps_two_cities(monkeypatch) -> None:
    calls = _patch(monkeypatch, "openmeteo_aq_2cities.json")

    frame = openmeteo.fetch_air_quality(CITIES, date(2026, 1, 2), date(2026, 1, 2), STAMP)

    assert len(frame) == 6
    assert frame["location"].nunique() == 2
    # Koordinat yang disimpan adalah koordinat respons API, bukan request.
    assert frame.loc[frame["location"] == "Pekanbaru", "latitude"].iloc[0] == 0.5
    assert frame.loc[frame["location"] == "Jakarta", "longitude"].iloc[0] == 106.80002
    assert calls[0]["params"]["timezone"] == "UTC"
    assert calls[0]["params"]["hourly"].startswith("pm10,pm2_5")


def test_fetch_weather_maps_six_variables(monkeypatch) -> None:
    _patch(monkeypatch, "openmeteo_weather_2cities.json")

    frame = openmeteo.fetch_weather_archive(CITIES, date(2026, 1, 2), date(2026, 1, 2), STAMP)

    assert len(frame) == 6
    assert frame["surface_pressure"].notna().all()
    assert frame["timestamp_utc"].dt.tz is not None


def test_month_chunks_split_by_calendar_month() -> None:
    chunks = openmeteo.month_chunks(date(2026, 1, 15), date(2026, 3, 2))

    assert chunks == [
        (date(2026, 1, 15), date(2026, 1, 31)),
        (date(2026, 2, 1), date(2026, 2, 28)),
        (date(2026, 3, 1), date(2026, 3, 2)),
    ]


def test_month_chunks_handle_december() -> None:
    chunks = openmeteo.month_chunks(date(2026, 12, 5), date(2026, 12, 6))

    assert chunks == [(date(2026, 12, 5), date(2026, 12, 6))]
