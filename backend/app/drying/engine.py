"""Relative opportunity model; no calibrated drying-duration prediction."""
from datetime import datetime, timedelta
from itertools import pairwise
from math import cos, exp, radians

from app.horizon.engine import AUTOSHADOW_MODEL, profile_angle_at
from app.schemas.generated import (
    AnalysisRequest,
    AnalysisResult,
    ComparisonResult,
    ComparisonSpotResult,
    DataProvenance,
    DryingSpotResult,
    DryingWindow,
    HorizonProfile,
    HourlyConditions,
    ModelMetadata,
    Recommendation,
    SolarExposure,
    SolarPosition,
    SpotComparison,
    UncertaintyMetadata,
    WeatherForecast,
    WeatherHour,
    WindowRain,
)
from app.solar.engine import day_events, positions

MODEL_VERSION = "opportunity-heuristic-2"
# Reference conditions: 1 kPa VPD, 2 m/s wind, 400 W/m² received, dry.
REFERENCE_INDEX = 4.0
HOUR = timedelta(hours=1)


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
    """Preserve the original response shape for existing synchronous and queued clients."""
    result, legacy_recommendation = _evaluate(request, forecast, cache_status, legacy=True)
    if legacy_recommendation is None:
        raise ValueError("No supported daylight weather window")
    return AnalysisResult(
        recommendation=legacy_recommendation,
        spots=[DryingSpotResult(
            spot_id=spot.spot_id, relative_opportunity_score=spot.relative_opportunity_score,
            hourly_exposure=spot.hourly_exposure, geometry_assumptions=spot.geometry_assumptions,
        ) for spot in result.spots],
        weather=result.weather,
        provenance=result.provenance, model=result.model, uncertainty=result.uncertainty,
        cache_status=result.cache_status,
    )


def compare(
    request: AnalysisRequest, forecast: WeatherForecast, cache_status: str, *, as_of: datetime | None = None,
) -> ComparisonResult:
    return _evaluate(request, forecast, cache_status, as_of=as_of)[0]


