"""pvlib-backed solar geometry with explicit UTC timestamps."""
from datetime import datetime

import pandas as pd
import pvlib

from app.schemas.generated import GeoLocation, SolarPosition


def positions(location: GeoLocation, times: list[datetime]) -> list[SolarPosition]:
    if not times:
        return []
    if any(t.tzinfo is None for t in times):
        raise ValueError("Solar times must have explicit timezone")
    index = pd.DatetimeIndex(times).tz_convert("UTC")
    frame = pvlib.solarposition.get_solarposition(index, location.latitude, location.longitude)
    return [SolarPosition(timestamp=t.to_pydatetime(), azimuth_deg=float(row.azimuth) % 360,
                          elevation_deg=float(row.apparent_elevation)) for t, row in frame.iterrows()]


def sunrise_sunset(location: GeoLocation, day: datetime):
    if day.tzinfo is None:
        raise ValueError("Day must have explicit timezone")
    index = pd.DatetimeIndex([day]).tz_convert("UTC").normalize()
    return pvlib.solarposition.sun_rise_set_transit_spa(index, location.latitude, location.longitude).iloc[0]
