"""Relative opportunity model; no calibrated drying-duration prediction."""
from datetime import timedelta
from math import exp

from app.horizon.engine import angle_at
from app.schemas.generated import (
    AnalysisRequest,
    AnalysisResult,
    DataProvenance,
    DryingSpotResult,
    ModelMetadata,
    Recommendation,
    SolarExposure,
    UncertaintyMetadata,
    WeatherForecast,
)
from app.solar.engine import positions

MODEL_VERSION = "opportunity-heuristic-1"


def vpd_kpa(temperature_c: float, humidity_pct: float) -> float:
    if not -80 <= temperature_c <= 70 or not 0 <= humidity_pct <= 100:
        raise ValueError("Temperature or humidity outside supported range")
    saturation = 0.6108 * exp(17.27 * temperature_c / (temperature_c + 237.3))
    return saturation * (1 - humidity_pct / 100)


def adjusted_radiation(direct_horizontal: float | None, diffuse: float | None,
                       solar_elevation: float, horizon_elevation: float | None,
                       sky_view: float | None) -> tuple[bool | None, float | None]:
    if solar_elevation <= 0:
        return False, 0.0
    if direct_horizontal is None or diffuse is None:
        return None, None
    sunlit = None if horizon_elevation is None else solar_elevation > horizon_elevation
    # Input direct radiation is horizontal, not DNI. Cloud effects are already in provider values.
    direct = direct_horizontal if sunlit is not False else 0.0
    return sunlit, max(0.0, direct + diffuse * (sky_view if sky_view is not None else 1.0))


def analyze(request: AnalysisRequest, forecast: WeatherForecast, cache_status: str) -> AnalysisResult:
    if not request.spots:
        raise ValueError("At least one drying spot is required")
    if len({spot.spot_id for spot in request.spots}) != len(request.spots):
        raise ValueError("Spot identifiers must be unique")
    if not forecast.hours:
        raise ValueError("Forecast has no hours")
    results = []
    rankings = []
    missing = []
    provenance: list[DataProvenance] = [forecast.provenance]
    for spot in request.spots:
        location = spot.location or request.location
        sun = positions(location, [h.timestamp - timedelta(minutes=30) for h in forecast.hours])
        horizon = spot.horizon_profile
        if horizon is None:
            missing.append(f"{spot.spot_id}: horizon geometry")
        else:
            provenance.append(horizon.geometry_provenance)
        exposure = []
        index_values = []
        for hour, position in zip(forecast.hours, sun):
            horizon_angle = angle_at(horizon.samples, position.azimuth_deg) if horizon else None
            sunlit, radiation = adjusted_radiation(hour.direct_radiation_wm2, hour.diffuse_radiation_wm2,
                                                   position.elevation_deg, horizon_angle,
                                                   horizon.sky_view_factor if horizon else None)
            exposure.append(SolarExposure(timestamp=hour.timestamp, sunlit=sunlit,
                                          incoming_radiation_wm2=radiation,
                                          integrated_energy_whm2=radiation))
            if (hour.temperature_c is None or hour.relative_humidity_pct is None
                    or hour.wind_speed_mps is None or radiation is None):
                missing.append(f"{spot.spot_id}: weather or radiation for {hour.timestamp.isoformat()}")
                index_values.append(None)
                continue
            vapour_deficit = vpd_kpa(hour.temperature_c, hour.relative_humidity_pct)
            wind_factor = 1 + min(hour.wind_speed_mps, 10) / 2
            solar_factor = 1 + radiation / 400
            rain = hour.precipitation_mm
            rain_probability = hour.precipitation_probability_pct
            # Shelter affects rain suitability only when explicitly configured by user.
            sheltered = bool(spot.overhead_obstruction and "shelter" in spot.overhead_obstruction.lower())
            if rain is None or rain_probability is None:
                rain_factor = 0.5
                missing.append(f"{spot.spot_id}: precipitation evidence")
            elif sheltered:
                rain_factor = 0.75 if rain > 0 else 1.0
            else:
                rain_factor = max(0.0, 1 - rain_probability / 100) * (0.1 if rain > 0 else 1.0)
            index_values.append(vapour_deficit * wind_factor * solar_factor * rain_factor if position.elevation_deg > 0 else 0.0)
        windows = []
        for start in range(len(index_values)):
            block = index_values[start:start + 3]
            if not block or any(value is None for value in block):
                continue
            if max(block) <= 0:
                continue
            windows.append((sum(block) / len(block), start, len(block)))
        best = max(windows, default=None)
        rankings.append((best[0] if best else None, spot.spot_id, best))
        results.append(DryingSpotResult(spot_id=spot.spot_id, relative_opportunity_score=None,
                                        hourly_exposure=exposure, geometry_assumptions=spot.geometry_assumptions))
    available = [item for item in rankings if item[0] is not None]
    if not available:
        raise ValueError("No supported daylight weather window")
    maximum = max(item[0] for item in available)
    for result, ranking in zip(results, rankings):
        result.relative_opportunity_score = ranking[0] / maximum if ranking[0] is not None and maximum > 0 else None
    winner = max(available, key=lambda item: item[0])
    _, winner_id, best = winner
    assert best is not None
    start = forecast.hours[best[1]].timestamp - timedelta(hours=1)
    end = forecast.hours[min(best[1] + best[2] - 1, len(forecast.hours) - 1)].timestamp
    close = len(available) > 1 and sorted((item[0] for item in available), reverse=True)[1] >= maximum * 0.95
    explanation = ("Available evidence does not clearly distinguish the spots; " if close else "Highest relative daylight opportunity; ") + "weather, VPD, wind, sunlight and precipitation were considered. This is not a drying-time prediction."
    return AnalysisResult(recommendation=Recommendation(spot_id=winner_id, window_start=start, window_end=end,
                                                        explanation=explanation), spots=results, weather=forecast,
                          provenance=provenance, model=ModelMetadata(model_version=MODEL_VERSION, validation_status="unvalidated"),
                          uncertainty=UncertaintyMetadata(explanation="Heuristic opportunity index; geometry, fabric and moisture effects are not empirically calibrated.",
                                                          missing_inputs=sorted(set(missing)), drying_time_status="unavailable"),
                          cache_status=cache_status)
