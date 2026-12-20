import json
from pathlib import Path

from fastapi.testclient import TestClient

from app.main import app
from app.schemas.generated import WeatherForecast
from app.weather.open_meteo import WeatherFailure

ROOT = Path(__file__).resolve().parents[2]


class FakeWeather:
    async def forecast(self, location, hours):
        fixture = json.loads((ROOT / "fixtures/analysis_success.json").read_text())["data"]
        return WeatherForecast.model_validate(fixture["weather"]), "miss"


class FailedWeather:
    async def forecast(self, location, hours):
        raise WeatherFailure("provider_timeout", "Weather provider unavailable", 504, True)


def test_analysis_contract_and_readiness():
    original = app.state.weather
    app.state.weather = FakeWeather()
    try:
        client = TestClient(app)
        body = json.loads((ROOT / "fixtures/analysis_request.json").read_text())["data"]
        response = client.post("/api/v1/analyze", json=body)
        assert response.status_code == 200
        data = response.json()
        assert data["model"]["validation_status"] == "unvalidated"
        assert data["uncertainty"]["drying_time_status"] == "unavailable"
        assert client.get("/ready").status_code == 200
        assert client.get("/api/v1/jobs/none").json()["code"] == "unknown_job"
    finally:
        app.state.weather = original


def test_weather_failure_is_structured():
    original = app.state.weather
    app.state.weather = FailedWeather()
    try:
        response = TestClient(app).get("/api/v1/weather?latitude=20&longitude=85&forecast_hours=3")
        assert response.status_code == 504
        assert response.json()["retryable"] is True
        assert response.json()["request_id"]
    finally:
        app.state.weather = original


def test_skyscan_normalizes_and_manual_horizon():
    client = TestClient(app)
    samples = [{"azimuth_deg": az, "elevation_deg": 10} for az in (0, 120, 240)]
    response = client.post("/api/v1/skyscan/profile", json={"location": {"latitude": 20, "longitude": 85},
                        "samples": samples, "measurement_uncertainty_deg": 3})
    assert response.status_code == 200
    assert len(response.json()["horizon"]["samples"]) == 72
    assert response.json()["horizon"]["geometry_provenance"]["classification"] == "sensor_estimated"
    manual = client.post("/api/v1/horizon", json={"location": {"latitude": 20, "longitude": 85},
                         "observer_height_m": 2, "geometry_source": "manual", "obstruction_samples": samples,
                         "azimuth_resolution_deg": 5, "terrain_radius_m": 1000})
    assert manual.status_code == 200
    assert len(manual.json()["samples"]) == 72


def test_public_request_bounds_and_correlation():
    client = TestClient(app)
    oversized = client.post("/api/v1/analyze", content=b"x" * 65537,
                            headers={"content-type": "application/json", "x-request-id": "test-correlation"})
    assert oversized.status_code == 413
    assert oversized.json()["request_id"] == "test-correlation"
    body = json.loads((ROOT / "fixtures/analysis_request.json").read_text())["data"]
    body["spots"] = [dict(body["spots"][0], spot_id=str(i)) for i in range(9)]
    response = client.post("/api/v1/analyze", json=body)
    assert response.status_code == 422
    assert response.json()["code"] == "invalid_horizon_configuration"
    assert client.get("/api/v1/weather?latitude=200&longitude=85&forecast_hours=2").json()["code"] == "invalid_coordinates"
