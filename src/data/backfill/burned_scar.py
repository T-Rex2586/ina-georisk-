"""Penarikan metadata burned scar MCD64A1 melalui STAC Planetary Computer."""

from __future__ import annotations

from datetime import date
from typing import Any

import pandas as pd
import requests

from src.data.backfill.openmeteo import month_chunks
from src.shared.http import build_session, post_with_retry

STAC_URL = "https://planetarycomputer.microsoft.com/api/stac/v1/search"
COLLECTION = "modis-64A1-061"

ASSET_CANDIDATES: dict[str, tuple[str, ...]] = {
    "burn_date_href": ("burn_date",),
    "burn_date_uncertainty_href": ("burn_date_uncertainty",),
    "qa_href": ("qa",),
    "first_day_href": ("first_day",),
    "last_day_href": ("last_day",),
    "hdf_href": ("hdf",),
}

SCAR_COLUMNS = (
    "item_id",
    "collection",
    "platform",
    "tile_horizontal",
    "tile_vertical",
    "tile_id",
    "start_datetime",
    "end_datetime",
    "created",
    "bbox_west",
    "bbox_south",
    "bbox_east",
    "bbox_north",
    "burn_date_href",
    "burn_date_uncertainty_href",
    "qa_href",
    "first_day_href",
    "last_day_href",
    "hdf_href",
    "ingested_at_utc",
)


def _normalize_assets(assets: dict[str, Any]) -> dict[str, str]:
    result: dict[str, str] = {}
    for key, value in assets.items():
        if isinstance(value, dict) and value.get("href"):
            result[key.lower().replace(" ", "_").replace("-", "_")] = value["href"]
    return result


def _parse_tile(item_id: str, properties: dict[str, Any]) -> tuple[str, int, int]:
    tile = properties.get("modis_tile") or properties.get("tile_id")
    if not tile:
        parts = item_id.split(".")
        tile = parts[2] if len(parts) > 2 else ""
    text = str(tile)
    if len(text) >= 6 and text.startswith("h"):
        return text, int(text[1:3]), int(text[4:6])
    raise ValueError(f"Tile MCD64A1 tidak dikenali pada item {item_id}")


def parse_item(item: dict[str, Any], ingested_at: pd.Timestamp) -> dict[str, Any]:
    item_id = item["id"]
    properties = item.get("properties") or {}
    assets = _normalize_assets(item.get("assets") or {})
    tile_id, tile_h, tile_v = _parse_tile(item_id, properties)
    bbox = item.get("bbox") or [None, None, None, None]

    row: dict[str, Any] = {
        "item_id": item_id,
        "collection": item.get("collection", COLLECTION),
        "platform": properties.get("platform"),
        "tile_horizontal": tile_h,
        "tile_vertical": tile_v,
        "tile_id": tile_id,
        "start_datetime": properties.get("start_datetime"),
        "end_datetime": properties.get("end_datetime"),
        "created": properties.get("created"),
        "bbox_west": bbox[0],
        "bbox_south": bbox[1],
        "bbox_east": bbox[2],
        "bbox_north": bbox[3],
        "ingested_at_utc": ingested_at,
    }
    for column, candidates in ASSET_CANDIDATES.items():
        href = None
        for candidate in candidates:
            if candidate in assets:
                href = assets[candidate]
                break
        row[column] = href
    return row


def _search(
    session: requests.Session,
    url: str,
    body: dict[str, Any],
    *,
    max_pages: int = 20,
) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    next_body: dict[str, Any] | None = body
    next_url = url

    for _ in range(max_pages):
        if next_body is None:
            break
        response = post_with_retry(session, next_url, json_body=next_body)
        payload = response.json()
        items.extend(payload.get("features") or [])

        next_body = None
        for link in payload.get("links") or []:
            if link.get("rel") == "next":
                next_url = link.get("href", next_url)
                next_body = link.get("body") or body
                break
    return items


def fetch_burned_scar(
    start: date,
    end: date,
    ingested_at: pd.Timestamp | str,
    *,
    bbox: tuple[float, float, float, float] = (94.5, -11.1, 141.1, 6.1),
    collection: str = COLLECTION,
    url: str = STAC_URL,
    session: requests.Session | None = None,
) -> pd.DataFrame:
    stamp = pd.Timestamp(ingested_at)
    if stamp.tzinfo is None:
        stamp = stamp.tz_localize("UTC")

    owns = session is None
    session = session or build_session()
    rows: list[dict[str, Any]] = []
    try:
        for chunk_start, chunk_end in month_chunks(start, end):
            body = {
                "collections": [collection],
                "bbox": list(bbox),
                "datetime": (
                    f"{chunk_start.isoformat()}T00:00:00Z/{chunk_end.isoformat()}T23:59:59Z"
                ),
                "limit": 100,
            }
            items = _search(session, url, body)
            rows.extend(parse_item(item, stamp) for item in items)
    finally:
        if owns:
            session.close()

    if not rows:
        return pd.DataFrame(columns=SCAR_COLUMNS)

    frame = pd.DataFrame(rows)
    frame = frame.drop_duplicates(subset=["item_id"], keep="last")
    return frame.sort_values(["start_datetime", "tile_id"]).reset_index(drop=True)
