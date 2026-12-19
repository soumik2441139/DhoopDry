"""Manual horizon geometry and angular interpolation."""
from datetime import UTC, datetime
from itertools import pairwise
from math import atan2, degrees, pi, sin

from app.schemas.generated import DataProvenance, HorizonProfile, ObstructionSample

MODEL_VERSION = "horizon-manual-1"


def obstruction_angle(obstruction_elevation_m: float, observer_elevation_m: float, distance_m: float) -> float:
    if distance_m <= 0:
        raise ValueError("Horizontal distance must be positive")
    return degrees(atan2(obstruction_elevation_m - observer_elevation_m, distance_m))


def angle_at(samples: list[ObstructionSample], azimuth_deg: float) -> float | None:
    if not samples:
        return None
    ordered = sorted(samples, key=lambda item: item.azimuth_deg)
    if len(ordered) == 1:
        return ordered[0].elevation_deg
    azimuth = azimuth_deg % 360
    extended = [(ordered[-1].azimuth_deg - 360, ordered[-1].elevation_deg)]
    extended += [(s.azimuth_deg, s.elevation_deg) for s in ordered]
    extended += [(ordered[0].azimuth_deg + 360, ordered[0].elevation_deg)]
    for (left_az, left_angle), (right_az, right_angle) in pairwise(extended):
        if left_az <= azimuth <= right_az:
            fraction = (azimuth - left_az) / (right_az - left_az)
            return left_angle + fraction * (right_angle - left_angle)
    return None


def sky_view_factor(samples: list[ObstructionSample]) -> float | None:
    if len(samples) < 3:
        return None
    # Isotropic diffuse-sky approximation for a horizontal surface.
    return sum(max(0, 1 - sin(max(0, s.elevation_deg) * pi / 180) ** 2) for s in samples) / len(samples)


def profile(samples: list[ObstructionSample], source: str = "manual") -> HorizonProfile:
    if not samples:
        raise ValueError("At least one obstruction sample is required")
    if len({s.azimuth_deg for s in samples}) != len(samples):
        raise ValueError("Duplicate azimuth samples")
    provenance = DataProvenance(classification="sensor_estimated" if source == "skyscan" else "manually_configured",
                                source=source, retrieved_at=datetime.now(UTC), details="User supplied directional geometry")
    return HorizonProfile(samples=sorted(samples, key=lambda s: s.azimuth_deg), geometry_provenance=provenance,
                          resolution_deg=None, sky_view_factor=sky_view_factor(samples), missing_data=[],
                          cache_status="bypass", model_version=MODEL_VERSION)
