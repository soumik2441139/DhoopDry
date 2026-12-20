"""Stage and exercise an operator-downloaded neighbourhood extract with the local API."""

import argparse
import hashlib
import json
import os
from datetime import datetime
from pathlib import Path

from app.geo.providers.interface import GeoPoint
from app.horizon.autoshadow.provider import MAX_FILE_BYTES, LocalBuildingProvider
from app.horizon.terrain import TerrainService
from app.main import app
from fastapi.testclient import TestClient


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path)
    parser.add_argument("catalog", type=Path)
    parser.add_argument("--parts", type=Path, help="Separate Overture building_part GeoJSON export")
    parser.add_argument("--source", choices=("openstreetmap", "overture"), required=True)
    parser.add_argument("--version", required=True)
    parser.add_argument("--retrieved-at", required=True, help="Time of the actual download with timezone")
    parser.add_argument("--source-date", help="Dataset release date with timezone, when known")
    parser.add_argument("--bounds", nargs=4, type=float, metavar=("WEST", "SOUTH", "EAST", "NORTH"), required=True)
    parser.add_argument("--radius", type=float, default=150)
    args = parser.parse_args()
    if args.input.stat().st_size > MAX_FILE_BYTES:
        parser.error("Building input exceeds the 12 MiB budget")
    raw = args.input.read_bytes()
    catalog = {
        "source": args.source, "version": args.version, "retrieved_at": args.retrieved_at,
        "source_date": args.source_date, "bounds": args.bounds, "data": json.loads(raw),
    }
    parts_digest = None
    if args.parts is not None:
        if args.source != "overture" or args.parts.stat().st_size + len(raw) > MAX_FILE_BYTES:
            parser.error("Parts require an Overture export within the total catalog size budget")
        parts = args.parts.read_bytes()
        parts_digest = hashlib.sha256(parts).hexdigest()
        catalog["parts_data"] = json.loads(parts)
    provider = LocalBuildingProvider(catalog)
    west, south, east, north = args.bounds
    point = GeoPoint((south + north) / 2, (west + east) / 2)
    local = provider.query(point, args.radius)
    if not local.covered or not local.buildings:
        raise SystemExit("Smoke check requires covered bounds and at least one nearby real footprint")
    target = args.catalog.resolve()
    with target.open("x", encoding="utf-8") as handle:
        json.dump(catalog, handle)
    os.environ["DHOOPDRY_BUILDING_CATALOG"] = str(target)
    app.state.terrain = TerrainService()
    with TestClient(app) as client:
        response = client.post("/api/v1/horizon", json={
            "location": {"latitude": point.latitude, "longitude": point.longitude},
            "observer_height_m": 2, "geometry_source": "building",
            "terrain_radius_m": args.radius, "azimuth_resolution_deg": 5,
        })
        response.raise_for_status()
    report = response.json()
    dates = [building.source_date for building in provider.buildings if building.source_date]
    print(json.dumps({
        "source": args.source, "version": args.version, "bounds_wgs84": args.bounds,
        "retrieved_at": args.retrieved_at, "input_sha256": hashlib.sha256(raw).hexdigest(),
        "parts_sha256": parts_digest,
        "most_recent_feature_edit": max(dates, default=None),
        "extract_footprints": len(provider.buildings), "query_candidates": len(local.buildings),
        "building_parts": sum(item.parent_id is not None for item in provider.buildings),
        "usable_source_heights": sum(item.height_m is not None for item in provider.buildings),
        "source_floor_counts": sum(item.floor_count is not None for item in provider.buildings),
        "query_radius_m": args.radius, "api_azimuth_step_deg": report["resolution_deg"],
        "supported_directions": len(report["samples"]), "sampled_directions": round(360 / report["resolution_deg"]),
        "sky_view_factor": report["sky_view_factor"], "missing_data": report["missing_data"],
        "ground_evidence": "unavailable in this extract",
    }, default=lambda value: datetime.isoformat(value), indent=2))


if __name__ == "__main__":
    main()
