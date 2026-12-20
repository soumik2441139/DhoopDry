"""Manual horizon geometry and angular interpolation."""
from datetime import UTC, datetime
from itertools import pairwise
from math import atan2, degrees, isclose, isfinite, pi, sin

from app.schemas.generated import DataProvenance, HorizonProfile, ObstructionSample

MODEL_VERSION = "horizon-manual-1"
AUTOSHADOW_MODEL = "horizon-autoshadow-1"
SPARSE_SKYSCAN_MODEL = "horizon-skyscan-sparse-1"
MAX_SKYSCAN_GAP = 90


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


def bounded_angle_at(samples, azimuth_deg, max_gap_deg) -> tuple[float | None, float | None]:
    """Use exact bearings or interpolate only between adjacent supported bearings."""
    azimuth = azimuth_deg % 360
    ordered = sorted(samples, key=lambda sample: sample.azimuth_deg)
    for sample in ordered:
        if isclose(sample.azimuth_deg, azimuth, rel_tol=0, abs_tol=1e-9):
            return sample.elevation_deg, sample.uncertainty_deg
    if len(ordered) < 2:
        return None, None
    for left, right in zip(ordered, ordered[1:] + ordered[:1]):
        gap = (right.azimuth_deg - left.azimuth_deg) % 360
        if (azimuth - left.azimuth_deg) % 360 < gap <= max_gap_deg:
            uncertainty = (max(left.uncertainty_deg, right.uncertainty_deg)
                           if left.uncertainty_deg is not None and right.uncertainty_deg is not None else None)
            return angle_at([left, right], azimuth), uncertainty
    return None, None


def profile_angle_at(horizon: HorizonProfile, azimuth: float) -> float | None:
    if horizon.model_version == SPARSE_SKYSCAN_MODEL:
        return bounded_angle_at(horizon.samples, azimuth, MAX_SKYSCAN_GAP)[0]
    if horizon.model_version == AUTOSHADOW_MODEL:
        if horizon.resolution_deg is None:
            return None
        return bounded_angle_at(horizon.samples, azimuth, horizon.resolution_deg)[0]
    return angle_at(horizon.samples, azimuth)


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
    if any(sample.uncertainty_deg is not None and not isfinite(sample.uncertainty_deg) for sample in samples):
        raise ValueError("Measurement uncertainty must be finite")
    provenance = DataProvenance(classification="sensor_estimated" if source == "skyscan" else "manually_configured",
                                source=source, retrieved_at=datetime.now(UTC), details="User supplied directional geometry")
    return HorizonProfile(samples=sorted(samples, key=lambda s: s.azimuth_deg), geometry_provenance=provenance,
                          resolution_deg=None, sky_view_factor=sky_view_factor(samples), missing_data=[],
                          cache_status="bypass", model_version=MODEL_VERSION)
