import json
from pathlib import Path

from fastapi.testclient import TestClient

from app.main import app
from app.schemas.public import (
    AnalysisRequest,
    DryingSpot,
    GeoLocation,
    HorizonRequest,
    ObstructionSample,
    SkyScanRequest,
)

ROOT = Path(__file__).resolve().parents[2]
SPEC = json.loads((ROOT / "contracts/v1/openapi.yaml").read_text())

def test_routes():
    client = TestClient(app)
    app.state.last_weather_success = None
    assert client.get("/health").json() == {"status": "live"}
    assert client.get("/ready").status_code == 503
    assert client.post("/api/v1/analyze", json={}).status_code == 422
    assert client.get("/api/v1/validation/summary").json() == {"evidence": []}

def test_required_models_align():
    for model in (AnalysisRequest, DryingSpot, GeoLocation, HorizonRequest, ObstructionSample, SkyScanRequest):
        expected = set(SPEC["components"]["schemas"][model.__name__]["required"])
        actual = {name for name, field in model.model_fields.items() if field.is_required()}
        assert actual == expected

