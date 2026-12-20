"""Independent scientific drying-engine and astronomical regression tests."""

from datetime import UTC, datetime, timedelta
from math import asin, atan2, cos, degrees, exp, radians, sin

import pytest

from app.drying.engine import REFERENCE_INDEX, adjusted_radiation, analyze, compare, vpd_kpa
from app.horizon.engine import profile
from app.schemas.generated import (
    AnalysisRequest,
    DataProvenance,
    GeoLocation,
    ObstructionSample,
    WeatherForecast,
    WeatherHour,
)
from app.solar.engine import positions


def _make_forecast(
    location: GeoLocation,
    start: datetime,
    hours: int = 6,
    *,
    temp_c: float = 22.0,
    rh_pct: float = 55.0,
    wind_mps: float = 2.5,
    direct_wm2: float = 450.0,
    diffuse_wm2: float = 120.0,
    precip_mm: float = 0.0,
    precip_prob_pct: float = 0.0,
) -> WeatherForecast:
    rows = [
        WeatherHour(
            timestamp=start + timedelta(hours=i),
            temperature_c=temp_c,
            relative_humidity_pct=rh_pct,
            dew_point_c=temp_c - (100 - rh_pct) / 5.0,
            wind_speed_mps=wind_mps,
            wind_direction_deg=180.0,
            cloud_cover_pct=20.0,
            precipitation_mm=precip_mm,
            precipitation_probability_pct=precip_prob_pct,
            direct_radiation_wm2=direct_wm2,
            diffuse_radiation_wm2=diffuse_wm2,
            solar_irradiance_wm2=direct_wm2 + diffuse_wm2,
        )
        for i in range(hours)
    ]
    return WeatherForecast(
        location=location,
        source_timestamp=start,
        retrieved_at=start,
        hours=rows,
        radiation_temporal_basis="preceding_hour_average",
        provenance=DataProvenance(classification="synthetic_fixture", source="validation", retrieved_at=start),
        quality_notes=[],
    )


def _open_rooftop_spot(spot_id: str = "rooftop"):
    return {
        "spot_id": spot_id,
        "name": "Open Rooftop",
        "type": "rooftop",
        "observer_height_m": 10.0,
        "geometry_assumptions": [],
        "horizon_profile": profile([ObstructionSample(azimuth_deg=az, elevation_deg=0.0) for az in range(0, 360, 30)]).model_dump(),
    }


def _shaded_balcony_spot(spot_id: str = "balcony", south_elev_deg: float = 55.0):
    samples = [
        ObstructionSample(azimuth_deg=az, elevation_deg=south_elev_deg if 120 <= az <= 240 else 15.0)
        for az in range(0, 360, 30)
    ]
    return {
        "spot_id": spot_id,
        "name": "South-Blocked Balcony",
        "type": "balcony",
        "observer_height_m": 3.0,
        "geometry_assumptions": [],
        "horizon_profile": profile(samples).model_dump(),
    }


def test_astronomical_solar_position_against_independent_spencer_reference():
    """Compare pvlib-backed solar positions against independent Spencer/Duffie-Beckman solar equations."""
    # Delhi at winter solstice solar noon (~06:51 UTC) and summer solstice solar noon (~06:53 UTC)
    delhi = GeoLocation(latitude=28.6139, longitude=77.2090)
    for dt in (datetime(2025, 12, 21, 6, 51, tzinfo=UTC), datetime(2025, 6, 21, 6, 53, tzinfo=UTC)):
        pos = positions(delhi, [dt])[0]
        doy = dt.timetuple().tm_yday
        gamma = 2 * 3.141592653589793 * (doy - 1) / 365.0
        decl = (
            0.006918
            - 0.399912 * cos(gamma)
            + 0.070257 * sin(gamma)
            - 0.006758 * cos(2 * gamma)
            + 0.000907 * sin(2 * gamma)
            - 0.002697 * cos(3 * gamma)
            + 0.00148 * sin(3 * gamma)
        )
        eq_time_min = 229.18 * (
            0.000075
            + 0.001868 * cos(gamma)
            - 0.032077 * sin(gamma)
            - 0.014615 * cos(2 * gamma)
            - 0.040849 * sin(2 * gamma)
        )
        solar_time_min = dt.hour * 60 + dt.minute + 4 * delhi.longitude + eq_time_min
        hour_angle = radians((solar_time_min / 4.0) - 180.0)
        lat_r = radians(delhi.latitude)
        sin_elev = sin(lat_r) * sin(decl) + cos(lat_r) * cos(decl) * cos(hour_angle)
        ref_elev = degrees(asin(sin_elev))
        assert pos.elevation_deg == pytest.approx(ref_elev, abs=1.0)
        assert 165.0 < pos.azimuth_deg < 195.0


def test_vpd_monotonicity_and_fao56_formula():
    """Verify VPD matches FAO-56 formula and increases with temperature / decreases with RH."""
    for t_c, rh in [(10.0, 80.0), (20.0, 50.0), (30.0, 30.0)]:
        es = 0.6108 * exp(17.27 * t_c / (t_c + 237.3))
        expected = es * (1.0 - rh / 100.0)
        assert vpd_kpa(t_c, rh) == pytest.approx(expected, rel=1e-12)

    rh_scores = [vpd_kpa(20.0, rh) for rh in (20, 40, 60, 80, 100)]
    assert rh_scores == sorted(rh_scores, reverse=True)
    assert rh_scores[-1] == 0.0

    t_scores = [vpd_kpa(t, 50.0) for t in (5, 15, 25, 35)]
    assert t_scores == sorted(t_scores)


