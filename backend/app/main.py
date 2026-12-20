"""Contract-compatible synchronous scientific API."""
import logging
import os
import time
from datetime import UTC, datetime, timedelta
from math import isfinite
from uuid import uuid4

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import AwareDatetime, ValidationError
from starlette.concurrency import run_in_threadpool

from app.cache.aws import CacheStorageError, DynamoWeatherCache
from app.core.advisor import STORAGE_ERRORS
from app.core.advisor import from_environment as advisor_from_environment
from app.core.profiles import ProfileStorageError, repository_from_environment
from app.horizon.engine import MAX_SKYSCAN_GAP, SPARSE_SKYSCAN_MODEL, angle_at, profile, sky_view_factor
from app.horizon.terrain import TerrainService, TerrainUnavailable
from app.schemas.generated import (
    AdvisorRequest,
    AdvisorResponse,
    AnalysisRequest,
    AnalysisResult,
    ComparisonResult,
    GeoLocation,
    HorizonEvidence,
    HorizonProfile,
    HorizonRequest,
    ObstructionSample,
    SkyScanProfile,
    SkyScanRequest,
    ValidationSummary,
    WeatherForecast,
)
from app.weather.open_meteo import OpenMeteoWeather, WeatherFailure
from app.workers.jobs import AnalysisJobs, JobConflict

app = FastAPI(title="DhoopDry", version="1.0.0")
allowed_origins = ([origin.strip() for origin in os.getenv("ALLOWED_ORIGINS", "").split(",") if origin.strip()]
                   if os.getenv("APP_ENV") == "production" else ["http://localhost:5173", "http://127.0.0.1:5173"])
app.add_middleware(CORSMiddleware, allow_origins=allowed_origins,
                   allow_methods=["GET", "POST"], allow_headers=["Content-Type", "X-Request-ID", "Prefer", "Idempotency-Key"],
                   expose_headers=["X-Request-ID"])
if os.getenv("APP_ENV") == "production":
    if not os.getenv("DYNAMODB_WEATHER_CACHE_TABLE"):
        raise RuntimeError("DYNAMODB_WEATHER_CACHE_TABLE is required in production")
    weather_cache = DynamoWeatherCache(os.environ["DYNAMODB_WEATHER_CACHE_TABLE"])
else:
    weather_cache = None
app.state.weather = OpenMeteoWeather(cache=weather_cache)
app.state.profiles = repository_from_environment()
app.state.jobs = AnalysisJobs() if os.getenv("QUEUE_URL") else None
app.state.terrain = TerrainService.from_environment()
app.state.advisor = advisor_from_environment()
app.state.last_weather_success = None
logger = logging.getLogger(__name__)


@app.middleware("http")
async def request_limits_and_logging(request: Request, call_next):
    request_id = request.headers.get("x-request-id", "")
    if not (request_id and len(request_id) <= 64 and all(c.isascii() and (c.isalnum() or c in "-_") for c in request_id)):
        request_id = str(uuid4())
    request.state.request_id = request_id
    if request.method in ("POST", "PUT", "PATCH"):
        length = request.headers.get("content-length")
        if length and (not length.isdecimal() or int(length) > 65536):
            return failure(request, "invalid_horizon_configuration", "Request body exceeds 64 KiB", 413)
        body = await request.body()
        if len(body) > 65536:
            return failure(request, "invalid_horizon_configuration", "Request body exceeds 64 KiB", 413)
    started = time.monotonic()
    response = await call_next(request)
    response.headers["X-Request-ID"] = request_id
    route = getattr(request.scope.get("route"), "path", "unmatched")
    if route == "/api/v1/advisor" or (route == "/api/v1/compare" and "include_advisor" in request.query_params):
        response.headers["Cache-Control"] = "no-store"
    logger.info("request_complete method=%s route=%s status=%s duration_ms=%d request_id=%s",
                request.method, route, response.status_code, round((time.monotonic() - started) * 1000), request_id)
    return response


def failure(request: Request, code: str, message: str, status: int, retryable: bool = False) -> JSONResponse:
    return JSONResponse(status_code=status, content={"code": code, "message": message,
                        "request_id": getattr(request.state, "request_id", None) or str(uuid4()), "retryable": retryable})


@app.exception_handler(RequestValidationError)
async def validation_error(request: Request, exc: RequestValidationError):
    if any("desired_deadline" in error["loc"] for error in exc.errors()):
        return failure(request, "invalid_horizon_configuration", "The deadline requires a valid timestamp with timezone", 422)
    code = "invalid_coordinates" if any("latitude" in str(e["loc"]) or "longitude" in str(e["loc"]) for e in exc.errors()) else "invalid_horizon_configuration"
    return failure(request, code, "Invalid request parameters", 422)


