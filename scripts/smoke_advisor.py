"""One opt-in staging Advisor inference from a real scientific comparison."""
import os

import httpx


def main():
    if os.getenv("DHOOPDRY_APPROVED_BEDROCK_SMOKE") != "true":
        raise SystemExit("Set DHOOPDRY_APPROVED_BEDROCK_SMOKE=true only after paid inference is approved.")
    base = os.environ["BACKEND_URL"].rstrip("/")
    point = {"latitude": 20.2961, "longitude": 85.8245}
    request = {
        "location": point, "forecast_hours": 24,
        "spots": [{"spot_id": "rooftop", "name": "Rooftop", "type": "rooftop", "observer_height_m": 12,
                   "geometry_assumptions": []}],
    }
    with httpx.Client(timeout=32) as client:
        result = client.post(f"{base}/api/v1/compare", params={"include_advisor": "true"}, json=request)
        result.raise_for_status()
        comparison = result.json()
        if comparison["weather"]["provenance"]["classification"] != "weather_model":
            raise SystemExit("The analysis does not contain a weather-model forecast.")
        if not comparison.get("advisor_reference"):
            raise SystemExit("No Advisor reference was issued.")
        response = client.post(f"{base}/api/v1/advisor", json={
            "analysis_reference": comparison["advisor_reference"], "topic": "reliability",
        })
        response.raise_for_status()
        answer = response.json()
        if answer["comparison"] != comparison["comparison"]:
            raise SystemExit("Advisor altered the scientific comparison.")
        if answer["generation_source"] != "bedrock":
            raise SystemExit("Advisor returned the deterministic fallback.")
        print(f"Verified Bedrock response with {len(answer['reasons'])} grounded reasons, model {answer['model_id']}")


if __name__ == "__main__":
    main()
