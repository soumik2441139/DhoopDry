"""Reproducible comparative benchmark across Models A, B, C, and D using real Open-Meteo forecasts.

Models compared on identical 24-hour weather inputs per city:
  A. Weather-only (no horizon profile; open-sky fallback, unknown shade).
  B. Weather + solar geometry (confirmed flat 0-deg open-sky horizon).
  C. Weather + solar geometry + terrain obstruction (CopernicusProvider on synthetic relief tile).
  D. Full DhoopDry model with local building obstruction (terrain + southern 8.4m/10m building over 135-225 deg).
"""

import csv
import json
import sys
import tempfile
from datetime import UTC, datetime
from math import atan2, degrees
from pathlib import Path
from time import perf_counter

import httpx
import numpy as np
import rasterio
from rasterio.transform import from_origin

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))

from app.drying.engine import compare  # noqa: E402
from app.geo.providers.copernicus import CopernicusProvider  # noqa: E402
from app.geo.providers.interface import GeoPoint  # noqa: E402
from app.horizon.engine import profile, sky_view_factor  # noqa: E402
from app.horizon.terrain import TerrainService  # noqa: E402
from app.schemas.generated import (  # noqa: E402
    AnalysisRequest,
    DataProvenance,
    GeoLocation,
    HorizonProfile,
    HorizonRequest,
    ObstructionSample,
)
from app.weather.open_meteo import HOURLY, parse_forecast  # noqa: E402

CITIES = [
    ("Bhubaneswar", 20.2961, 85.8245, 5.0),
    ("Kolkata", 22.5726, 88.3639, 5.0),
    ("Delhi", 28.6139, 77.2090, 5.0),
    ("Shimla", 31.1048, 77.1734, 180.0),  # Valley-side ridge relief (~180m rise within 600m south)
    ("Mumbai", 19.0760, 72.8777, 10.0),
]
STEP_1ARCSEC = 1.0 / 3600.0


def fetch_real_forecast(lat: float, lon: float, hours: int = 24):
    params = {
        "latitude": lat,
        "longitude": lon,
        "forecast_hours": hours,
        "hourly": ",".join(HOURLY),
        "wind_speed_unit": "ms",
        "timezone": "UTC",
    }
    resp = httpx.get("https://api.open-meteo.com/v1/forecast", params=params, timeout=15.0)
    resp.raise_for_status()
    return parse_forecast(resp.json(), GeoLocation(latitude=lat, longitude=lon), datetime.now(UTC))


def build_synthetic_terrain_profile(lat: float, lon: float, south_ridge_m: float) -> HorizonProfile:
    """Create a deterministic synthetic GLO-30-compatible tile to exercise CopernicusProvider + TerrainService."""
    with tempfile.TemporaryDirectory() as tmp:
        tmp_path = Path(tmp)
        n = 61
        half = 30
        data = np.full((n, n), 100.0, dtype="float32")
        if south_ridge_m > 0:
            data[half + 10 :, :] = 100.0 + south_ridge_m
        tile_path = tmp_path / "Copernicus_DSM_COG_10_BENCHMARK_DEM.tif"
        with rasterio.open(
            tile_path,
            "w",
            driver="GTiff",
            height=n,
            width=n,
            count=1,
            dtype="float32",
            crs=4326,
            nodata=-9999.0,
            transform=from_origin(lon - (half + 0.5) * STEP_1ARCSEC, lat + (half + 0.5) * STEP_1ARCSEC, STEP_1ARCSEC, STEP_1ARCSEC),
        ) as dst:
            dst.write(data, 1)
        provider = CopernicusProvider(tmp_path)
        service = TerrainService(lambda: provider, revision="b" * 64)
        req = HorizonRequest(
            location=GeoLocation(latitude=lat, longitude=lon),
            observer_height_m=2.0,
            geometry_source="terrain",
            azimuth_resolution_deg=15,
            terrain_radius_m=600.0,
        )
        return service.horizon(req)


def fuse_with_building(terrain_profile: HorizonProfile, building_deg: float = degrees(atan2(8.4, 10.0))) -> HorizonProfile:
    """Fuse terrain horizon with a local southern obstruction (8.4m at 10m over 135-225 deg)."""
    samples = []
    for s in terrain_profile.samples:
        b_elev = building_deg if 135 <= s.azimuth_deg <= 225 else 0.0
        samples.append(ObstructionSample(azimuth_deg=s.azimuth_deg, elevation_deg=max(s.elevation_deg, b_elev)))
    return HorizonProfile(
        samples=samples,
        geometry_provenance=DataProvenance(
            classification="dataset_estimated",
            source="Benchmark Synthetic Terrain + Local Building (8.4m @ 10m, 135-225 deg)",
            retrieved_at=datetime.now(UTC),
            details="Deterministic benchmark fusion; building geometry is synthetic.",
        ),
        resolution_deg=terrain_profile.resolution_deg,
        sky_view_factor=sky_view_factor(samples),
        missing_data=["balcony overhang and canopy unmodeled"],
        cache_status="bypass",
        model_version="horizon-dsm-1",
    )


