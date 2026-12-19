"""Exercise the explicitly enabled local terrain provider and optionally real weather."""

import json
import os
import resource
import sys
import time
from pathlib import Path

from app.geo.providers.interface import GeoPoint
from app.main import app
from fastapi.testclient import TestClient

assert "rasterio" not in sys.modules, "Terrain libraries should load only on explicit terrain requests"
manifest = json.loads((Path(__file__).resolve().parents[1] / "fixtures/terrain_demo_manifest.json").read_text())
with TestClient(app) as client:
    assert client.get("/health").status_code == 200
    for scenario in manifest["scenarios"]:
        name = scenario["name"]
        point = {key: scenario[key] for key in ("latitude", "longitude")}
        terrain = {"location": point, "observer_height_m": 2, "geometry_source": "terrain",
                   "azimuth_resolution_deg": 30, "terrain_radius_m": 900}
        start = time.monotonic()
        response = client.post("/api/v1/horizon", json=terrain)
        assert response.status_code == 200, response.text
        profile = response.json()
        assert profile["geometry_provenance"]["classification"] == "dataset_estimated"
        assert len(profile["samples"]) == 12 and profile["cache_status"] == "miss"
        assert client.post("/api/v1/horizon", json=terrain).json()["cache_status"] == "hit"
        provider = app.state.terrain.provider
        position = GeoPoint(**point)
        tile = provider.discover(position)[0]
        sample = provider.sample_elevation(tile.dataset_id, position)
        assert sample.failure is None and sample.elevation_m_asl is not None
        print(f"{name}: 12 bearings and a {sample.elevation_m_asl:.2f} m DSM sample, "
              f"{(time.monotonic()-start)*1000:.0f} ms including reads")
        if os.getenv("SMOKE_TERRAIN_REAL_WEATHER") == "true":
            measured = {
                "spot_id": "terrain", "name": "Surface-offset demo", "type": "custom",
                "observer_height_m": 2, "horizon_profile": profile,
                "geometry_assumptions": ["Demonstration offset above the sampled surface"],
            }
            control = {**measured, "spot_id": "unknown", "horizon_profile": None, "geometry_assumptions": []}
            forecast = client.post("/api/v1/analyze", json={
                "location": point, "forecast_hours": 48,
                "spots": [measured, {**measured, "spot_id": "tie"}, control],
            })
            assert forecast.status_code == 200, forecast.text
            data = forecast.json()
            assert data["weather"]["provenance"]["classification"] == "weather_model"
            assert any(item["classification"] == "dataset_estimated" for item in data["provenance"])
            estimated, tie, open_sky = data["spots"]
            assert 0 <= estimated["relative_opportunity_score"] == tie["relative_opportunity_score"]
            assert estimated["relative_opportunity_score"] <= open_sky["relative_opportunity_score"] < 1
            assert "unknown: horizon geometry" in data["uncertainty"]["missing_inputs"]
            pairs = [
                (modeled["incoming_radiation_wm2"], control["incoming_radiation_wm2"])
                for modeled, control in zip(estimated["hourly_exposure"], open_sky["hourly_exposure"], strict=True)
                if modeled["incoming_radiation_wm2"] is not None and control["incoming_radiation_wm2"] is not None
            ]
            assert all(modeled <= control for modeled, control in pairs)
            reduced = sum(modeled < control for modeled, control in pairs)
            assert reduced > 0, "Expected at least one nonzero terrain radiation adjustment"
            print(f"{name}: real forecast, {reduced} hours with reduced radiation, identical scores tied")
    gap = client.post("/api/v1/horizon", json={**terrain, "location": {"latitude": 0, "longitude": 0}})
    assert gap.status_code == 503 and gap.json()["code"] == "missing_geometry"
    print(f"Missing tile returned 503; Linux process peak RSS {resource.getrusage(resource.RUSAGE_SELF).ru_maxrss} KiB")
