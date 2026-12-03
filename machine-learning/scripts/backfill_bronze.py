"""CLI backfill histori ke container bronze.

Contoh:
    python -m scripts.backfill_bronze --preflight
    python -m scripts.backfill_bronze --dry-run --start 2026-01-02 --end 2026-01-05
    python -m scripts.backfill_bronze --dry-run
    python -m scripts.backfill_bronze --upload --confirm
"""

from __future__ import annotations

import argparse
import logging
import sys
from dataclasses import replace
from datetime import date, datetime, timedelta

import pandas as pd

from src.data.azure_blob import AzureTargetError, upload_files
from src.data.backfill import burned_scar, firms, openmeteo, writer
from src.shared.config import ConfigurationError, Settings, get_settings
from src.shared.configs import BackfillConfig, ConfigError, load_backfill_config
from src.shared.io import utc_now_iso, write_json
from src.shared.logging import configure_logging

LOGGER = logging.getLogger("backfill")
ALL_SOURCES = ("air_quality", "weather", "firms", "mcd_burned_scar")


def _parse_date(value: str) -> date:
    try:
        return date.fromisoformat(value)
    except ValueError as error:
        raise argparse.ArgumentTypeError(f"Tanggal tidak valid: {value}") from error


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Backfill histori ke bronze Azure")
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--preflight", action="store_true", help="cek ketersediaan sumber")
    mode.add_argument("--dry-run", action="store_true", help="bangun file lokal tanpa upload")
    mode.add_argument("--upload", action="store_true", help="unggah slot lokal ke Azure")

    parser.add_argument("--start", type=_parse_date, default=None)
    parser.add_argument("--end", type=_parse_date, default=None)
    parser.add_argument("--slot", default=None)
    parser.add_argument("--batch", default=None, help="nama batch dari config (mis. 2026)")
    parser.add_argument("--sources", default=",".join(ALL_SOURCES))
    parser.add_argument("--limit-days", type=int, default=None)
    parser.add_argument("--confirm", action="store_true", help="wajib untuk --upload")
    parser.add_argument("--resume", action="store_true", help="pakai generated_at manifest lama")
    parser.add_argument(
        "--history-copy",
        action=argparse.BooleanOptionalAction,
        default=None,
        help="salin latest_* ke history/ (default mengikuti config)",
    )
    parser.add_argument(
        "--merge",
        action="store_true",
        help="pertahankan entri manifest sumber lain saat rebuild sebagian",
    )
    parser.add_argument("--log-level", default="INFO")
    return parser


def _resolve_config(args: argparse.Namespace) -> BackfillConfig:
    config = load_backfill_config()
    start = config.start
    end = config.end
    slot = config.slot

    batch_name = getattr(args, "batch", None)
    if batch_name:
        batch = config.batch(batch_name)
        start, end, slot = batch.start, batch.end, batch.slot

    if args.start or args.end or args.slot:
        start = args.start or start
        end = args.end or end
        slot = args.slot or slot

    if args.limit_days is not None:
        if args.limit_days < 1:
            raise ConfigError("--limit-days harus >= 1")
        end = start + timedelta(days=args.limit_days - 1)
    return replace(config, start=start, end=end, slot=slot)


def _selected_sources(raw: str) -> list[str]:
    names = [item.strip() for item in raw.split(",") if item.strip()]
    unknown = [name for name in names if name not in ALL_SOURCES]
    if unknown:
        raise ConfigError(f"Sumber tidak dikenal: {unknown}")
    return names


def _fetch_air_quality(config: BackfillConfig, stamp: pd.Timestamp) -> pd.DataFrame:
    return openmeteo.fetch_air_quality(
        config.cities,
        config.start,
        config.end,
        stamp,
        url=(config.raw.get("openmeteo") or {}).get("air_quality_url", openmeteo.AIR_QUALITY_URL),
    )


