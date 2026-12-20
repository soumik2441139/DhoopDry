from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from app.drying.engine import compare
from app.horizon.engine import profile
from app.main import app
from app.schemas.generated import (
    AnalysisRequest,
    GeoLocation,
    ObstructionSample,
    SolarPosition,
    WeatherForecast,
    WeatherHour,
)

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
        return [SolarPosition(timestamp=time, azimuth_deg=90 if time.hour < 9 else 270, elevation_deg=30)
                for time in times]

    monkeypatch.setattr("app.drying.engine.positions", positions)


@pytest.mark.parametrize(("radiation", "block_balcony", "status"), [
    (500, False, "no_clear_winner"),
    (16, True, "no_clear_winner"),
    (500, True, "no_clear_winner"),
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
    if block_balcony:
        assert result.spots[0].relative_opportunity_score > result.spots[1].relative_opportunity_score
        assert "Local shade could change the order" in result.comparison.explanation
    request.spots.reverse()
    assert compare(request, forecast, "bypass").comparison == result.comparison


def test_display_rounding_does_not_turn_a_clear_win_into_a_tie():
    request = body()
    request.spots[0].horizon_profile = profile([ObstructionSample(azimuth_deg=0, elevation_deg=0)])
    request.spots[1].horizon_profile = profile([ObstructionSample(azimuth_deg=0, elevation_deg=45)])
    forecast = weather([40] * 6)
    for hour in forecast.hours:
        hour.relative_humidity_pct = 99
    result = compare(request, forecast, "bypass")
    assert {f"{spot.relative_opportunity_score:.2f}" for spot in result.spots} == {"0.02"}
    assert result.comparison.winner_spot_id == "roof"


def test_unknown_diffuse_cannot_make_a_spot_win():
    request = body()
    blocked = profile([ObstructionSample(azimuth_deg=0, elevation_deg=60)]).model_copy(
        update={"sky_view_factor": 0.25},
    )
    request.spots[0].horizon_profile = blocked.model_copy(update={"sky_view_factor": None})
    request.spots[1].horizon_profile = blocked
    forecast = weather([0] * 6)
    for hour in forecast.hours:
        hour.diffuse_radiation_wm2 = 400

    result = compare(request, forecast, "bypass")

    assert result.spots[0].relative_opportunity_score > result.spots[1].relative_opportunity_score
    assert result.comparison.shade_unknown
    assert result.comparison.status == "no_clear_winner"


def test_weather_only_spot_can_win_when_rain_protection_outweighs_unknown_sun():
    request = body()
    request.spots[1].overhead_obstruction = "shelter"
    result = compare(request, weather([500] * 6, [80] * 6, [1] * 6), "bypass")

    assert result.comparison.status == "clear_winner"
    assert result.comparison.winner_spot_id == "balcony"
    assert result.comparison.shade_unknown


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


def test_hourly_scores_and_components_follow_forecast_and_visibility(monkeypatch):
    def positions(location, times):
        return [SolarPosition(timestamp=time, azimuth_deg=180, elevation_deg=-5 if i == 0 else 30)
                for i, time in enumerate(times)]

    monkeypatch.setattr("app.drying.engine.positions", positions)
    request = body()
    request.spots[1].horizon_profile = profile([ObstructionSample(azimuth_deg=180, elevation_deg=45)])
    forecast = weather([500, 100, 500, 500, 500, 500])
    forecast.hours[-1].diffuse_radiation_wm2 = None
    result = compare(request, forecast, "bypass")
    roof, shade = result.spots
    assert roof.hourly_conditions[0].solar_visibility == "night"
    assert roof.hourly_conditions[0].relative_hourly_suitability == 0
    assert roof.hourly_conditions[1].solar_visibility == "visibility_unknown"
    assert roof.hourly_conditions[1].received_direct_wm2 is None
    assert roof.hourly_conditions[1].open_sky_fallback
    assert roof.hourly_conditions[1].horizontal_fallback_wm2 == 100
    assert roof.hourly_conditions[1].estimated_local_horizontal_wm2 is None
    assert roof.hourly_conditions[0].estimated_local_horizontal_wm2 == 0
    assert len(roof.solar_trajectory) == len(forecast.hours)
    assert roof.solar_trajectory[1].azimuth_deg == 180
    assert roof.hourly_conditions[2].relative_hourly_suitability > roof.hourly_conditions[1].relative_hourly_suitability
    assert roof.hourly_conditions[2].solar_position_timestamp == forecast.hours[2].timestamp - timedelta(minutes=30)
    assert shade.hourly_conditions[2].solar_visibility == "obstructed"
    assert shade.hourly_conditions[2].received_direct_wm2 == 0
    assert not shade.hourly_conditions[-1].radiation_data_available
    assert shade.hourly_conditions[-1].relative_hourly_suitability is None
    assert roof.daylight_hours_with_horizon == 0 and shade.daylight_hours_with_horizon == 5


def test_east_west_vertical_diagnostic_does_not_change_horizontal_ranking():
    request = body()
    clear = profile([ObstructionSample(azimuth_deg=az, elevation_deg=0) for az in (0, 90, 180, 270)])
    for spot, orientation in zip(request.spots, (90, 270)):
        spot.horizon_profile = clear
        spot.orientation_deg = orientation
    forecast = weather([300] * 6)
    for hour in forecast.hours:
        hour.direct_normal_irradiance_wm2 = 600
        hour.diffuse_radiation_wm2 = 90
    east, west = compare(request, forecast, "bypass").spots
    assert east.hourly_conditions[0].estimated_vertical_direct_wm2 == pytest.approx(519.615)
    assert west.hourly_conditions[0].estimated_vertical_direct_wm2 == 0
    assert west.hourly_conditions[-1].estimated_vertical_direct_wm2 == pytest.approx(519.615)
    assert east.relative_opportunity_score == west.relative_opportunity_score
    assert east.hourly_conditions[0].estimated_local_horizontal_wm2 == 390


def test_sparse_skyscan_profile_preserves_raw_measurements_and_missing_arcs():
    client = TestClient(app)
    response = client.post("/api/v1/skyscan/profile?preserve_gaps=true&measured_at=2026-01-01T07:00:00Z", json={
        "location": LOCATION.model_dump(),
        "samples": [{"azimuth_deg": az, "elevation_deg": 7} for az in (0, 40, 80)],
        "measurement_uncertainty_deg": 3, "orientation_calibration": "true north per map",
    })
    assert response.status_code == 200, response.text
    horizon = response.json()["horizon"]
    assert [sample["azimuth_deg"] for sample in horizon["samples"]] == [0, 40, 80]
    assert [sample["uncertainty_deg"] for sample in horizon["samples"]] == [3, 3, 3]
    assert horizon["sky_view_factor"] is None
    assert "2026-01-01T07:00:00+00:00" in horizon["geometry_provenance"]["details"]
    saved = app.state.profiles.get(response.json()["profile_id"])
    from app.horizon.engine import profile_angle_at

    assert profile_angle_at(saved, 20) == 7
    assert profile_angle_at(saved, 180) is None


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


def test_current_hour_can_be_shown_but_started_windows_are_filtered():
    forecast = weather([500] * 3 + [50] * 3)
    as_of = FIRST - timedelta(minutes=30)
    comparison = compare(body(), forecast, "bypass", as_of=as_of)
    assert comparison.comparison.window.start == FIRST
    assert len(comparison.spots[0].hourly_conditions) == 6

    deadline = FIRST + timedelta(hours=2)
    too_early = compare(body(deadline=deadline), forecast, "bypass", as_of=as_of)
    assert too_early.comparison.status == "no_suitable_window"
    assert too_early.comparison.window is None
    assert compare(body(deadline=deadline), forecast, "bypass", as_of=FIRST - timedelta(hours=1)).comparison.window


def test_api_old_clients_and_new_structured_response():
    forecast = weather([500] * 6)
    next_hour = datetime.now(UTC).replace(minute=0, second=0, microsecond=0) + timedelta(hours=1)
    for index, hour in enumerate(forecast.hours, start=1):
        hour.timestamp = next_hour + timedelta(hours=index)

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
        assert datetime.fromisoformat(current.json()["comparison"]["window"]["start"]) == next_hour
        assert "recommendation" not in current.json()
        payload["desired_deadline"] = "2026-01-01T08:00:00Z"
        no_window = client.post("/api/v1/compare", json=payload)
        assert no_window.status_code == 200
        assert no_window.json()["comparison"]["status"] == "no_suitable_window"
        payload["desired_deadline"] = "2026-01-01T08:00:00"
        assert client.post("/api/v1/compare", json=payload).status_code == 422
    finally:
        app.state.weather = original