def summarize_spot(tier: str, city: str, lat: float, lon: float, forecast, horizon: HorizonProfile | None, latency_ms: float, res):
    spot = res.spots[0]
    daylight_conds = [c for c in spot.hourly_conditions if c.solar_visibility != "night"]
    shadow_hours = sum(1 for c in daylight_conds if c.solar_visibility == "obstructed")
    unknown_hours = sum(1 for c in daylight_conds if c.solar_visibility == "visibility_unknown")
    received_wh = sum(e.integrated_energy_whm2 or 0.0 for e in spot.hourly_exposure)
    win = res.comparison.window
    return {
        "city": city,
        "latitude": lat,
        "longitude": lon,
        "tier": tier,
        "geometry_evidence": spot.geometry_evidence,
        "score": round(spot.relative_opportunity_score, 4) if spot.relative_opportunity_score is not None else None,
        "received_solar_whm2": round(received_wh, 2),
        "daylight_hours": spot.daylight_hours,
        "shadow_hours": shadow_hours,
        "unknown_shade_hours": unknown_hours,
        "window_start_utc": win.start.isoformat() if win else None,
        "window_end_utc": win.end.isoformat() if win else None,
        "shade_unknown": res.comparison.shade_unknown,
        "missing_inputs_count": len(res.uncertainty.missing_inputs),
        "validation_status": res.model.validation_status,
        "drying_time_status": res.uncertainty.drying_time_status,
        "latency_ms": round(latency_ms, 2),
    }


def main():
    rows = []
    spot_comparisons = []
    for city, lat, lon, relief_m in CITIES:
        forecast = fetch_real_forecast(lat, lon, hours=24)
        loc = GeoLocation(latitude=lat, longitude=lon)

        flat_horizon = profile([ObstructionSample(azimuth_deg=az, elevation_deg=0.0) for az in range(0, 360, 15)], source="benchmark_open_sky")
        terrain_horizon = build_synthetic_terrain_profile(lat, lon, relief_m)
        full_horizon = fuse_with_building(terrain_horizon)

        tiers = [
            ("A_weather_only", None),
            ("B_weather_solar_open", flat_horizon),
            ("C_weather_solar_terrain", terrain_horizon),
            ("D_full_local_building", full_horizon),
        ]
        for tier_name, hz in tiers:
            req = AnalysisRequest(
                location=loc,
                forecast_hours=24,
                spots=[{
                    "spot_id": "spot",
                    "name": tier_name,
                    "type": "custom",
                    "observer_height_m": 2.0,
                    "geometry_assumptions": [],
                    "horizon_profile": hz.model_dump() if hz else None,
                }],
            )
            t0 = perf_counter()
            res = compare(req, forecast, "bypass")
            dt_ms = (perf_counter() - t0) * 1000.0
            rows.append(summarize_spot(tier_name, city, lat, lon, forecast, hz, dt_ms, res))

        # Also run a realistic multi-spot comparison (Tier B Rooftop vs Tier D Balcony)
        comp_req = AnalysisRequest(
            location=loc,
            forecast_hours=24,
            spots=[
                {
                    "spot_id": "rooftop",
                    "name": "Open Rooftop",
                    "type": "rooftop",
                    "observer_height_m": 10.0,
                    "geometry_assumptions": [],
                    "horizon_profile": flat_horizon.model_dump(),
                },
                {
                    "spot_id": "shaded_balcony",
                    "name": "South-Obstructed Balcony",
                    "type": "balcony",
                    "observer_height_m": 3.0,
                    "geometry_assumptions": ["Synthetic 8.4m obstruction at 10m south"],
                    "horizon_profile": full_horizon.model_dump(),
                },
            ],
        )
        comp_res = compare(comp_req, forecast, "bypass")
        spot_comparisons.append({
            "city": city,
            "comparison_status": comp_res.comparison.status,
            "winner_spot_id": comp_res.comparison.winner_spot_id,
            "rooftop_score": round(comp_res.spots[0].relative_opportunity_score, 4),
            "balcony_score": round(comp_res.spots[1].relative_opportunity_score, 4),
            "score_delta": round(comp_res.spots[0].relative_opportunity_score - comp_res.spots[1].relative_opportunity_score, 4),
        })

    out_dir = Path(__file__).resolve().parent
    json_path = out_dir / "benchmark_results.json"
    csv_path = out_dir / "benchmark_results.csv"

    payload = {
        "generated_at_utc": datetime.now(UTC).isoformat(),
        "weather_source": "Open-Meteo Forecast API (live 24h)",
        "terrain_note": "Tier C/D terrain and building obstructions are deterministic synthetic geometry for controlled comparison.",
        "single_spot_tiers": rows,
        "rooftop_vs_balcony": spot_comparisons,
    }
    json_path.write_text(json.dumps(payload, indent=2), encoding="utf-8")

    with csv_path.open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
        writer.writeheader()
        writer.writerows(rows)

    print(f"Wrote {len(rows)} tier rows to {csv_path} and {json_path}")
    for comp in spot_comparisons:
        print(comp)


if __name__ == "__main__":
    main()
