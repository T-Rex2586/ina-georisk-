"""Pengujian parser, rencana cakupan sensor, dan penarikan hotspot FIRMS."""

from __future__ import annotations

from datetime import date
from pathlib import Path

from src.data.backfill import firms

FIXTURES = Path(__file__).parent / "fixtures"


class FakeResponse:
    def __init__(self, text: str) -> None:
        self.text = text


def test_parse_hotspots_sample() -> None:
    text = (FIXTURES / "firms_sample.csv").read_text(encoding="utf-8")

    frame = firms.parse_hotspots_csv(text, "MODIS_SP")

    assert len(frame) == 3
    assert list(frame.columns) == list(firms.HOTSPOT_COLUMNS)
    assert frame["confidence"].iloc[0] == 66
    assert frame["acq_date"].iloc[0] == "2026-01-02"
    assert frame["sensor"].iloc[0] == "MODIS_SP"


def test_parse_hotspots_empty_file() -> None:
    text = (FIXTURES / "firms_empty.csv").read_text(encoding="utf-8")

    frame = firms.parse_hotspots_csv(text, "MODIS_SP")

    assert frame.empty
    assert list(frame.columns) == list(firms.HOTSPOT_COLUMNS)


def test_parse_viirs_maps_bright_ti4_and_null_confidence() -> None:
    text = (FIXTURES / "firms_viirs_sample.csv").read_text(encoding="utf-8")

    frame = firms.parse_hotspots_csv(text, "VIIRS_NOAA21_NRT")

    assert len(frame) == 2
    assert frame["brightness"].iloc[0] == 325.26
    assert frame["confidence"].isna().all()
    assert frame["satellite"].iloc[0] == "N21"


def test_parse_availability_range_format() -> None:
    text = (FIXTURES / "firms_availability_modis_sp.csv").read_text(encoding="utf-8")

    spans = firms.parse_availability(text, "MODIS_SP")

    assert len(spans) == 1
    assert spans[0].sensor == "MODIS_SP"
    assert spans[0].start == date(2000, 11, 1)
    assert spans[0].end == date(2026, 8, 31)


def test_parse_availability_per_date_format_merges_days() -> None:
    text = (FIXTURES / "firms_availability.csv").read_text(encoding="utf-8")

    spans = firms.parse_availability(text, "MODIS_SP")

    assert len(spans) == 1
    assert spans[0].start == date(2026, 1, 1)
    assert spans[0].end == date(2026, 1, 5)


def test_plan_coverage_combines_sp_and_nrt() -> None:
    sp = firms.parse_availability(
        (FIXTURES / "firms_availability_modis_sp.csv").read_text(encoding="utf-8"), "MODIS_SP"
    )
    nrt = firms.parse_availability(
        (FIXTURES / "firms_availability_modis_nrt.csv").read_text(encoding="utf-8"), "MODIS_NRT"
    )

    plan = firms.plan_coverage([*sp, *nrt], date(2026, 1, 1), date(2026, 11, 30))

    assert [segment.sensor for segment in plan.segments] == ["MODIS_SP", "MODIS_NRT"]
    assert plan.segments[0].start == date(2026, 1, 1)
    assert plan.segments[0].end == date(2026, 8, 31)
    assert plan.segments[1].start == date(2026, 9, 1)
    assert plan.segments[1].end == date(2026, 11, 30)
    assert plan.gaps == ()
    assert plan.coverage == 1.0
    assert plan.exact is True


def test_plan_coverage_reports_gap() -> None:
    spans = [firms.AvailabilitySpan("MODIS_SP", date(2026, 1, 1), date(2026, 10, 31))]

    plan = firms.plan_coverage(spans, date(2026, 1, 1), date(2026, 11, 30))

    assert plan.segments[0].end == date(2026, 10, 31)
    assert plan.gaps == ((date(2026, 11, 1), date(2026, 11, 30)),)
    assert plan.coverage < 1.0
    assert plan.exact is False


def test_plan_coverage_prefers_longest_overlap() -> None:
    spans = [
        firms.AvailabilitySpan("A", date(2026, 1, 1), date(2026, 3, 31)),
        firms.AvailabilitySpan("B", date(2026, 1, 1), date(2026, 6, 30)),
        firms.AvailabilitySpan("C", date(2026, 7, 1), date(2026, 12, 31)),
    ]

    plan = firms.plan_coverage(spans, date(2026, 1, 1), date(2026, 12, 31))

    assert [segment.sensor for segment in plan.segments] == ["B", "C"]
    assert plan.gaps == ()


def test_plan_coverage_tie_breaks_by_preference() -> None:
    spans = [
        firms.AvailabilitySpan("MODIS_SP", date(2000, 11, 1), date(2026, 8, 31)),
        firms.AvailabilitySpan("VIIRS_NOAA21_NRT", date(2024, 1, 17), date(2026, 11, 30)),
    ]
    preference = ("VIIRS_NOAA21_NRT", "MODIS_SP")

    short = firms.plan_coverage(spans, date(2026, 1, 1), date(2026, 1, 5), preference=preference)
    full = firms.plan_coverage(spans, date(2026, 1, 1), date(2026, 11, 30), preference=preference)

    # Rentang pendek: semua kandidat terpotong sama -> prioritas menang.
    assert short.segments[0].sensor == "VIIRS_NOAA21_NRT"
    # Rentang penuh: hanya NOAA-21 yang menutup sampai akhir.
    assert [segment.sensor for segment in full.segments] == ["VIIRS_NOAA21_NRT"]


def test_fetch_hotspots_dedupes_windows(monkeypatch) -> None:
    text = (FIXTURES / "firms_sample.csv").read_text(encoding="utf-8")
    calls: list[str] = []

    def fake_get(session, url, params=None, timeout=60):  # noqa: ANN001
        calls.append(url)
        return FakeResponse(text)

    monkeypatch.setattr(firms, "get_with_retry", fake_get)

    frame = firms.fetch_hotspots(
        "MODIS_SP",
        "94.5,-11.1,141.1,6.1",
        date(2026, 1, 2),
        date(2026, 1, 7),
        map_key="dummy-key",
        ingested_at="2026-12-01T08:00:00Z",
        pause_seconds=0,
    )

    assert len(calls) == 2
    assert len(frame) == 3
    assert frame["ingested_at_utc"].notna().all()
    assert not any("dummy-key" in str(column) for column in frame.columns)


def test_combine_hotspots_merges_segments() -> None:
    left = firms.parse_hotspots_csv(
        (FIXTURES / "firms_sample.csv").read_text(encoding="utf-8"), "MODIS_SP"
    )
    right = firms.parse_hotspots_csv(
        (FIXTURES / "firms_sample.csv").read_text(encoding="utf-8"), "MODIS_NRT"
    )

    combined = firms.combine_hotspots([left, right], "2026-12-01T08:00:00Z")

    # Titik dan waktu sama, sensor beda -> tetap dua baris (bukan duplikat).
    assert len(combined) == 6
    assert set(combined["sensor"]) == {"MODIS_SP", "MODIS_NRT"}
