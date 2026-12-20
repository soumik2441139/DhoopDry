"""2.5D silhouette along horizontal rays in an observer-centred metric CRS."""

from dataclasses import dataclass
from math import cos, radians, sin

from shapely import STRtree
from shapely.geometry import LineString, Point

from app.horizon.engine import obstruction_angle

from .provider import BuildingQuery

ORIGIN = Point(0, 0)
EPSILON_M = 0.001


@dataclass(frozen=True)
class BuildingRay:
    azimuth_deg: int
    elevation_deg: float | None
    missing: tuple[str, ...] = ()


def _conflicts(buildings, index):
    """Near-identical outlines and incompatible heights are duplicate candidates."""
    conflicted = set()
    for i, j in index.query(index.geometries, predicate="intersects").T:
        if i >= j:
            continue
        a, b = buildings[i], buildings[j]
        if a.height_m is None or b.height_m is None or abs(a.height_m - b.height_m) <= 1:
            continue
        overlap = a.geometry.intersection(b.geometry).area
        if overlap > 0.85 * (a.geometry.area + b.geometry.area - overlap):
            conflicted.update((i, j))
    return conflicted


def _interior_entry(geometry, ray):
    intersection = geometry.intersection(ray)
    parts = intersection.geoms if hasattr(intersection, "geoms") else (intersection,)
    return min(
        (part.distance(ORIGIN) for part in parts
         if part.length > EPSILON_M and geometry.contains(part.interpolate(0.5, normalized=True))),
        default=None,
    )


def cast(query: BuildingQuery, observer_height_m: float, radius_m: float, step: int) -> list[BuildingRay]:
    """Missing vertical evidence and conflicting outlines make intersecting rays unknown."""
    azimuths = range(0, 360, step)
    if not query.covered:
        return [BuildingRay(azimuth, None, ("outside the building extract",)) for azimuth in azimuths]
    observer = (query.ground_elevation_m + observer_height_m if query.ground_elevation_m is not None else None)
    buildings = query.buildings
    index = STRtree([building.geometry for building in buildings])
    conflicts = _conflicts(buildings, index)
    results = []
    for azimuth in azimuths:
        bearing = radians(azimuth)
        ray = LineString([(0, 0), (sin(bearing) * radius_m, cos(bearing) * radius_m)])
        highest = 0.0
        missing = set()
        for i in index.query(ray, predicate="intersects"):
            building = buildings[i]
            entry = _interior_entry(building.geometry, ray)
            if entry is None:
                continue
            if i in conflicts:
                missing.add("conflicting heights for overlapping footprints")
            elif building.height_m is None:
                missing.add(building.missing_height or "missing building height")
            elif building.base_elevation_m is None or observer is None:
                missing.add("missing compatible building or observer ground elevation")
            else:
                roof = building.base_elevation_m + building.height_m
                if roof > observer:
                    angle = 90.0 if entry <= EPSILON_M else obstruction_angle(roof, observer, entry)
                    highest = max(highest, angle)
        results.append(BuildingRay(azimuth, None if missing else highest, tuple(sorted(missing))))
    return results
