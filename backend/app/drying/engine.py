"""Relative opportunity model; no calibrated drying-duration prediction."""
from datetime import timedelta
from math import exp

from app.horizon.engine import AUTOSHADOW_MODEL, profile_angle_at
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

MODEL_VERSION = "opportunity-heuristic-2"
# Reference conditions: 1 kPa VPD, 2 m/s wind, 400 W/m² received, dry.
REFERENCE_INDEX = 4.0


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
        # Directional angles are already measured at the observer. A terrain
        # provider uses height above ground when constructing those angles.
        horizon = spot.horizon_profile
        if horizon and not horizon.samples and horizon.model_version != AUTOSHADOW_MODEL:
            horizon = None
        if horizon is None:
            missing.append(f"{spot.spot_id}: horizon geometry")
        else:
            provenance.append(horizon.geometry_provenance)
            missing.extend(f"{spot.spot_id}: {item}" for item in horizon.missing_data)
            if horizon.sky_view_factor is None:
                missing.append(f"{spot.spot_id}: diffuse sky obstruction")
        exposure = []
        index_values = []
        daylight = []
        for hour, position in zip(forecast.hours, sun):
            horizon_angle = profile_angle_at(horizon, position.azimuth_deg) if horizon else None
            if horizon and horizon.model_version == AUTOSHADOW_MODEL and horizon_angle is None and position.elevation_deg > 0:
                missing.append(f"{spot.spot_id}: unsupported AutoShadow solar direction")
            sunlit, radiation = adjusted_radiation(hour.direct_radiation_wm2, hour.diffuse_radiation_wm2,
                                                   position.elevation_deg, horizon_angle,
                                                   horizon.sky_view_factor if horizon else None)
            exposure.append(SolarExposure(timestamp=hour.timestamp, sunlit=sunlit,
                                          incoming_radiation_wm2=radiation,
                                          integrated_energy_whm2=radiation))
            daylight.append(position.elevation_deg > 0)
            if not daylight[-1]:
                index_values.append(0.0)
                continue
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
            if rain is None or (rain_probability is None and not sheltered):
                missing.append(f"{spot.spot_id}: precipitation evidence")
            if sheltered:
                rain_factor = 0.75 if rain is not None and rain > 0 else 1.0
            else:
                rain_factor = (1 - (rain_probability or 0) / 100) * (0.1 if rain is not None and rain > 0 else 1.0)
            index_values.append(vapour_deficit * wind_factor * solar_factor * rain_factor)
        windows = []
        window_hours = min(3, len(index_values))
        for start in range(len(index_values) - window_hours + 1):
            stop = start + window_hours
            block = index_values[start:stop]
            if not any(daylight[start:stop]) or any(value is None for value in block):
                continue
            if forecast.hours[stop - 1].timestamp - forecast.hours[start].timestamp != timedelta(hours=window_hours - 1):
                continue
            windows.append((sum(block) / window_hours, start, window_hours))
        best = max(windows, key=lambda window: window[0], default=None)
        rankings.append((best[0] if best else None, spot.spot_id, best))
        score = None if best is None else best[0] / (best[0] + REFERENCE_INDEX)
        results.append(DryingSpotResult(spot_id=spot.spot_id, relative_opportunity_score=score,
                                        hourly_exposure=exposure, geometry_assumptions=spot.geometry_assumptions))
    available = [item for item in rankings if item[0] is not None]
    if not available:
        raise ValueError("No supported daylight weather window")
    winner = max(available, key=lambda item: item[0])
    maximum, winner_id, best = winner
    assert best is not None
    start = forecast.hours[best[1]].timestamp - timedelta(hours=1)
    end = forecast.hours[min(best[1] + best[2] - 1, len(forecast.hours) - 1)].timestamp
    close = len(available) > 1 and sorted((item[0] for item in available), reverse=True)[1] >= maximum * 0.95
    explanation = ("Available evidence does not clearly distinguish the leading spots. " if close else
                   "This spot has the highest estimated opportunity for the forecast window. ")
    explanation += "Warmer, drier air, wind and received solar radiation raise the estimate. Rain reduces it."
    if any(item.endswith(": horizon geometry") for item in missing):
        explanation += " Spots without a horizon use an open-sky estimate and may receive less sunlight."
    if any(item.endswith(": unsupported AutoShadow solar direction") for item in missing):
        explanation += " Unsupported AutoShadow directions have unknown sunlight status and use an open-sky radiation estimate."
    return AnalysisResult(recommendation=Recommendation(spot_id=winner_id, window_start=start, window_end=end,
                                                        explanation=explanation), spots=results, weather=forecast,
                          provenance=provenance, model=ModelMetadata(model_version=MODEL_VERSION, validation_status="unvalidated"),
                          uncertainty=UncertaintyMetadata(explanation="The score estimates suitability on a fixed scale. Geometry and missing weather limit confidence. Drying time and fabric moisture loss have not been calibrated.",
                                                          missing_inputs=sorted(set(missing)), drying_time_status="unavailable"),
                          cache_status=cache_status)
