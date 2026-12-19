"""Exercise the explicitly enabled local terrain provider and optionally real weather."""

import json
import os
import resource
import sys
import time
from pathlib import Path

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
        print(f"{name}: 12 terrain bearings, uncached request {(time.monotonic()-start)*1000:.0f} ms")
        if os.getenv("SMOKE_TERRAIN_REAL_WEATHER") == "true":
            forecast = client.post("/api/v1/analyze", json={
                "location": point, "forecast_hours": 48, "spots": [{
                    "spot_id": "demo", "name": "Surface-offset demo", "type": "custom",
                    "observer_height_m": 2, "horizon_profile": profile,
                    "geometry_assumptions": ["Demonstration offset above the sampled surface"]
                }],
            })
            assert forecast.status_code == 200, forecast.text
            data = forecast.json()
            assert data["weather"]["provenance"]["classification"] == "weather_model"
            assert any(item["classification"] == "dataset_estimated" for item in data["provenance"])
            assert 0 <= data["spots"][0]["relative_opportunity_score"] < 1
            print(f"{name}: real forecast applied to the dataset horizon")
    gap = client.post("/api/v1/horizon", json={**terrain, "location": {"latitude": 0, "longitude": 0}})
    assert gap.status_code == 503 and gap.json()["code"] == "missing_geometry"
    print(f"Missing tile returned 503; Linux process peak RSS {resource.getrusage(resource.RUSAGE_SELF).ru_maxrss} KiB")
