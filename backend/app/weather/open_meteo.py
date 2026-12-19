"""Open-Meteo forecast adapter; radiation is the preceding-hour mean."""
import logging
import time
from datetime import UTC, datetime

import httpx

from app.cache.local import LocalCache, regional_key
from app.schemas.generated import DataProvenance, GeoLocation, WeatherForecast, WeatherHour

HOURLY = (
    "temperature_2m", "relative_humidity_2m", "dew_point_2m", "wind_speed_10m",
    "wind_direction_10m", "cloud_cover", "precipitation", "precipitation_probability",
    "direct_radiation", "diffuse_radiation", "shortwave_radiation",
    "direct_normal_irradiance", "sunshine_duration",
)
logger = logging.getLogger(__name__)


class WeatherFailure(Exception):
    def __init__(self, code: str, message: str, status: int, retryable: bool = False):
        super().__init__(message)
        self.code, self.status, self.retryable = code, status, retryable


def parse_forecast(payload: dict, requested: GeoLocation, retrieved: datetime) -> WeatherForecast:
    hourly = payload.get("hourly") or {}
    times = hourly.get("time") or []
    if not times:
        raise WeatherFailure("missing_weather_data", "Forecast contains no hourly observations", 502)
    units = payload.get("hourly_units") or {}
    if units.get("wind_speed_10m") not in ("m/s", "ms-1"):
        raise WeatherFailure("missing_weather_data", "Unexpected wind-speed units", 502)
    def value(name: str, index: int):
        series = hourly.get(name)
        return series[index] if isinstance(series, list) and index < len(series) else None
    hours = []
    for i, raw_time in enumerate(times):
        moment = datetime.fromisoformat(raw_time)
        if moment.tzinfo is None:
            moment = moment.replace(tzinfo=UTC)
        wind_direction = value("wind_direction_10m", i)
        hours.append(WeatherHour(
            timestamp=moment, temperature_c=value("temperature_2m", i),
            relative_humidity_pct=value("relative_humidity_2m", i), dew_point_c=value("dew_point_2m", i),
            wind_speed_mps=value("wind_speed_10m", i), wind_direction_deg=0 if wind_direction == 360 else wind_direction,
            cloud_cover_pct=value("cloud_cover", i), precipitation_mm=value("precipitation", i),
            precipitation_probability_pct=value("precipitation_probability", i),
            direct_radiation_wm2=value("direct_radiation", i), diffuse_radiation_wm2=value("diffuse_radiation", i),
            solar_irradiance_wm2=value("shortwave_radiation", i),
        ))
    provenance = DataProvenance(classification="weather_model", source="Open-Meteo Forecast API", retrieved_at=retrieved,
                                details=f"models={payload.get('generationtime_ms', 'unspecified')} generation_ms; DNI and sunshine duration requested but absent from v1 public schema")
    return WeatherForecast(location=requested, source_timestamp=hours[0].timestamp, retrieved_at=retrieved,
                           hours=hours, radiation_temporal_basis="preceding_hour_average", provenance=provenance,
                           quality_notes=["Radiation is the mean of the preceding hour; meteorological fields are hourly forecast values."])


class OpenMeteoWeather:
    def __init__(self, cache: LocalCache | None = None, client: httpx.AsyncClient | None = None):
        self.cache = cache or LocalCache()
        self.client = client

    async def forecast(self, location: GeoLocation, hours: int) -> tuple[WeatherForecast, str]:
        started = time.monotonic()
        key = regional_key("weather-v1", location.latitude, location.longitude, {"hours": hours})
        cached = self.cache.get(key)
        if cached is not None:
            logger.info("weather_cache_hit")
            return WeatherForecast.model_validate(cached), "hit"
        logger.info("weather_cache_miss")
        params = {"latitude": location.latitude, "longitude": location.longitude, "forecast_hours": hours,
                  "hourly": ",".join(HOURLY), "wind_speed_unit": "ms", "timezone": "UTC"}
        own_client = self.client is None
        client = self.client or httpx.AsyncClient(timeout=httpx.Timeout(8.0))
        try:
            for attempt in range(2):
                try:
                    response = await client.get("https://api.open-meteo.com/v1/forecast", params=params)
                    if response.status_code == 429:
                        raise WeatherFailure("rate_limited", "Weather provider rate limit", 429, True)
                    if response.status_code >= 500 and attempt == 0:
                        continue
                    response.raise_for_status()
                    try:
                        forecast = parse_forecast(response.json(), location, datetime.now(UTC))
                    except (ValueError, TypeError, AttributeError) as exc:
                        raise WeatherFailure("missing_weather_data", "Weather provider returned an invalid forecast", 502) from exc
                    self.cache.put(key, forecast, 900)
                    logger.info("weather_fetch_ms=%d", round((time.monotonic() - started) * 1000))
                    return forecast, "miss"
                except (httpx.TimeoutException, httpx.NetworkError) as exc:
                    if attempt == 1:
                        raise WeatherFailure("provider_timeout", "Weather provider unavailable", 504, True) from exc
            raise WeatherFailure("missing_weather_data", "Weather provider failed", 502, True)
        except httpx.HTTPStatusError as exc:
            raise WeatherFailure("missing_weather_data", "Weather provider rejected forecast", 502, exc.response.status_code >= 500) from exc
        finally:
            if own_client:
                await client.aclose()
