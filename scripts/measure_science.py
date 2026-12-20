"""Measure local science stages against an operator-staged building extract and DSM catalog."""

import argparse
import asyncio
import hashlib
import json
from pathlib import Path
from statistics import median
from time import perf_counter

from app.drying.engine import compare
from app.geo.providers.interface import GeoPoint
from app.horizon.autoshadow.provider import LocalBuildingProvider
from app.horizon.autoshadow.service import AutoShadowService
from app.horizon.terrain import TerrainService, load_copernicus
from app.schemas.generated import (
    AnalysisRequest,
    GeoLocation,
    GeometrySource,
    HorizonRequest,
)
from app.weather.open_meteo import OpenMeteoWeather


def measured(operation, repeats=1):
    elapsed = []
    for _ in range(repeats):
        started = perf_counter()
        value = operation()
        elapsed.append((perf_counter() - started) * 1000)
    return value, round(median(elapsed), 2)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("building_catalog", type=Path)
    parser.add_argument("terrain_catalog", type=Path, help="Verified terrain directory containing manifest.json and tiles")
    parser.add_argument("--live-weather", action="store_true", help="Read 24 hourly rows from the official Open-Meteo API")
    args = parser.parse_args()

    provider, load_ms = measured(lambda: LocalBuildingProvider.load(args.building_catalog.resolve()))
    bounds = provider.coverage.bounds
    position = GeoPoint((bounds[1] + bounds[3]) / 2, (bounds[0] + bounds[2]) / 2)
    site = GeoLocation(latitude=position.latitude, longitude=position.longitude)
    query, query_ms = measured(lambda: provider.query(position, 150), repeats=5)
    root = args.terrain_catalog.resolve()
    manifest = json.loads((root / "manifest.json").read_bytes())
    revision = hashlib.sha256(json.dumps(manifest, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
    terrain = TerrainService(lambda: load_copernicus(root / "tiles", revision), revision)
    request = HorizonRequest(
        location=site, geometry_source="terrain", observer_height_m=2, terrain_radius_m=900, azimuth_resolution_deg=30,
    )
    terrain_profile, terrain_cold = measured(lambda: terrain.horizon(request))
    _, terrain_hit = measured(lambda: terrain.horizon(request), repeats=5)
    dsm = terrain.provider
    source = dsm.discover(position)[0]
    elevation, elevation_ms = measured(lambda: dsm.sample_elevation(source.dataset_id, position), repeats=5)
    building_request = request.model_copy(update={
        "geometry_source": GeometrySource.building, "terrain_radius_m": 150, "azimuth_resolution_deg": 5,
    })
    building = AutoShadowService(provider=provider)
    building_only = TerrainService()
    automatic, building_miss = measured(lambda: building.evidence(building_request, building_only))
    _, building_hit = measured(lambda: building.evidence(building_request, building_only), repeats=5)
    result = {
        "latitude": site.latitude, "longitude": site.longitude, "building_release": query.snapshot.version,
        "building_candidates": len(query.buildings), "candidate_parts": sum(item.parent_id is not None for item in query.buildings),
        "reported_or_estimated_candidate_heights": sum(item.height_m is not None for item in query.buildings),
        "supporting_building_rays": len(automatic.profile.samples), "building_grid_rays": len(automatic.rays),
        "dsm_elevation_m": elevation.elevation_m_asl, "vertical_datum": source.vertical_datum,
        "terrain_directions": len(terrain_profile.samples),
        "terrain_south_deg": next(item.elevation_deg for item in terrain_profile.samples if item.azimuth_deg == 180),
        "milliseconds": {"catalog_load": load_ms, "building_query_median": query_ms,
                         "building_horizon_miss": building_miss, "building_horizon_hit_median": building_hit,
                         "dsm_point_read_median": elevation_ms, "dsm_horizon_cold": terrain_cold,
                         "dsm_horizon_hit_median": terrain_hit},
    }
    if args.live_weather:
        weather = OpenMeteoWeather()
        (forecast, _), weather_ms = measured(lambda: asyncio.run(weather.forecast(site, 24)))
        higher = terrain.horizon(request.model_copy(update={"observer_height_m": 12}))
        comparison_request = AnalysisRequest(location=site, forecast_hours=24, spots=[
            {"spot_id": name, "name": name, "type": "custom", "observer_height_m": height_m,
             "geometry_assumptions": ["Controlled offset above the sampled DSM surface"], "horizon_profile": horizon}
            for name, height_m, horizon in [("lower", 2, terrain_profile), ("higher", 12, higher)]
        ])
        analysis, analysis_ms = measured(lambda: compare(comparison_request, forecast, "bypass"), repeats=5)
        lower, upper = analysis.spots
        result["weather_source"] = forecast.provenance.source
        result["forecast_hours"] = len(forecast.hours)
        result["comparison_status"] = analysis.comparison.status.value
        result["different_hourly_suitability"] = sum(
            first.relative_hourly_suitability != second.relative_hourly_suitability
            for first, second in zip(lower.hourly_conditions, upper.hourly_conditions, strict=True)
        )
        result["milliseconds"].update({"weather_fetch": weather_ms, "analysis_median": analysis_ms})
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
