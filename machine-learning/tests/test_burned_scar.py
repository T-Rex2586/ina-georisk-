"""Pengujian fetcher metadata burned scar MCD64A1 (STAC)."""

from __future__ import annotations

from datetime import date
from pathlib import Path

from src.data.backfill import burned_scar
from src.data.backfill.contracts import validate_frame

FIXTURES = Path(__file__).parent / "fixtures"


class FakeResponse:
    def __init__(self, payload: object) -> None:
        self._payload = payload

    def json(self) -> object:
        return self._payload


def test_fetch_burned_scar_maps_assets(monkeypatch) -> None:
    import json

    payload = json.loads((FIXTURES / "stac_search.json").read_text(encoding="utf-8"))
    bodies: list[dict] = []

    def fake_post(session, url, json_body, timeout=60):  # noqa: ANN001
        bodies.append(json_body)
        return FakeResponse(payload)

    monkeypatch.setattr(burned_scar, "post_with_retry", fake_post)

    frame = burned_scar.fetch_burned_scar(
        date(2026, 9, 1), date(2026, 9, 30), "2026-12-01T08:00:00Z"
    )

    assert len(frame) == 2
    assert bodies[0]["collections"] == ["modis-64A1-061"]
    first = frame.iloc[0]
    assert first["tile_id"] == "h27v08"
    assert int(first["tile_horizontal"]) == 27
    assert int(first["tile_vertical"]) == 8
    assert first["burn_date_href"].endswith("_Burn_Date.tif")
    assert first["hdf_href"].endswith(".hdf")


def test_missing_asset_becomes_null(monkeypatch) -> None:
    import json

    payload = json.loads((FIXTURES / "stac_search.json").read_text(encoding="utf-8"))
    monkeypatch.setattr(burned_scar, "post_with_retry", lambda *a, **k: FakeResponse(payload))

    frame = burned_scar.fetch_burned_scar(
        date(2026, 9, 1), date(2026, 9, 30), "2026-12-01T08:00:00Z"
    )

    second = frame.iloc[1]
    assert second["burn_date_uncertainty_href"] is None
    assert second["qa_href"] is None


def test_scar_frame_matches_contract(monkeypatch) -> None:
    import json

    payload = json.loads((FIXTURES / "stac_search.json").read_text(encoding="utf-8"))
    monkeypatch.setattr(burned_scar, "post_with_retry", lambda *a, **k: FakeResponse(payload))

    frame = burned_scar.fetch_burned_scar(
        date(2026, 9, 1), date(2026, 9, 30), "2026-12-01T08:00:00Z"
    )
    validated = validate_frame(frame, "mcd_burned_scar")

    assert len(validated) == 2
    assert str(validated["start_datetime"].iloc[0].date()) == "2026-09-01"
