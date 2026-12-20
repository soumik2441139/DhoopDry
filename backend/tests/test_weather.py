import asyncio
from datetime import UTC, datetime

import httpx
import pytest

from app.schemas.generated import GeoLocation
from app.weather.open_meteo import OpenMeteoWeather, WeatherFailure, parse_forecast


def payload():
    return {"hourly_units": {"wind_speed_10m": "m/s"}, "hourly": {"time": ["2026-01-01T10:00"],
            "temperature_2m": [25], "relative_humidity_2m": [60], "wind_speed_10m": [2], "wind_direction_10m": [360],
            "direct_radiation": [300], "diffuse_radiation": [100], "shortwave_radiation": [400]}}


def test_parse_units_time_and_missing():
    location = GeoLocation(latitude=20, longitude=85)
    forecast = parse_forecast(payload(), location, datetime.now(UTC))
    assert forecast.hours[0].timestamp.tzinfo is not None
    assert forecast.hours[0].direct_radiation_wm2 == 300
    assert forecast.hours[0].wind_direction_deg == 0
    assert forecast.hours[0].dew_point_c is None
    assert forecast.radiation_temporal_basis == "preceding_hour_average"
    bad = payload()
    bad["hourly_units"]["wind_speed_10m"] = "km/h"
    with pytest.raises(WeatherFailure):
        parse_forecast(bad, location, datetime.now(UTC))


def test_provider_failure():
    def handle(request):
        return httpx.Response(429)
    async def exercise():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handle)) as client:
            await OpenMeteoWeather(client=client).forecast(GeoLocation(latitude=20, longitude=85), 2)
    with pytest.raises(WeatherFailure) as raised:
        asyncio.run(exercise())
    assert raised.value.code == "rate_limited"