@app.exception_handler(WeatherFailure)
async def weather_error(request: Request, exc: WeatherFailure):
    return failure(request, exc.code, str(exc), exc.status, exc.retryable)


@app.exception_handler(ProfileStorageError)
async def profile_storage_error(request: Request, exc: ProfileStorageError):
    return failure(request, "infrastructure_failure", "Profile storage unavailable", 503, True)


@app.exception_handler(CacheStorageError)
async def cache_storage_error(request: Request, exc: CacheStorageError):
    return failure(request, "infrastructure_failure", "Weather cache unavailable", 503, True)


@app.exception_handler(Exception)
async def unexpected_error(request: Request, exc: Exception):
    logger.error("request_failed category=%s request_id=%s", type(exc).__name__,
                 getattr(request.state, "request_id", None))
    return failure(request, "infrastructure_failure", "Internal service error", 500, True)


@app.get("/health")
def health():
    return {"status": "live"}


@app.get("/ready")
def ready(request: Request):
    last = app.state.last_weather_success
    if last is None or (datetime.now(UTC) - last).total_seconds() > 900:
        return failure(request, "infrastructure_failure", "Weather provider has not been verified recently", 503, True)
    return {"status": "ready", "dependencies": {"weather": True}}


@app.get("/api/v1/weather", response_model=WeatherForecast)
async def weather(request: Request, latitude: float, longitude: float, forecast_hours: int):
    try:
        location = GeoLocation(latitude=latitude, longitude=longitude)
    except ValidationError:
        return failure(request, "invalid_coordinates", "Latitude or longitude is invalid", 422)
    if not 1 <= forecast_hours <= 168:
        return failure(request, "invalid_horizon_configuration", "forecast_hours must be 1–168", 422)
    forecast, _ = await app.state.weather.forecast(location, forecast_hours)
    app.state.last_weather_success = datetime.now(UTC)
    return forecast


@app.post("/api/v1/horizon", response_model=HorizonProfile)
def horizon(request: Request, body: HorizonRequest):
    if (body.terrain_radius_m > 10000 or body.azimuth_resolution_deg < 1
            or len(body.obstruction_samples or []) > 72):
        return failure(request, "invalid_horizon_configuration", "Geometry request exceeds processing limits", 422)
    if body.geometry_source == "building":
        return building_horizon(request, body, detailed=False)
    if body.geometry_source == "terrain" or (body.geometry_source == "combined" and not body.obstruction_samples):
        try:
            return app.state.terrain.horizon(body)
        except TerrainUnavailable as exc:
            return failure(request, "missing_geometry", str(exc), 503, exc.retryable)
        except ValueError as exc:
            return failure(request, "invalid_horizon_configuration", str(exc), 422)
    if not body.obstruction_samples:
        return failure(request, "missing_geometry", "Manual horizon samples are required", 503)
    try:
        source = profile(body.obstruction_samples)
        azimuths = range(0, 360, max(1, round(body.azimuth_resolution_deg)))
        source.samples = [ObstructionSample(azimuth_deg=float(az), elevation_deg=angle_at(source.samples, az)) for az in azimuths]
        source.resolution_deg = 360 / len(source.samples)
        source.sky_view_factor = sky_view_factor(source.samples)
        source.missing_data = ["terrain", "buildings"]
        return source
    except ValueError:
        return failure(request, "invalid_horizon_configuration", "Invalid directional samples", 422)


@app.post("/api/v1/horizon/evidence", response_model=HorizonEvidence)
def horizon_evidence(request: Request, body: HorizonRequest):
    if body.geometry_source != "building":
        return failure(request, "invalid_horizon_configuration", "Directional evidence requires AutoShadow", 422)
    return building_horizon(request, body, detailed=True)


def building_horizon(request: Request, body: HorizonRequest, *, detailed: bool):
    # Native libraries load only on an explicit AutoShadow request.
    from app.horizon.autoshadow.provider import BuildingsUnavailable
    from app.horizon.autoshadow.service import configured_service

    try:
        service = configured_service(os.getenv("DHOOPDRY_BUILDING_CATALOG", ""))
        result = service.evidence(body, app.state.terrain)
        return result if detailed else result.profile
    except BuildingsUnavailable as exc:
        return failure(request, "missing_geometry", str(exc), 503)
    except ValueError as exc:
        return failure(request, "invalid_horizon_configuration", str(exc), 422)


