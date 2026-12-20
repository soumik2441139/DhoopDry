"""pvlib-backed solar geometry with explicit UTC timestamps."""
from datetime import UTC, datetime, timedelta, timezone

import pandas as pd
import pvlib

from app.schemas.generated import GeoLocation, SolarDayEvents, SolarPosition


def positions(location: GeoLocation, times: list[datetime]) -> list[SolarPosition]:
    if not times:
        return []
    if any(t.tzinfo is None for t in times):
        raise ValueError("Solar times must have explicit timezone")
    index = pd.DatetimeIndex(pd.to_datetime(times, utc=True))
    frame = pvlib.solarposition.get_solarposition(index, location.latitude, location.longitude)
    return [SolarPosition(timestamp=t.to_pydatetime(), azimuth_deg=float(row.azimuth) % 360,
                          elevation_deg=float(row.apparent_elevation),
                          zenith_deg=float(row.apparent_zenith)) for t, row in frame.iterrows()]


def sunrise_sunset(location: GeoLocation, day: datetime):
    if day.tzinfo is None:
        raise ValueError("Day must have explicit timezone")
    index = pd.DatetimeIndex([day]).normalize()
    return pvlib.solarposition.sun_rise_set_transit_spa(index, location.latitude, location.longitude).iloc[0]


def day_events(location: GeoLocation, times: list[datetime]) -> list[SolarDayEvents]:
    # A longitude-based mean solar day groups the events even at the date line.
    # Publish UTC timestamps so the client can format them in the display zone.
    offset = timezone(timedelta(minutes=round(location.longitude * 4)))
    dates = sorted({instant.astimezone(offset).date() for instant in times})
    if not dates:
        return []
    days = pd.DatetimeIndex(dates).tz_localize(offset)
    events = pvlib.solarposition.sun_rise_set_transit_spa(days, location.latitude, location.longitude)

    def utc(timestamp):
        return timestamp.to_pydatetime(warn=False).astimezone(UTC) if pd.notna(timestamp) else None

    return [SolarDayEvents(solar_date=date, sunrise=utc(event.sunrise), solar_noon=utc(event.transit),
                           sunset=utc(event.sunset))
            for date, (_, event) in zip(dates, events.iterrows())]
