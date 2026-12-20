"""Invoke the Lambda Runtime Interface Emulator from the host."""
import json
import os
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
URL = os.getenv("LAMBDA_SMOKE_URL", "http://127.0.0.1:9000") + "/2015-03-31/functions/function/invocations"


def invoke_event(event):
    request = urllib.request.Request(URL, data=json.dumps(event).encode(), method="POST")
    with urllib.request.urlopen(request, timeout=30) as response:
        return json.load(response)


def invoke(method, path, body=None, query=None):
    event = {"resource": "/{proxy+}", "path": path, "httpMethod": method, "headers": {
        "content-type": "application/json", "host": "localhost"}, "requestContext": {
        "stage": "prod", "identity": {"sourceIp": "127.0.0.1"}},
        "queryStringParameters": query, "body": json.dumps(body) if body is not None else None,
        "isBase64Encoded": False}
    result = invoke_event(event)
    return result["statusCode"], json.loads(result["body"])


started = time.monotonic()
for attempt in range(20):
    try:
        status, result = invoke("GET", "/health")
        break
    except urllib.error.URLError:
        if attempt == 19:
            raise
        time.sleep(0.5)
assert status == 200 and result["status"] == "live"
print(f"First health invocation and any startup polling: {time.monotonic() - started:.2f}s")
assert invoke("GET", "/api/v1/weather", query={"latitude": "91", "longitude": "85", "forecast_hours": "24"})[0] == 422
samples = [{"azimuth_deg": angle, "elevation_deg": 10} for angle in [0, 120, 240]]
location = {"latitude": 20.2961, "longitude": 85.8245}
assert invoke("POST", "/api/v1/horizon", {"location": location, "observer_height_m": 2,
    "geometry_source": "manual", "azimuth_resolution_deg": 5, "terrain_radius_m": 500, "obstruction_samples": samples})[0] == 200
status, sparse = invoke("POST", "/api/v1/skyscan/profile", {
    "location": location, "samples": samples, "measurement_uncertainty_deg": 2,
}, query={"preserve_gaps": "true"})
assert status == 200 and len(sparse["horizon"]["samples"]) == 3 and sparse["horizon"]["sky_view_factor"] is None
status, manual_evidence = invoke("POST", "/api/v1/horizon/evidence", {
    "location": location, "observer_height_m": 2, "geometry_source": "building",
    "azimuth_resolution_deg": 30, "terrain_radius_m": 150, "obstruction_samples": samples,
})
assert status == 200 and sum(ray["elevation_deg"] is not None for ray in manual_evidence["rays"]) == 3
if os.getenv("SMOKE_SCIENCE_BUILDINGS") == "true":
    body = {"location": {"latitude": 28.627, "longitude": 77.224}, "observer_height_m": 2,
            "geometry_source": "building", "azimuth_resolution_deg": 5, "terrain_radius_m": 150}
    status, building_evidence = invoke("POST", "/api/v1/horizon/evidence", body)
    assert status == 200 and len(building_evidence["rays"]) == 72
    partial = len(building_evidence["profile"]["samples"])
    assert 0 < partial < 72 and building_evidence["profile"]["sky_view_factor"] is None
    assert invoke("POST", "/api/v1/horizon/evidence", body)[1]["profile"]["cache_status"] == "hit"
    print(f"Real Delhi building extract supported {partial}/72 bearings and the repeated request hit cache")
if os.getenv("SMOKE_LIVE_WEATHER") == "true":
    assert invoke_event({"task": "forecast_refresh", "location": location}) == {"refreshed": True}
    status, forecast = invoke("GET", "/api/v1/weather", query={**{key: str(value) for key, value in location.items()},
                                                              "forecast_hours": "48"})
    assert status == 200, (status, forecast.get("code"))
    body = json.loads((ROOT / "fixtures/analysis_request.json").read_text())["data"]
    body.update(location=location, forecast_hours=48)
    status, analysis = invoke("POST", "/api/v1/analyze", body)
    assert status == 200 and analysis["weather"]["provenance"]["classification"] == "weather_model", status
    status, comparison = invoke("POST", "/api/v1/compare", body)
    assert status == 200 and comparison["comparison"]["status"] == "no_clear_winner"
    assert comparison["comparison"]["winner_spot_id"] is None
    assert all(len(spot["hourly_conditions"]) == len(comparison["weather"]["hours"]) for spot in comparison["spots"])
    print("Lambda forecast refresh, live weather and scientific analysis checks passed")
print("Lambda health, manual horizon and structured error checks passed")
