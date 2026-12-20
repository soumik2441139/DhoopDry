"""Smoke checks for a running backend URL."""
import json
import os
from pathlib import Path

import httpx

base = os.getenv("BACKEND_URL", "http://localhost:8000").rstrip("/")
with httpx.Client(timeout=10) as client:
    health = client.get(f"{base}/health", timeout=30)
    health.raise_for_status()
    assert health.json()["status"] == "live"
    readiness = client.get(f"{base}/ready")
    assert readiness.status_code in (200, 503)
    print(f"health=live readiness={readiness.status_code}")

    if os.getenv("SMOKE_LIVE_ANALYSIS") == "true":
        location = {"latitude": 20.2961, "longitude": 85.8245}
        query = {**location, "forecast_hours": 48}
        first = client.get(f"{base}/api/v1/weather", params=query, timeout=30)
        first.raise_for_status()
        assert first.json()["provenance"]["classification"] == "weather_model"
        second = client.get(f"{base}/api/v1/weather", params=query, timeout=30)
        second.raise_for_status()
        assert first.json()["retrieved_at"] == second.json()["retrieved_at"]

        samples = [{"azimuth_deg": bearing, "elevation_deg": 10} for bearing in (0, 120, 240)]
        profile = client.post(f"{base}/api/v1/skyscan/profile", json={
            "location": location, "samples": samples, "measurement_uncertainty_deg": 3,
        })
        profile.raise_for_status()
        fixture = Path(__file__).resolve().parents[1] / "fixtures/analysis_request.json"
        request = json.loads(fixture.read_text(encoding="utf-8"))["data"]
        request.update(location=location, forecast_hours=48)
        request["spots"][0]["horizon_profile_id"] = profile.json()["profile_id"]
        analysis = client.post(f"{base}/api/v1/analyze", json=request, timeout=30)
        analysis.raise_for_status()
        assert analysis.json()["cache_status"] == "hit"
        assert any(item["classification"] == "sensor_estimated" for item in analysis.json()["provenance"])

        invalid = client.get(f"{base}/api/v1/weather", params={**query, "latitude": 91})
        assert invalid.status_code == 422 and invalid.json()["code"] == "invalid_coordinates"
        assert invalid.headers["X-Request-ID"] == invalid.json()["request_id"]
        job = client.get(f"{base}/api/v1/jobs/staging-smoke-missing")
        assert job.status_code == 404 and job.json()["code"] == "unknown_job"

        readiness = client.get(f"{base}/ready")
        assert readiness.status_code in (200, 503)
        print(f"weather cache, profile retrieval, analysis and structured errors passed; readiness={readiness.status_code}")
