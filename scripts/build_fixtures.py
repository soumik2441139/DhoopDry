"""Synthetic development examples; never mount these as production responses."""
import json
from pathlib import Path

root = Path(__file__).resolve().parents[1] / "fixtures"
root.mkdir(exist_ok=True)
stamp = "2026-01-01T10:00:00Z"
provenance = {"classification": "synthetic_fixture", "source": "DhoopDry test fixture", "retrieved_at": stamp, "dataset_resolution_m": None, "dataset_age_hours": None, "details": "Fabricated for development"}
location = {"latitude": 20.2961, "longitude": 85.8245}
spots = [{"spot_id": sid, "name": name, "type": kind, "observer_height_m": height, "geometry_assumptions": ["Synthetic unobstructed example"], "location": location} for sid, name, kind, height in [("roof", "Rooftop", "rooftop", 12), ("balcony", "Balcony", "balcony", 4)]]
request = {"location": location, "forecast_hours": 24, "spots": spots}
hour = {"timestamp": stamp, "temperature_c": 28, "relative_humidity_pct": 60, "dew_point_c": 19, "wind_speed_mps": 2, "wind_direction_deg": 90, "cloud_cover_pct": 20, "precipitation_mm": 0, "precipitation_probability_pct": 10, "direct_radiation_wm2": 500, "diffuse_radiation_wm2": 100, "solar_irradiance_wm2": 600}
result = {"recommendation": {"spot_id": "roof", "window_start": stamp, "window_end": "2026-01-01T15:00:00Z", "explanation": "Synthetic illustration only"}, "spots": [{"spot_id": s["spot_id"], "relative_opportunity_score": score, "hourly_exposure": [{"timestamp": stamp, "sunlit": True, "incoming_radiation_wm2": 600, "integrated_energy_whm2": 600}], "geometry_assumptions": s["geometry_assumptions"]} for s, score in zip(spots, [0.8, 0.5])], "weather": {"location": location, "source_timestamp": stamp, "retrieved_at": stamp, "hours": [hour], "radiation_temporal_basis": "preceding_hour_average", "provenance": provenance, "quality_notes": ["Synthetic fixture"]}, "provenance": [provenance], "model": {"model_version": "synthetic-fixture", "validation_status": "unvalidated"}, "uncertainty": {"explanation": "No scientific inference performed", "missing_inputs": [], "drying_time_status": "unavailable"}, "cache_status": "bypass"}
error = lambda code, message: {"code": code, "message": message, "request_id": "synthetic-request", "retryable": code == "provider_timeout"}
data = {"analysis_request": request, "analysis_success": result, "job_accepted": {"job_id": "synthetic-job", "poll_url": "/api/v1/jobs/synthetic-job", "status": "queued"}, "job_completed": {"job_id": "synthetic-job", "status": "completed", "result": result}, "job_failed": {"job_id": "synthetic-job", "status": "failed", "error": error("scientific_failure", "Synthetic failure")}, "missing_building_geometry": error("missing_geometry", "No building data in synthetic coverage"), "weather_provider_failure": error("missing_weather_data", "Synthetic weather source unavailable"), "skyscan_profile": {"profile_id": "synthetic-profile", "horizon": {"samples": [{"azimuth_deg": 0, "elevation_deg": 10}], "geometry_provenance": provenance, "resolution_deg": 10, "sky_view_factor": None, "missing_data": [], "cache_status": "bypass", "model_version": "synthetic-fixture"}, "warnings": ["Synthetic fixture"], "geometry_provenance": provenance}, "validation_summary": {"evidence": []}}
for name, value in data.items():
    (root / f"{name}.json").write_text(json.dumps({"fixture_label": "SYNTHETIC DEVELOPMENT DATA — NOT LIVE", "data": value}, indent=2) + "\n")

comparison = {k: v for k, v in result.items() if k != "recommendation"}
comparison["comparison"] = {
    "status": "clear_winner", "winner_spot_id": "roof", "shade_unknown": False,
    "window": {
        "start": "2026-01-01T07:00:00Z", "end": stamp,
        "rain": {"peak_hourly_rain_chance_pct": 0, "chance_coverage": "complete", "rain_possible": False},
    },
    "desired_deadline": None, "explanation": "Synthetic illustration only",
}
comparison["weather"] = {
    **result["weather"],
    "hours": [{**hour, "timestamp": f"2026-01-01T{h:02d}:00:00Z", "precipitation_probability_pct": 0}
              for h in (8, 9, 10)],
}
comparison["spots"] = [
    {**spot, "geometry_evidence": "synthetic", "geometry_provenance": provenance,
     "daylight_hours": 3, "daylight_hours_with_horizon": 3,
     "hourly_exposure": [{**spot["hourly_exposure"][0], "timestamp": hour["timestamp"]}
                         for hour in comparison["weather"]["hours"]],
     "hourly_conditions": [
         {"timestamp": hour["timestamp"], "solar_position_timestamp": f"2026-01-01T{7+i:02d}:30:00Z",
          "solar_visibility": "direct_visible", "horizon_angle_deg": 0, "received_direct_wm2": 500,
          "received_diffuse_wm2": 100, "radiation_data_available": True, "open_sky_fallback": False,
          "relative_hourly_suitability": round((spot["relative_opportunity_score"] or 0) + (i-1) * 0.05, 2)}
         for i, hour in enumerate(comparison["weather"]["hours"])
     ]}
    for spot in result["spots"]
]
(root / "comparison_success.json").write_text(json.dumps(
    {"fixture_label": "SYNTHETIC DEVELOPMENT DATA — NOT LIVE", "data": comparison}, indent=2,
) + "\n")
