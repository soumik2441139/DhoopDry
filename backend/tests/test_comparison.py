from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from app.drying.engine import compare
from app.horizon.engine import profile
from app.main import app
from app.schemas.generated import AnalysisRequest, GeoLocation, ObstructionSample, WeatherForecast, WeatherHour

FIRST = datetime(2026, 1, 1, 7, tzinfo=UTC)
LOCATION = GeoLocation(latitude=20.2961, longitude=85.8245)


def body(hours=6, deadline=None):
    return AnalysisRequest(
        location=LOCATION, forecast_hours=hours, desired_deadline=deadline, spots=[
            {"spot_id": name, "name": name, "type": kind, "observer_height_m": 3, "geometry_assumptions": []}
            for name, kind in [("roof", "rooftop"), ("balcony", "balcony")]
        ],
    )


def weather(direct, chances=None, precipitation=None):
    hours = [
        WeatherHour(timestamp=FIRST + timedelta(hours=i), temperature_c=25, relative_humidity_pct=50,
                    dew_point_c=14, wind_speed_mps=2, wind_direction_deg=0, cloud_cover_pct=0,
                    precipitation_mm=precipitation[i] if precipitation is not None else 0,
                    precipitation_probability_pct=chances[i] if chances is not None else 0,
                    direct_radiation_wm2=value, diffuse_radiation_wm2=0, solar_irradiance_wm2=value)
        for i, value in enumerate(direct)
    ]
    return WeatherForecast(
        location=LOCATION, source_timestamp=FIRST, retrieved_at=FIRST, hours=hours,
        radiation_temporal_basis="preceding_hour_average", quality_notes=[],
        provenance={"classification": "synthetic_fixture", "source": "fixed forecast", "retrieved_at": FIRST},
    )


@pytest.fixture(autouse=True)
def daylight(monkeypatch):
    def positions(location, times):
        return [SimpleNamespace(azimuth_deg=90 if time.hour < 9 else 270, elevation_deg=30)
                for time in times]

    monkeypatch.setattr("app.drying.engine.positions", positions)


@pytest.mark.parametrize(("radiation", "block_balcony", "status"), [
    (500, False, "no_clear_winner"),
    (16, True, "no_clear_winner"),
    (500, True, "clear_winner"),
])
def test_compare_exact_near_clear_and_order_independence(radiation, block_balcony, status):
    request = body()
    if block_balcony:
        request.spots[1].horizon_profile = profile([ObstructionSample(azimuth_deg=0, elevation_deg=45)])
    forecast = weather([radiation] * 6)
    result = compare(request, forecast, "bypass")
    assert result.comparison.status == status
    assert result.comparison.winner_spot_id == ("roof" if status == "clear_winner" else None)
    assert result.comparison.shade_unknown
    assert result.comparison.window.start == FIRST - timedelta(hours=1)
    if radiation == 16:
        assert f"{result.spots[0].relative_opportunity_score:.2f}" != f"{result.spots[1].relative_opportunity_score:.2f}"
    request.spots.reverse()
    assert compare(request, forecast, "bypass").comparison == result.comparison


def test_display_rounding_does_not_turn_a_clear_win_into_a_tie():
    request = body()
    request.spots[1].horizon_profile = profile([ObstructionSample(azimuth_deg=0, elevation_deg=45)])
    forecast = weather([40] * 6)
    for hour in forecast.hours:
        hour.relative_humidity_pct = 99
    result = compare(request, forecast, "bypass")
    assert {f"{spot.relative_opportunity_score:.2f}" for spot in result.spots} == {"0.02"}
    assert result.comparison.winner_spot_id == "roof"


def test_tied_spots_with_different_best_windows_have_no_shared_window():
    request = body()
    for spot, (east, west) in zip(request.spots, [(45, 0), (0, 45)]):
        spot.horizon_profile = profile([
            ObstructionSample(azimuth_deg=90, elevation_deg=east),
            ObstructionSample(azimuth_deg=270, elevation_deg=west),
        ])
    result = compare(request, weather([500] * 6), "bypass")
    assert result.spots[0].relative_opportunity_score == result.spots[1].relative_opportunity_score
    assert result.comparison.status == "no_clear_winner"
    assert result.comparison.winner_spot_id is None
    assert result.comparison.window is None
    assert not result.comparison.shade_unknown


@pytest.mark.parametrize(("chances", "amounts", "peak", "coverage", "possible"), [
    ([0, 0, 0], [0, 0, 0], 0, "complete", False),
    ([0, 60, 20], [0, 0.2, 0], 60, "complete", True),
    ([0, None, 25], [0, None, 0], 25, "partial", True),
    ([None, None, None], [None, None, None], None, "unavailable", False),
    ([None, None, None], [0, 0.2, 0], None, "unavailable", True),
])
def test_peak_probability_within_window(chances, amounts, peak, coverage, possible):
    result = compare(
        body(deadline="2026-01-01T09:00:00Z"),
        weather([500] * 6, chances + [100] * 3, amounts + [1] * 3), "bypass",
    )
    assert result.comparison.window.rain.model_dump() == {
        "peak_hourly_rain_chance_pct": peak, "chance_coverage": coverage, "rain_possible": possible,
    }


def test_inclusive_deadline_excludes_better_later_window_and_missing_hours():
    forecast = weather([50] * 3 + [500] * 3)
    uncapped = compare(body(), forecast, "bypass")
    assert uncapped.comparison.window.end == FIRST + timedelta(hours=5)
    capped = compare(body(deadline="2026-01-01T14:30:00+05:30"), forecast, "bypass")
    assert capped.comparison.window.end == FIRST + timedelta(hours=2)
    assert capped.spots[0].relative_opportunity_score < uncapped.spots[0].relative_opportunity_score
    too_early = compare(body(deadline="2026-01-01T08:59:00Z"), forecast, "bypass")
    assert too_early.comparison.status == "no_suitable_window"
    assert too_early.comparison.window is None and too_early.comparison.winner_spot_id is None
    assert all(spot.relative_opportunity_score is None for spot in too_early.spots)
    gap = forecast.model_copy(update={"hours": [forecast.hours[0], *forecast.hours[2:]]})
    assert compare(body(deadline="2026-01-01T09:00:00Z"), gap, "bypass").comparison.window is None


def test_api_old_clients_and_new_structured_response():
    forecast = weather([500] * 6)

    class FixedWeather:
        async def forecast(self, location, hours):
            return forecast, "bypass"

    original = app.state.weather
    app.state.weather = FixedWeather()
    try:
        client = TestClient(app)
        payload = body().model_dump(mode="json")
        legacy = client.post("/api/v1/analyze", json=payload)
        assert legacy.status_code == 200 and "recommendation" in legacy.json()
        assert "comparison" not in legacy.json()
        current = client.post("/api/v1/compare", json=payload)
        assert current.status_code == 200 and current.json()["comparison"]["winner_spot_id"] is None
        assert "recommendation" not in current.json()
        payload["desired_deadline"] = "2026-01-01T08:00:00Z"
        no_window = client.post("/api/v1/compare", json=payload)
        assert no_window.status_code == 200
        assert no_window.json()["comparison"]["status"] == "no_suitable_window"
        payload["desired_deadline"] = "2026-01-01T08:00:00"
        assert client.post("/api/v1/compare", json=payload).status_code == 422
    finally:
        app.state.weather = original