def _fetch_weather(config: BackfillConfig, stamp: pd.Timestamp) -> pd.DataFrame:
    openmeteo_cfg = config.raw.get("openmeteo") or {}
    archive_url = openmeteo_cfg.get("weather_archive_url", openmeteo.WEATHER_ARCHIVE_URL)
    forecast_url = openmeteo_cfg.get("weather_forecast_url", openmeteo.WEATHER_FORECAST_URL)

    today = date.today()
    # ERA5T punya jeda beberapa minggu. Data setelah cutoff diambil dari endpoint
    # forecast (past_days), yang juga dipakai pipeline live.
    archive_end = min(config.end, today - timedelta(days=20))
    frames: list[pd.DataFrame] = []
    if archive_end >= config.start:
        frames.append(
            openmeteo.fetch_weather_archive(
                config.cities, config.start, archive_end, stamp, url=archive_url
            )
        )
    if config.end > archive_end:
        recent_start = max(config.start, archive_end + timedelta(days=1))
        LOGGER.info("Cuaca hari terakhir via forecast: %s .. %s", recent_start, config.end)
        frames.append(
            openmeteo.fetch_weather_recent(
                config.cities, recent_start, config.end, stamp, url=forecast_url
            )
        )
    return pd.concat(frames, ignore_index=True) if frames else pd.DataFrame()


def _fetch_firms(config: BackfillConfig, settings: Settings, stamp: pd.Timestamp) -> pd.DataFrame:
    if settings.firms_map_key is None:
        raise ConfigurationError("FIRMS_MAP_KEY belum diisi di .env")
    map_key = settings.firms_map_key.get_secret_value()
    firms_cfg = config.raw.get("firms") or {}
    candidates = tuple(firms_cfg.get("sensors") or firms.DEFAULT_SENSORS)

    plan = firms.build_coverage_plan(
        config.start, config.end, map_key=map_key, candidates=candidates
    )
    if not plan.segments:
        raise ConfigurationError("Tidak ada sensor FIRMS yang dapat dipakai")
    for segment in plan.segments:
        LOGGER.info(
            "FIRMS segmen: %s %s .. %s (%d hari)",
            segment.sensor,
            segment.start,
            segment.end,
            segment.days,
        )
    if plan.gaps:
        LOGGER.warning(
            "FIRMS kekurangan %d hari: %s .. %s",
            sum((end - start).days + 1 for start, end in plan.gaps),
            plan.gaps[0][0],
            plan.gaps[-1][1],
        )

    bbox = str(firms_cfg.get("bbox", "94.5,-11.1,141.1,6.1"))
    window_days = int(firms_cfg.get("window_days", 5))
    frames = [
        firms.fetch_hotspots(
            segment.sensor,
            bbox,
            segment.start,
            segment.end,
            map_key=map_key,
            ingested_at=stamp,
            window_days=window_days,
        )
        for segment in plan.segments
    ]
    return firms.combine_hotspots(frames, stamp)


def _fetch_scar(config: BackfillConfig, stamp: pd.Timestamp) -> pd.DataFrame:
    scar_cfg = config.raw.get("burned_scar") or {}
    bbox = tuple(
        float(value) for value in str(scar_cfg.get("bbox", "94.5,-11.1,141.1,6.1")).split(",")
    )
    return burned_scar.fetch_burned_scar(
        config.start,
        config.end,
        stamp,
        bbox=bbox,  # type: ignore[arg-type]
        collection=str(scar_cfg.get("collection", burned_scar.COLLECTION)),
        url=str(scar_cfg.get("stac_url", burned_scar.STAC_URL)),
    )


def run_dry_run(
    config: BackfillConfig,
    settings: Settings,
    sources: list[str],
    merge: bool = False,
    history_copy: bool | None = None,
) -> int:
    stamp = pd.Timestamp(datetime.now().astimezone())
    datasets: dict[str, pd.DataFrame] = {}
    failures: dict[str, str] = {}

    for name in sources:
        try:
            LOGGER.info("Mengambil %s: %s .. %s", name, config.start, config.end)
            if name == "air_quality":
                datasets[name] = _fetch_air_quality(config, stamp)
            elif name == "weather":
                datasets[name] = _fetch_weather(config, stamp)
            elif name == "firms":
                datasets[name] = _fetch_firms(config, settings, stamp)
            elif name == "mcd_burned_scar":
                datasets[name] = _fetch_scar(config, stamp)
            LOGGER.info("%s: %d baris", name, len(datasets[name]))
        except Exception as error:  # noqa: BLE001 - lanjutkan sumber lain
            LOGGER.exception("Gagal mengambil %s", name)
            failures[name] = f"{type(error).__name__}: {error}"

    out_dir = settings.data_dir / "backfill"
    build = writer.build_slot(
        datasets,
        config,
        out_dir,
        generated_at=stamp.to_pydatetime(),
        resume=False,
        merge=merge,
        history_copy=config.history_copy if history_copy is None else history_copy,
        mode="backfill-dry-run",
        failures={name: message for name, message in failures.items()},
    )

    LOGGER.info("Slot: %s", build.root)
    for name, meta in build.manifest["sources"].items():
        if meta["status"] == "success":
            LOGGER.info("  %-16s %8d baris  %s", name, meta["records"], meta["output"])
        else:
            LOGGER.error("  %-16s GAGAL  %s", name, meta.get("error"))
    LOGGER.info("Total baris: %d", build.total_rows)

    return 0 if not failures else 1