def test_physical_monotonicity_humidity_vpd_wind_and_rain():
    """Higher humidity lowers score; higher VPD and wind raise score; rain penalizes."""
    delhi = GeoLocation(latitude=28.6139, longitude=77.2090)
    # Winter noon window (05:00..10:00 UTC -> 10:30..15:30 IST)
    start = datetime(2025, 12, 21, 5, 0, tzinfo=UTC)

    def score_for(**kwargs) -> float:
        forecast = _make_forecast(delhi, start, hours=6, **kwargs)
        req = AnalysisRequest(location=delhi, forecast_hours=6, spots=[_open_rooftop_spot()])
        return compare(req, forecast, "bypass").spots[0].relative_opportunity_score

    # 1. Higher humidity reduces drying potential
    s_rh = [score_for(rh_pct=rh) for rh in (30.0, 50.0, 70.0, 90.0)]
    assert all(a > b for a, b in zip(s_rh, s_rh[1:]))

    # 2. Higher temperature (higher VPD at fixed RH) increases drying potential
    s_temp = [score_for(temp_c=t) for t in (10.0, 18.0, 26.0, 34.0)]
    assert all(a < b for a, b in zip(s_temp, s_temp[1:]))

    # 3. Increased airflow improves evaporation up to 10 m/s cap
    s_wind = [score_for(wind_mps=w) for w in (0.0, 2.0, 5.0, 10.0)]
    assert all(a < b for a, b in zip(s_wind, s_wind[1:]))
    assert score_for(wind_mps=15.0) == pytest.approx(score_for(wind_mps=10.0))

    # 4. Rainfall penalizes outdoor drying
    s_dry = score_for(precip_mm=0.0, precip_prob_pct=0.0)
    s_prob = score_for(precip_mm=0.0, precip_prob_pct=60.0)
    s_rain = score_for(precip_mm=2.0, precip_prob_pct=80.0)
    s_downpour = score_for(precip_mm=5.0, precip_prob_pct=100.0)
    assert s_dry > s_prob > s_rain > s_downpour == 0.0


def test_obstruction_blocks_direct_but_preserves_diffuse_radiation():
    """Shaded spots lose direct radiation while retaining SVF-scaled diffuse radiation."""
    sunlit, rad_lit = adjusted_radiation(500.0, 150.0, solar_elevation=30.0, horizon_elevation=10.0, sky_view=0.8)
    shaded, rad_shade = adjusted_radiation(500.0, 150.0, solar_elevation=30.0, horizon_elevation=45.0, sky_view=0.8)
    assert sunlit is True and shaded is False
    assert rad_lit == pytest.approx(500.0 + 150.0 * 0.8)
    assert rad_shade == pytest.approx(150.0 * 0.8)
    assert rad_shade > 0.0


def test_rooftop_vs_obstructed_balcony_and_no_score_saturation():
    """Open rooftop beats shaded balcony in winter, and best spot does not saturate to 1.00."""
    delhi = GeoLocation(latitude=28.6139, longitude=77.2090)
    start = datetime(2025, 12, 21, 5, 0, tzinfo=UTC)
    forecast = _make_forecast(delhi, start, hours=6, temp_c=20.0, rh_pct=50.0, wind_mps=2.0, direct_wm2=450.0, diffuse_wm2=120.0)
    req = AnalysisRequest(
        location=delhi,
        forecast_hours=6,
        spots=[_open_rooftop_spot(), _shaded_balcony_spot(south_elev_deg=55.0)],
    )
    res = compare(req, forecast, "bypass")
    roof, balcony = res.spots
    assert res.comparison.status == "clear_winner"
    assert res.comparison.winner_spot_id == "rooftop"
    assert 0.0 < balcony.relative_opportunity_score < roof.relative_opportunity_score < 0.95
    assert round(roof.relative_opportunity_score, 2) < 1.00

    # Regression check: single-spot request must give identical score (not normalized to 1.0)
    single = compare(req.model_copy(update={"spots": [req.spots[0]]}), forecast, "bypass")
    assert single.spots[0].relative_opportunity_score == pytest.approx(roof.relative_opportunity_score)


def test_missing_geometry_never_claims_confirmed_open_sky():
    """Spot without horizon geometry must report unknown visibility and open_sky_fallback=True."""
    delhi = GeoLocation(latitude=28.6139, longitude=77.2090)
    start = datetime(2025, 12, 21, 5, 0, tzinfo=UTC)
    forecast = _make_forecast(delhi, start, hours=6)
    weather_only_spot = {
        "spot_id": "unknown_spot",
        "name": "Unknown Horizon Spot",
        "type": "custom",
        "observer_height_m": 2.0,
        "geometry_assumptions": [],
        "horizon_profile": None,
    }
    req = AnalysisRequest(location=delhi, forecast_hours=6, spots=[weather_only_spot])
    res = compare(req, forecast, "bypass")
    spot = res.spots[0]
    assert spot.geometry_evidence == "weather_only"
    assert spot.daylight_hours > 0
    assert spot.daylight_hours_with_horizon == 0
    assert res.comparison.shade_unknown is True
    assert "unknown_spot: horizon geometry" in res.uncertainty.missing_inputs
    assert all(
        hc.solar_visibility == "visibility_unknown" and hc.open_sky_fallback is True and hc.received_direct_wm2 is None
        for hc in spot.hourly_conditions
        if hc.solar_visibility != "night"
    )
    assert all(exp_item.sunlit is None for exp_item in spot.hourly_exposure)
    assert 0.0 <= spot.relative_opportunity_score < 1.0
    assert REFERENCE_INDEX == 4.0