@app.post("/api/v1/skyscan/profile", response_model=SkyScanProfile)
def skyscan(
    request: Request, body: SkyScanRequest, preserve_gaps: bool = False, measured_at: AwareDatetime | None = None,
):
    if not 3 <= len(body.samples) <= 72:
        return failure(request, "invalid_horizon_configuration", "Three to 72 directional samples are required", 422)
    if not isfinite(body.measurement_uncertainty_deg):
        return failure(request, "invalid_horizon_configuration", "Measurement uncertainty must be finite", 422)
    try:
        horizon_profile = profile(body.samples, source="skyscan")
    except ValueError as exc:
        return failure(request, "invalid_horizon_configuration", str(exc), 422)
    warnings = ["Smartphone measurement uncertainty is user supplied and unvalidated"]
    azimuths = [sample.azimuth_deg for sample in horizon_profile.samples]
    gaps = [(right - left) % 360 for left, right in zip(azimuths, azimuths[1:] + [azimuths[0]])]
    incomplete = max(gaps) > MAX_SKYSCAN_GAP
    measured = horizon_profile.samples
    gridded = [ObstructionSample(azimuth_deg=float(az), elevation_deg=angle_at(measured, az))
               for az in range(0, 360, 5)] if not (preserve_gaps and incomplete) else []
    if preserve_gaps:
        if measured_at and measured_at > datetime.now(UTC) + timedelta(minutes=5):
            return failure(request, "invalid_horizon_configuration", "SkyScan measurement time is in the future", 422)
        horizon_profile.samples = [
            sample.model_copy(update={
                "uncertainty_deg": max(body.measurement_uncertainty_deg, sample.uncertainty_deg or 0),
            }) for sample in measured
        ]
        horizon_profile.model_version = SPARSE_SKYSCAN_MODEL
        horizon_profile.geometry_provenance.details = (
            f"User-supplied skyline angles. Measured: {measured_at.isoformat() if measured_at else 'unspecified'}. "
            f"Orientation calibration {'supplied by user' if body.orientation_calibration else 'unspecified'}."
        )
    else:
        horizon_profile.samples = gridded
        horizon_profile.resolution_deg = 5
    horizon_profile.sky_view_factor = sky_view_factor(gridded)
    if incomplete:
        gap_message = ("SkyScan has unmeasured arcs wider than 90 degrees" if preserve_gaps else
                       "Directional coverage has gaps wider than 90 degrees; interpolation is uncertain")
        warnings.append(gap_message)
        horizon_profile.missing_data = [gap_message]
    identifier = app.state.profiles.create(horizon_profile)
    if body.measurement_uncertainty_deg > 5:
        warnings.append("High angular measurement uncertainty")
    if body.orientation_calibration is None:
        warnings.append("No orientation calibration supplied")
    return SkyScanProfile(profile_id=identifier, horizon=horizon_profile, warnings=warnings,
                          geometry_provenance=horizon_profile.geometry_provenance)


@app.post("/api/v1/analyze", response_model=AnalysisResult)
async def analyze(request: Request, body: AnalysisRequest):
    return await run_analysis(request, body, compare_spots=False)


@app.post("/api/v1/compare", response_model=ComparisonResult)
async def compare(
    request: Request, body: AnalysisRequest, resolve_geometry: bool = False, include_advisor: bool = False,
):
    return await run_analysis(request, body, compare_spots=True, resolve_geometry=resolve_geometry,
                              include_advisor=include_advisor)


@app.post("/api/v1/advisor", response_model=AdvisorResponse)
def drying_advisor(request: Request, body: AdvisorRequest):
    if app.state.advisor is None:
        return failure(request, "not_implemented", "Drying advice is disabled", 503)
    try:
        result = app.state.advisor.explain(body, request.state.request_id)
    except STORAGE_ERRORS:
        return failure(request, "infrastructure_failure", "Drying advice is temporarily unavailable", 503, True)
    if result is None:
        return failure(request, "unknown_job", "Run a new comparison to refresh the drying advice", 404)
    return result


