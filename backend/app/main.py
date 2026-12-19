"""Contract-compatible synchronous scientific API."""
import logging
import os
from datetime import UTC, datetime
from uuid import uuid4

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import ValidationError

from app.cache.aws import DynamoS3Cache
from app.drying.engine import analyze as analyze_spots
from app.horizon.engine import angle_at, profile, sky_view_factor
from app.schemas.generated import (
    AnalysisRequest,
    AnalysisResult,
    GeoLocation,
    HorizonProfile,
    HorizonRequest,
    ObstructionSample,
    SkyScanProfile,
    SkyScanRequest,
    ValidationSummary,
    WeatherForecast,
)
from app.weather.open_meteo import OpenMeteoWeather, WeatherFailure

app = FastAPI(title="DhoopDry", version="1.0.0")
app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
                   allow_methods=["GET", "POST"], allow_headers=["Content-Type", "X-Request-ID"])
if os.getenv("APP_ENV") == "production" and os.getenv("DYNAMODB_JOBS_TABLE") and os.getenv("S3_CACHE_BUCKET"):
    weather_cache = DynamoS3Cache(os.environ["DYNAMODB_JOBS_TABLE"], os.environ["S3_CACHE_BUCKET"])
else:
    weather_cache = None
app.state.weather = OpenMeteoWeather(cache=weather_cache)
app.state.profiles: dict[str, HorizonProfile] = {}
app.state.last_weather_success = None
logger = logging.getLogger(__name__)


def failure(request: Request, code: str, message: str, status: int, retryable: bool = False) -> JSONResponse:
    return JSONResponse(status_code=status, content={"code": code, "message": message,
                        "request_id": request.headers.get("x-request-id") or str(uuid4()), "retryable": retryable})


@app.exception_handler(RequestValidationError)
async def validation_error(request: Request, exc: RequestValidationError):
    code = "invalid_coordinates" if any("latitude" in str(e["loc"]) or "longitude" in str(e["loc"]) for e in exc.errors()) else "invalid_horizon_configuration"
    return failure(request, code, "Invalid request parameters", 422)


@app.exception_handler(WeatherFailure)
async def weather_error(request: Request, exc: WeatherFailure):
    return failure(request, exc.code, str(exc), exc.status, exc.retryable)


@app.exception_handler(Exception)
async def unexpected_error(request: Request, exc: Exception):
    logger.exception("request_failed", exc_info=exc)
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
    if body.geometry_source not in ("manual", "combined") or not body.obstruction_samples:
        return failure(request, "missing_geometry", "Manual geometry is required until geospatial providers are integrated", 503)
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


@app.post("/api/v1/skyscan/profile", response_model=SkyScanProfile)
def skyscan(request: Request, body: SkyScanRequest):
    if len(body.samples) < 3:
        return failure(request, "invalid_horizon_configuration", "At least three directional samples are required", 422)
    try:
        horizon_profile = profile(body.samples, source="skyscan")
    except ValueError:
        return failure(request, "invalid_horizon_configuration", "Duplicate directional samples", 422)
    warnings = ["Smartphone measurement uncertainty is user supplied and unvalidated"]
    azimuths = [sample.azimuth_deg for sample in horizon_profile.samples]
    gaps = [(right - left) % 360 for left, right in zip(azimuths, azimuths[1:] + [azimuths[0]])]
    if max(gaps) > 90:
        warnings.append("Directional coverage has gaps wider than 90 degrees; interpolation is uncertain")
    measured = horizon_profile.samples
    horizon_profile.samples = [ObstructionSample(azimuth_deg=float(az), elevation_deg=angle_at(measured, az))
                               for az in range(0, 360, 5)]
    horizon_profile.resolution_deg = 5
    horizon_profile.sky_view_factor = sky_view_factor(horizon_profile.samples)
    identifier = str(uuid4())
    app.state.profiles[identifier] = horizon_profile
    if body.measurement_uncertainty_deg > 5:
        warnings.append("High angular measurement uncertainty")
    if body.orientation_calibration is None:
        warnings.append("No orientation calibration supplied")
    return SkyScanProfile(profile_id=identifier, horizon=horizon_profile, warnings=warnings,
                          geometry_provenance=horizon_profile.geometry_provenance)


@app.post("/api/v1/analyze", response_model=AnalysisResult)
async def analyze(request: Request, body: AnalysisRequest):
    if not body.spots or len({s.spot_id for s in body.spots}) != len(body.spots):
        return failure(request, "invalid_horizon_configuration", "Spots must have unique identifiers", 422)
    for spot in body.spots:
        if spot.horizon_profile is None and spot.horizon_profile_id:
            stored = app.state.profiles.get(spot.horizon_profile_id)
            if stored is None:
                return failure(request, "missing_geometry", "Horizon profile reference is unavailable", 404)
            spot.horizon_profile = stored
    forecast, cache_status = await app.state.weather.forecast(body.location, body.forecast_hours)
    app.state.last_weather_success = datetime.now(UTC)
    try:
        return analyze_spots(body, forecast, cache_status)
    except (ValueError, ValidationError):
        return failure(request, "missing_weather_data", "Insufficient data for a daylight recommendation", 503)


@app.get("/api/v1/jobs/{job_id}")
def job(request: Request, job_id: str):
    return failure(request, "unknown_job", "No asynchronous job exists", 404)


@app.get("/api/v1/validation/summary", response_model=ValidationSummary)
def validation_summary():
    return ValidationSummary(evidence=[])