def _evaluate(
    request: AnalysisRequest, forecast: WeatherForecast, cache_status: str, *, legacy: bool = False,
    as_of: datetime | None = None,
) -> tuple[ComparisonResult, Recommendation | None]:
    if not request.spots:
        raise ValueError("At least one drying spot is required")
    if len({spot.spot_id for spot in request.spots}) != len(request.spots):
        raise ValueError("Spot identifiers must be unique")
    if not forecast.hours:
        raise ValueError("Forecast has no hours")
    results = []
    rankings = []
    lower_bounds = {}
    missing = []
    unknown_shade = set()
    window_hours = min(3, len(forecast.hours) if legacy and request.desired_deadline is None else request.forecast_hours)
    eligible = [
        start for start in range(len(forecast.hours) - window_hours + 1)
        if (as_of is None or forecast.hours[start].timestamp - HOUR >= as_of)
        and (request.desired_deadline is None
            or forecast.hours[start + window_hours - 1].timestamp <= request.desired_deadline)
        and all(right.timestamp - left.timestamp == HOUR
                for left, right in pairwise(forecast.hours[start:start + window_hours]))
    ]
    provenance: list[DataProvenance] = [forecast.provenance]
    for spot in request.spots:
        location = spot.location or request.location
        midpoints = [h.timestamp - HOUR / 2 for h in forecast.hours]
        solar_positions = positions(location, midpoints + ([as_of] if as_of is not None else []))
        sun = solar_positions[:len(midpoints)]
        # Directional angles are already measured at the observer. A terrain
        # provider uses height above ground when constructing those angles.
        horizon = spot.horizon_profile
        if horizon and not horizon.samples and horizon.model_version != AUTOSHADOW_MODEL:
            horizon = None
        if horizon is None:
            missing.append(f"{spot.spot_id}: horizon geometry")
            unknown_shade.add(spot.spot_id)
        else:
            provenance.append(horizon.geometry_provenance)
            missing.extend(f"{spot.spot_id}: {item}" for item in (horizon.missing_data or []))
            if horizon.sky_view_factor is None:
                missing.append(f"{spot.spot_id}: diffuse sky obstruction")
        exposure = []
        horizon_angles = []
        index_values = []
        lower_indices = []
        daylight = []
        sky_view = horizon.sky_view_factor if horizon else None
        for hour, position in zip(forecast.hours, sun):
            horizon_angle = profile_angle_at(horizon, position.azimuth_deg) if horizon else None
            horizon_angles.append(horizon_angle)
            if horizon and horizon_angle is None and position.elevation_deg > 0:
                reason = ("unsupported AutoShadow solar direction" if horizon.model_version == AUTOSHADOW_MODEL
                          else "unsupported solar direction")
                missing.append(f"{spot.spot_id}: {reason}")
                unknown_shade.add(spot.spot_id)
            sunlit, radiation = adjusted_radiation(hour.direct_radiation_wm2, hour.diffuse_radiation_wm2,
                                                   position.elevation_deg, horizon_angle,
                                                   horizon.sky_view_factor if horizon else None)
            exposure.append(SolarExposure(timestamp=hour.timestamp, sunlit=sunlit,
                                          incoming_radiation_wm2=radiation,
                                          integrated_energy_whm2=radiation))
            daylight.append(position.elevation_deg > 0)
            if not daylight[-1]:
                index_values.append(0.0)
                lower_indices.append(0.0)
                continue
            if (hour.temperature_c is None or hour.relative_humidity_pct is None
                    or hour.wind_speed_mps is None or radiation is None):
                missing.append(f"{spot.spot_id}: weather or radiation for {hour.timestamp.isoformat()}")
                index_values.append(None)
                lower_indices.append(0.0)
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
            raw_index = vapour_deficit * wind_factor * solar_factor * rain_factor
            index_values.append(raw_index)
            if not legacy and (horizon_angle is None or sky_view is None):
                # Unsupported components can contribute anywhere from zero to their open-sky value.
                # Retain known direct and diffuse components independently.
                known_direct = hour.direct_radiation_wm2 if sunlit else 0.0
                known_diffuse = hour.diffuse_radiation_wm2 * sky_view if sky_view is not None else 0.0
                known_solar_factor = 1 + (known_direct + known_diffuse) / 400
                lower_indices.append(vapour_deficit * wind_factor * known_solar_factor * rain_factor)
                if known_solar_factor < solar_factor:
                    unknown_shade.add(spot.spot_id)
            else:
                lower_indices.append(raw_index)
        windows = {}
        lower_windows = []
        for start in eligible:
            stop = start + window_hours
            block = index_values[start:stop]
            if not any(daylight[start:stop]) or any(value is None for value in block):
                continue
            windows[start] = sum(block) / window_hours
            lower_windows.append(sum(lower_indices[start:stop]) / window_hours)
        best = max(windows.values(), default=None)
        if best is not None:
            rankings.append((best, spot.spot_id, {start for start, value in windows.items() if value == best}))
            lower_bounds[spot.spot_id] = max(lower_windows)
        hourly_conditions = [
            _hourly_conditions(hour, is_day, angle, position, sky_view, raw, sample.incoming_radiation_wm2,
                               spot.orientation_deg)
            for hour, position, is_day, angle, raw, sample
            in zip(forecast.hours, sun, daylight, horizon_angles, index_values, exposure)
        ] if not legacy else []
        supported = sum(is_day and angle is not None for is_day, angle in zip(daylight, horizon_angles))
        results.append(ComparisonSpotResult(
            spot_id=spot.spot_id, relative_opportunity_score=_suitability(best), hourly_exposure=exposure,
            geometry_assumptions=spot.geometry_assumptions, hourly_conditions=hourly_conditions,
            geometry_evidence=_geometry_evidence(horizon, sum(daylight), supported),
            geometry_provenance=horizon.geometry_provenance if horizon else None,
            daylight_hours=sum(daylight), daylight_hours_with_horizon=supported,
            solar_trajectory=sun if not legacy else None,
            solar_at_analysis=solar_positions[-1] if as_of is not None and not legacy else None,
            solar_day_events=day_events(location, [p.timestamp for p in sun]) if not legacy else None,
            applied_horizon=horizon if not legacy else None,
        ))
    comparison, legacy_recommendation = _select(
        rankings, lower_bounds, forecast, window_hours, request.desired_deadline, unknown_shade, legacy,
    )
    result = ComparisonResult(
        comparison=comparison, spots=results, weather=forecast, provenance=provenance,
        model=ModelMetadata(model_version=MODEL_VERSION, validation_status="unvalidated"),
        uncertainty=UncertaintyMetadata(
            explanation="The score estimates suitability on a fixed scale. Geometry and missing weather limit "
                        "confidence. Drying time and fabric moisture loss have not been calibrated.",
            missing_inputs=sorted(set(missing)), drying_time_status="unavailable",
        ),
        cache_status=cache_status,
    )
    return result, legacy_recommendation


def _suitability(raw: float | None) -> float | None:
    return None if raw is None else raw / (raw + REFERENCE_INDEX)


def _geometry_evidence(horizon: HorizonProfile | None, daylight: int, supported: int) -> str:
    if horizon is None:
        return "weather_only"
    provenance = horizon.geometry_provenance
    if provenance.classification == "synthetic_fixture":
        return "synthetic"
    if daylight and not supported:
        return "insufficient"
    if horizon.model_version == AUTOSHADOW_MODEL:
        return "autoshadow"
    if horizon.model_version == "horizon-dsm-1":
        return "terrain"
    return "manual" if provenance.classification in ("sensor_estimated", "manually_configured") else "dataset"