def resolve_spot_geometry(body: AnalysisRequest) -> set[str]:
    """Fill only absent profiles, preserving spot-specific and saved measurements."""
    terrain = app.state.terrain
    catalog = os.getenv("DHOOPDRY_BUILDING_CATALOG", "")
    resolved = set()
    deadline = time.monotonic() + 3
    for spot in body.spots:
        if time.monotonic() >= deadline:
            logger.info("automatic_geometry_budget_exhausted")
            break
        if spot.horizon_profile is not None:
            continue
        query = HorizonRequest(location=spot.location or body.location, observer_height_m=spot.observer_height_m,
                               geometry_source="building", terrain_radius_m=300, azimuth_resolution_deg=10)
        if catalog:
            from app.horizon.autoshadow.provider import BuildingsUnavailable
            from app.horizon.autoshadow.service import configured_service

            try:
                profile = configured_service(catalog).horizon(query, terrain)
                if profile.samples:
                    spot.horizon_profile = profile
                    resolved.add(spot.spot_id)
                    continue
            except (BuildingsUnavailable, ValueError):
                logger.info("automatic_building_horizon_unavailable")
        if terrain.factory is not None and spot.terrain_observer_height_above_surface_m is not None:
            try:
                spot.horizon_profile = terrain.horizon(query.model_copy(update={
                    "geometry_source": "terrain",
                    "observer_height_m": spot.terrain_observer_height_above_surface_m,
                }))
                resolved.add(spot.spot_id)
            except (TerrainUnavailable, ValueError):
                logger.info("automatic_terrain_horizon_unavailable")
    return resolved


async def run_analysis(
    request: Request, body: AnalysisRequest, *, compare_spots: bool,
    resolve_geometry: bool = False, include_advisor: bool = False,
):
    if not 1 <= len(body.spots) <= 8 or len({s.spot_id for s in body.spots}) != len(body.spots):
        return failure(request, "invalid_horizon_configuration", "One to eight unique spots are required", 422)
    if any(spot.horizon_profile and len(spot.horizon_profile.samples) > 360 for spot in body.spots):
        return failure(request, "invalid_horizon_configuration", "Horizon profile exceeds processing limits", 422)
    resolved_profiles: set[str] = set()
    for spot in body.spots:
        if spot.horizon_profile is None and spot.horizon_profile_id:
            stored = await run_in_threadpool(app.state.profiles.get, spot.horizon_profile_id)
            if stored is None:
                return failure(request, "missing_geometry", "Horizon profile reference is unavailable", 404)
            spot.horizon_profile = stored
            resolved_profiles.add(spot.spot_id)
    if not compare_spots and request.headers.get("prefer", "").strip().lower() == "respond-async" and app.state.jobs:
        try:
            accepted = await run_in_threadpool(app.state.jobs.submit, body, request.headers.get("idempotency-key", ""))
        except ValueError:
            return failure(request, "invalid_horizon_configuration", "Idempotency-Key must be a UUIDv4", 422)
        except JobConflict:
            return failure(request, "infrastructure_failure", "Idempotency key already used", 409)
        return JSONResponse(status_code=202, content=accepted.model_dump(mode="json"))
    forecast, cache_status = await app.state.weather.forecast(body.location, body.forecast_hours)
    app.state.last_weather_success = datetime.now(UTC)
    try:
        if resolve_geometry:
            resolved_profiles.update(await run_in_threadpool(resolve_spot_geometry, body))
        result = await run_in_threadpool(compute_analysis, body, forecast, cache_status, compare_spots=compare_spots)
    except (ValueError, ValidationError):
        return failure(request, "missing_weather_data", "Insufficient data for a daylight recommendation", 503)
    if include_advisor and isinstance(result, ComparisonResult) and app.state.advisor:
        result.advisor_reference = await run_in_threadpool(app.state.advisor.record, result, frozenset(resolved_profiles))
    return result


def compute_analysis(
    body: AnalysisRequest, forecast: WeatherForecast, cache_status: str, *, compare_spots: bool = False,
) -> AnalysisResult | ComparisonResult:
    # Keep pvlib and its numerical dependencies off the health and weather startup path.
    from app.drying.engine import analyze as analyze_spots
    from app.drying.engine import compare as compare_spot_windows

    if compare_spots:
        return compare_spot_windows(body, forecast, cache_status, as_of=datetime.now(UTC))
    return analyze_spots(body, forecast, cache_status)


@app.get("/api/v1/jobs/{job_id}")
def job(request: Request, job_id: str):
    if app.state.jobs and len(job_id) == 64 and all(c in "0123456789abcdef" for c in job_id):
        item = app.state.jobs.read(job_id)
        if item:
            if item["expires_at"] <= time.time():
                return failure(request, "expired_job", "Analysis job has expired", 404)
            return app.state.jobs.status(item).model_dump(mode="json", exclude_none=True)
    return failure(request, "unknown_job", "No asynchronous job exists", 404)


@app.get("/api/v1/validation/summary", response_model=ValidationSummary)
def validation_summary():
    return ValidationSummary(evidence=[])
