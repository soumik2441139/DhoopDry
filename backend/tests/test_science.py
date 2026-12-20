from datetime import UTC, datetime, timedelta, timezone
from math import isclose

import pytest

from app.cache.local import LocalCache, key_for
from app.drying.engine import adjusted_radiation, analyze, vpd_kpa
from app.horizon.engine import angle_at, obstruction_angle, profile
from app.schemas.generated import (
    AnalysisRequest,
    DataProvenance,
    GeoLocation,
    ObstructionSample,
    WeatherForecast,
    WeatherHour,
)
from app.solar.engine import day_events, positions, sunrise_sunset


def test_vpd_and_invalid_inputs():
    assert isclose(vpd_kpa(20, 50), 1.169, rel_tol=0.01)
    assert vpd_kpa(20, 100) == 0
    with pytest.raises(ValueError):
        vpd_kpa(20, 101)


def test_horizon_interpolation_and_shadow():
    samples = [ObstructionSample(azimuth_deg=350, elevation_deg=10), ObstructionSample(azimuth_deg=10, elevation_deg=30)]
    assert angle_at(samples, 0) == 20
    assert isclose(obstruction_angle(10, 0, 10), 45)
    lit, radiation = adjusted_radiation(500, 100, 15, 10, 0.5)
    shaded, shaded_radiation = adjusted_radiation(500, 100, 15, 20, 0.5)
    assert lit is True and shaded is False
    assert radiation == 550 and shaded_radiation == 50
    assert adjusted_radiation(500, 100, -1, 0, 1) == (False, 0)
    assert adjusted_radiation(None, 100, 30, 0, 1) == (None, None)


def test_solar_reference_and_sunrise():
    location = GeoLocation(latitude=0, longitude=0)
    noon = datetime(2026, 3, 20, 12, tzinfo=UTC)
    midnight = noon - timedelta(hours=12)
    result = positions(location, [noon, midnight])
    assert result[0].elevation_deg > 85
    assert result[1].elevation_deg < 0
    transit = sunrise_sunset(location, noon)
    assert transit.sunrise < transit.transit < transit.sunset


def test_spa_published_reference_and_offset_equivalence():
    # NREL/TP-560-34302 Appendix A.4. DhoopDry uses default altitude and pressure,
    # hence the wider tolerance for apparent zenith than the SPA example itself.
    location = GeoLocation(latitude=39.742476, longitude=-105.1786)
    local = datetime(2003, 10, 17, 12, 30, 30, tzinfo=timezone(timedelta(hours=-7)))
    first, second = positions(location, [local, local.astimezone(UTC)])
    assert first == second
    assert first.zenith_deg == pytest.approx(50.11162, abs=0.04)
    assert first.azimuth_deg == pytest.approx(194.34024, abs=0.02)
    assert first.zenith_deg + first.elevation_deg == pytest.approx(90)


def test_solar_events_dateline_and_polar_night():
    today = datetime(2026, 12, 21, 2, tzinfo=UTC)
    day = day_events(GeoLocation(latitude=0, longitude=179), [today])[0]
    assert day.sunrise < day.solar_noon < day.sunset
    assert day.sunrise.date() == (today - timedelta(days=1)).date()
    polar = day_events(GeoLocation(latitude=85, longitude=0), [today])[0]
    assert polar.sunrise is None and polar.sunset is None


def test_cache_key_and_expiry():
    assert key_for("horizon", {"height": 2}) != key_for("horizon", {"height": 3})
    cache = LocalCache()
    cache.put("x", 1, 0)
    assert cache.get("x") is None


def test_profile_and_relative_ranking():
    when = datetime(2026, 3, 20, 12, tzinfo=UTC)
    location = GeoLocation(latitude=0, longitude=0)
    provenance = DataProvenance(classification="synthetic_fixture", source="unit test", retrieved_at=when)
    hour = WeatherHour(timestamp=when, temperature_c=30, relative_humidity_pct=50, dew_point_c=18,
                       wind_speed_mps=2, wind_direction_deg=0, cloud_cover_pct=0, precipitation_mm=0,
                       precipitation_probability_pct=0, direct_radiation_wm2=500,
                       diffuse_radiation_wm2=100, solar_irradiance_wm2=600)
    forecast = WeatherForecast(location=location, source_timestamp=when, retrieved_at=when, hours=[hour],
                               radiation_temporal_basis="preceding_hour_average", provenance=provenance, quality_notes=[])
    low = profile([ObstructionSample(azimuth_deg=0, elevation_deg=0)])
    high = profile([ObstructionSample(azimuth_deg=0, elevation_deg=89)])
    request = AnalysisRequest(location=location, forecast_hours=1, spots=[
        {"spot_id": "clear", "name": "Clear", "type": "rooftop", "observer_height_m": 5, "geometry_assumptions": [], "horizon_profile": low.model_dump()},
        {"spot_id": "blocked", "name": "Blocked", "type": "balcony", "observer_height_m": 2, "geometry_assumptions": [], "horizon_profile": high.model_dump()},
    ])
    result = analyze(request, forecast, "miss")
    assert result.recommendation.spot_id == "clear"
    assert result.spots[0].relative_opportunity_score > result.spots[1].relative_opportunity_score
    clear_score = result.spots[0].relative_opportunity_score
    assert 0 < clear_score < 1
    assert analyze(request.model_copy(update={"spots": request.spots[:1]}), forecast, "miss").spots[0].relative_opportunity_score == clear_score
    original = request.spots[0]
    unknown = original.model_copy(update={"spot_id": "unknown", "horizon_profile": None})
    twin = original.model_copy(update={"spot_id": "twin", "observer_height_m": 12})
    combined = analyze(request.model_copy(update={"spots": [original, unknown, twin]}), forecast, "miss")
    assert combined.spots[0].relative_opportunity_score == combined.spots[2].relative_opportunity_score
    assert combined.spots[1].hourly_exposure[0].sunlit is None
    assert "unknown: horizon geometry" in combined.uncertainty.missing_inputs
    assert isclose(combined.spots[1].relative_opportunity_score, clear_score)

    for changes in ({"relative_humidity_pct": 90}, {"temperature_c": 15}, {"wind_speed_mps": 0},
                    {"precipitation_mm": 3, "precipitation_probability_pct": 80}):
        changed = forecast.model_copy(update={"hours": [hour.model_copy(update=changes)]})
        assert 0 <= analyze(request, changed, "miss").spots[0].relative_opportunity_score < clear_score
    wet = forecast.model_copy(update={"hours": [hour.model_copy(update={"precipitation_probability_pct": 100})]})
    assert analyze(request, wet, "miss").spots[0].relative_opportunity_score == 0
    assert result.uncertainty.drying_time_status == "unavailable"
    forecast.hours[0].direct_radiation_wm2 = None
    with pytest.raises(ValueError, match="No supported daylight"):
        analyze(request, forecast, "miss")