def _hourly_conditions(
    hour: WeatherHour, daylight: bool, angle: float | None,
    position: SolarPosition, sky_view: float | None, raw: float | None,
    scoring_radiation: float | None, orientation: float | None,
) -> HourlyConditions:
    available = hour.direct_radiation_wm2 is not None and hour.diffuse_radiation_wm2 is not None
    if not daylight:
        visibility, direct, diffuse = "night", 0.0, 0.0
    else:
        visibility = ("visibility_unknown" if angle is None else
                      "direct_visible" if position.elevation_deg > angle else "obstructed")
        direct = 0.0 if visibility == "obstructed" else hour.direct_radiation_wm2 if angle is not None else None
        diffuse = (hour.diffuse_radiation_wm2 * sky_view
                   if hour.diffuse_radiation_wm2 is not None and sky_view is not None else None)
    local_total = direct + diffuse if direct is not None and diffuse is not None else None
    vertical_direct = None
    if orientation is not None:
        if visibility in ("night", "obstructed"):
            vertical_direct = 0.0
        elif visibility == "direct_visible" and hour.direct_normal_irradiance_wm2 is not None:
            incidence = cos(radians(position.elevation_deg)) * cos(radians(position.azimuth_deg - orientation))
            vertical_direct = hour.direct_normal_irradiance_wm2 * max(0.0, incidence)
    deficit = None
    if (hour.temperature_c is not None and -80 <= hour.temperature_c <= 70
            and hour.relative_humidity_pct is not None):
        deficit = vpd_kpa(hour.temperature_c, hour.relative_humidity_pct)
    return HourlyConditions(
        timestamp=hour.timestamp, solar_position_timestamp=position.timestamp, solar_visibility=visibility,
        horizon_angle_deg=angle if daylight else None, received_direct_wm2=direct, received_diffuse_wm2=diffuse,
        radiation_data_available=available, open_sky_fallback=daylight and available and (angle is None or sky_view is None),
        relative_hourly_suitability=_suitability(raw),
        estimated_local_horizontal_wm2=local_total,
        horizontal_fallback_wm2=scoring_radiation if local_total is None else None,
        estimated_vertical_direct_wm2=vertical_direct,
        vapour_pressure_deficit_kpa=deficit,
    )


def _select(
    rankings: list[tuple[float, str, set[int]]], lower_bounds: dict[str, float],
    forecast: WeatherForecast, window_hours: int,
    deadline: datetime | None, unknown_shade: set[str], legacy: bool,
) -> tuple[SpotComparison, Recommendation | None]:
    if not rankings:
        return SpotComparison(
            status="no_suitable_window", winner_spot_id=None, window=None, desired_deadline=deadline,
            shade_unknown=bool(unknown_shade), explanation="The forecast has no complete daylight window that fits.",
        ), None
    maximum, leading_id, leading_starts = min(rankings, key=lambda entry: (-entry[0], entry[1]))
    threshold = (maximum if legacy else max(lower_bounds.values())) * 0.95
    contenders = [entry for entry in rankings if entry[0] >= threshold]
    shared = set.intersection(*(entry[2] for entry in contenders))
    close = len(contenders) > 1
    shade_unknown = any(entry[1] in unknown_shade for entry in contenders)
    explanation = ("Available evidence does not clearly distinguish the leading spots."
                   if close else "This spot has the highest estimated opportunity for the forecast window.")
    if close and not shared:
        explanation += " The leading spots have different best windows."
    if shade_unknown:
        if legacy:
            explanation += " Unsupported sunlight directions use an open-sky estimate and may receive less sunlight."
        else:
            explanation += " Scores and times use open-sky estimates where shade evidence is missing."
            if close:
                explanation += " Local shade could change the order of these spots."
    window = _window(forecast, min(shared), window_hours) if shared else None
    comparison = SpotComparison(
        status="no_clear_winner" if close else "clear_winner", winner_spot_id=None if close else leading_id,
        window=window, shade_unknown=shade_unknown, desired_deadline=deadline, explanation=explanation,
    )
    fallback = None
    if legacy:
        legacy_window = window or _window(forecast, min(leading_starts), window_hours)
        fallback = Recommendation(spot_id=leading_id, window_start=legacy_window.start,
                                  window_end=legacy_window.end, explanation=explanation)
    return comparison, fallback


def _window(forecast: WeatherForecast, start: int, duration: int) -> DryingWindow:
    hours = forecast.hours[start:start + duration]
    chances = [hour.precipitation_probability_pct for hour in hours if hour.precipitation_probability_pct is not None]
    peak = max(chances, default=None)
    return DryingWindow(
        start=hours[0].timestamp - HOUR, end=hours[-1].timestamp,
        rain=WindowRain(
            peak_hourly_rain_chance_pct=peak,
            chance_coverage="complete" if len(chances) == len(hours) else "partial" if chances else "unavailable",
            rain_possible=(peak or 0) > 0 or any((hour.precipitation_mm or 0) > 0 for hour in hours),
        ),
    )