def run_preflight(config: BackfillConfig, settings: Settings) -> int:
    if settings.firms_map_key is None:
        raise ConfigurationError("FIRMS_MAP_KEY belum diisi di .env")
    map_key = settings.firms_map_key.get_secret_value()
    firms_cfg = config.raw.get("firms") or {}
    candidates = tuple(firms_cfg.get("sensors") or firms.DEFAULT_SENSORS)

    plan = firms.build_coverage_plan(
        config.start, config.end, map_key=map_key, candidates=candidates
    )
    probe_stamp = pd.Timestamp(datetime.now().astimezone())
    # Probe seluruh provinsi untuk memastikan request multi-koordinat diterima API.
    probe = openmeteo.fetch_air_quality(config.cities, config.start, config.start, probe_stamp)

    payload = {
        "generated_at": utc_now_iso(),
        "range": {"start": config.start.isoformat(), "end": config.end.isoformat()},
        "firms": {
            "segments": [
                {
                    "sensor": segment.sensor,
                    "start": segment.start.isoformat(),
                    "end": segment.end.isoformat(),
                    "days": segment.days,
                }
                for segment in plan.segments
            ],
            "gaps": [
                {"start": gap_start.isoformat(), "end": gap_end.isoformat()}
                for gap_start, gap_end in plan.gaps
            ],
            "coverage": round(plan.coverage, 4),
            "exact": plan.exact,
        },
        "openmeteo": {"probe_rows": int(len(probe)), "ok": not probe.empty},
    }
    target = write_json(settings.artifact_dir / "backfill" / "preflight.json", payload)

    for segment in plan.segments:
        LOGGER.info("FIRMS segmen: %s %s .. %s", segment.sensor, segment.start, segment.end)
    LOGGER.info("Open-Meteo probe: %d baris", len(probe))
    LOGGER.info("Laporan: %s", target)
    return 0 if (plan.segments and not probe.empty) else 1


def run_upload(config: BackfillConfig, settings: Settings) -> int:
    slot_root = settings.data_dir / "backfill" / config.slot
    build = writer.load_slot(slot_root)
    plan = writer.upload_plan(build)
    result = upload_files(
        settings,
        plan,
        settings.azure_bronze_container,
        confirm=True,
    )
    LOGGER.info("Upload selesai: %d baru, %d dilewati", len(result.uploaded), len(result.skipped))
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = _build_parser()
    args = parser.parse_args(argv)

    settings = get_settings()
    secrets = (
        [settings.firms_map_key.get_secret_value()] if settings.firms_map_key is not None else []
    )
    configure_logging(args.log_level, settings.log_dir / "backfill.log", secrets=secrets)
    settings.ensure_local_dirs()

    try:
        config = _resolve_config(args)
        sources = _selected_sources(args.sources)

        if args.preflight:
            return run_preflight(config, settings)
        if args.dry_run:
            return run_dry_run(
                config, settings, sources, merge=args.merge, history_copy=args.history_copy
            )
        if not args.confirm:
            parser.error("--upload membutuhkan --confirm")
        return run_upload(config, settings)
    except (ConfigError, ConfigurationError, AzureTargetError, FileNotFoundError) as error:
        LOGGER.error("%s", error)
        return 1


if __name__ == "__main__":
    sys.exit(main())
