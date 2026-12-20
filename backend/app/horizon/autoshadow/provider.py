"""Bounded local building snapshots. All network acquisition is operator-side."""

import hashlib
import json
import re
from dataclasses import dataclass, replace
from datetime import datetime
from itertools import chain
from math import isfinite
from pathlib import Path
from typing import Protocol

from pyproj import CRS, Transformer
from shapely import STRtree, get_num_coordinates
from shapely.geometry import LineString, MultiPolygon, Point, Polygon, box, shape
from shapely.ops import polygonize_full, transform, unary_union

from app.geo.providers.interface import GeoPoint

MAX_RADIUS_M = 500
MAX_FILE_BYTES = 12 * 1024 * 1024
MAX_FEATURES = 5000
MAX_QUERY_FEATURES = 256
SOURCES = {"overture", "openstreetmap", "synthetic_fixture"}
Footprint = Polygon | MultiPolygon


class BuildingsUnavailable(Exception):
    """Local building evidence could not be loaded or queried."""


def timestamp(value: str) -> datetime:
    result = datetime.fromisoformat(value)
    if result.utcoffset() is None:
        raise ValueError("Snapshot timestamps must include a timezone")
    return result


def number(value: object) -> float | None:
    if isinstance(value, bool) or not isinstance(value, (int, float, str)):
        return None
    try:
        result = float(value)
    except ValueError:
        return None
    return result if isfinite(result) else None


def height(value: object) -> float | None:
    if isinstance(value, (float, int)):
        metres = number(value)
        return metres if metres is not None and metres > 0 else None
    match = re.fullmatch(r"([0-9]+(?:\.[0-9]+)?)\s*(m|ft)?", str(value).strip())
    if match is None:
        return None
    metres = float(match[1]) * (0.3048 if match[2] == "ft" else 1)
    return metres if isfinite(metres) and metres > 0 else None


def footprint(value: dict) -> Footprint:
    geometry = shape(value)
    if (not isinstance(geometry, (Polygon, MultiPolygon)) or geometry.has_z
            or geometry.is_empty or not geometry.is_valid or get_num_coordinates(geometry) > 2000
            or not box(-180, -90, 180, 90).covers(geometry)):
        raise ValueError("Expected a valid bounded WGS84 polygon or multipolygon")
    return geometry


@dataclass(frozen=True)
class Snapshot:
    source: str
    version: str
    retrieved_at: datetime
    source_date: datetime | None


@dataclass(frozen=True)
class FeatureSource:
    dataset: str
    version: str | None = None
    update_time: str | None = None
    license: str | None = None
    confidence: float | None = None


@dataclass(frozen=True)
class Building:
    identifier: str
    geometry: Footprint
    height_m: float | None
    floor_count: int | None
    version: str | None
    source_date: datetime | None
    sources: tuple[FeatureSource, ...]
    base_elevation_m: float | None
    missing_height: str | None
    parent_id: str | None = None
    height_evidence: str | None = None


@dataclass(frozen=True)
class BuildingQuery:
    """Footprints are in local metres east/north from the observer."""

    buildings: tuple[Building, ...]
    covered: bool
    snapshot: Snapshot
    ground_elevation_m: float | None
    vertical_datum: str | None
    ground_evidence: tuple[str, ...] = ()


class BuildingProvider(Protocol):
    def query(self, point: GeoPoint, radius_m: float) -> BuildingQuery: ...


def osm_features(payload: dict):
    """Read a bounded OSM map response, including closed ways and multipolygon holes."""
    elements = payload["elements"]
    nodes = {item["id"]: (item["lon"], item["lat"]) for item in elements if item["type"] == "node"}
    ways = {item["id"]: item for item in elements if item["type"] == "way"}
    relations = [item for item in elements if item["type"] == "relation"
                 and item.get("tags", {}).get("building") not in (None, "no")
                 and item["tags"].get("type") == "multipolygon"]
    outer_members = set()
    for item in relations:
        try:
            rings = {}
            for role in ("outer", "inner"):
                lines = [
                    LineString([nodes[node_id] for node_id in ways[member["ref"]]["nodes"]])
                    for member in item["members"]
                    if member["type"] == "way" and (member["role"] or "outer") == role
                ]
                polygons, cuts, dangles, invalid = polygonize_full(lines)
                if not (cuts.is_empty and dangles.is_empty and invalid.is_empty):
                    raise ValueError("Incomplete OSM multipolygon")
                rings[role] = list(polygons.geoms)
            if not rings["outer"] or any(
                sum(outer.covers(inner) for outer in rings["outer"]) != 1 for inner in rings["inner"]
            ):
                raise ValueError("Incomplete OSM multipolygon")
        except (KeyError, ValueError) as exc:
            raise ValueError("OSM extract is missing members of a building relation") from exc
        geometry = MultiPolygon([
            Polygon(outer.exterior, [inner.exterior for inner in rings["inner"] if outer.covers(inner)])
            for outer in rings["outer"]
        ])
        yield item, geometry
        outer_members.update(member["ref"] for member in item["members"]
                             if member["type"] == "way" and member["role"] in ("", "outer"))

    for identifier, item in ways.items():
        if identifier in outer_members or item.get("tags", {}).get("building") in (None, "no"):
            continue
        indices = item["nodes"]
        if len(indices) < 4 or indices[0] != indices[-1]:
            raise ValueError("OSM extract contains a building way without a closed footprint")
        yield item, Polygon([nodes[node_id] for node_id in indices])


class LocalBuildingProvider:
    """Index WGS84 footprints once, then project only bounded candidates to local metres."""

    def __init__(self, catalog: dict):
        self.revision = hashlib.sha256(json.dumps(catalog, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
        source = catalog["source"]
        version = catalog["version"]
        if source not in SOURCES or not isinstance(version, str) or not 0 < len(version) <= 100:
            raise ValueError("Unknown building source or missing version")
        retrieved = timestamp(catalog["retrieved_at"])
        source_date = catalog.get("source_date")
        self.snapshot = Snapshot(source, version, retrieved, timestamp(source_date) if source_date else None)
        west, south, east, north = catalog["bounds"]
        if not (-180 <= west < east <= 180 and -85 <= south < north <= 85
                and east - west <= 0.05 and north - south <= 0.05):
            raise ValueError("Building extract must cover a bounded WGS84 neighbourhood")
        self.coverage = box(west, south, east, north)
        self.datum = catalog.get("vertical_datum")
        if self.datum not in (None, "EGM2008", "EGM96", "WGS84_ELLIPSOID"):
            raise ValueError("Unsupported vertical datum")
        zones = catalog.get("ground_zones", [])
        bases = catalog.get("building_bases", {})
        if len(zones) > 32 or len(bases) > MAX_FEATURES or ((zones or bases) and self.datum is None):
            raise ValueError("Ground evidence requires a datum and must fit the catalog budget")
        self.ground_zones = []
        self.building_bases = {}
        for zone in zones:
            self.ground_zones.append((footprint(zone["geometry"]), *self._elevation_evidence(zone)))
        for identifier, base in bases.items():
            self.building_bases[identifier] = self._elevation_evidence(base)
        self.measured_heights = {}
        for identifier, entry in catalog.get("measured_heights", {}).items():
            measured, evidence = height(entry["height_m"]), entry.get("evidence")
            if measured is None or not isinstance(evidence, str) or not 0 < len(evidence) <= 200:
                raise ValueError("Measured building heights require metres and a short source reference")
            self.measured_heights[identifier] = (measured, evidence)
        self.floor_height = number(catalog.get("floor_height_assumption_m"))
        if "floor_height_assumption_m" in catalog and not (self.floor_height and 2 <= self.floor_height <= 6):
            raise ValueError("Optional floor-height assumption must be between 2 and 6 metres")

        payload = catalog["data"]
        if source == "openstreetmap" and "elements" in payload:
            bounds = payload["bounds"]
            if [west, south, east, north] != [bounds[k] for k in ("minlon", "minlat", "maxlon", "maxlat")]:
                raise ValueError("OSM response bounds must match the catalog bounds")
            features = (
                (f'{item["type"]}/{item["id"]}', geometry.__geo_interface__,
                 {**item["tags"], "version": item.get("version"), "source_date": item.get("timestamp")})
                for item, geometry in osm_features(payload)
            )
        elif payload["type"] == "FeatureCollection":
            parts = catalog.get("parts_data", {"type": "FeatureCollection", "features": []})
            if parts["type"] != "FeatureCollection" or ("parts_data" in catalog and source != "overture"):
                raise ValueError("The separate building parts layer must be Overture GeoJSON")
            features = (
                (str(item.get("id") or item["properties"]["id"]), item["geometry"], item["properties"])
                for item in chain(payload["features"], parts["features"])
            )
        else:
            raise ValueError("Expected WGS84 GeoJSON or a bounded OSM map response")
        buildings = []
        coordinates = 0
        for identifier, geometry, properties in features:
            if properties.get("is_underground") is True or properties.get("location") == "underground":
                continue
            geom = footprint(geometry)
            coordinates += get_num_coordinates(geom)
            if len(buildings) >= MAX_FEATURES or coordinates > 100_000:
                raise ValueError("Building extract exceeds its geometry budget")
            if not self.coverage.intersects(geom):
                continue
            buildings.append(self._building(identifier, geom, properties))
        if len({item.identifier for item in buildings}) != len(buildings):
            raise ValueError("Building IDs must be unique within the extract")
        self.buildings = tuple(buildings)
        self.index = STRtree([item.geometry for item in buildings])

    @classmethod
    def load(cls, path: Path):
        if not path.is_absolute() or not path.is_file() or path.stat().st_size > MAX_FILE_BYTES:
            raise ValueError("Expected an absolute path to a bounded local building catalog")
        with path.open("rb") as handle:
            payload = handle.read(MAX_FILE_BYTES + 1)
        if len(payload) > MAX_FILE_BYTES:
            raise ValueError("Building catalog exceeds its size budget")
        return cls(json.loads(payload))

    @staticmethod
    def _elevation_evidence(record) -> tuple[float, str]:
        elevation = number(record["elevation_m"])
        evidence = record.get("evidence")
        if elevation is None or not isinstance(evidence, str) or not 0 < len(evidence) <= 200:
            raise ValueError("Ground records require elevation and evidence")
        return elevation, evidence

    def _ground(self, geometry) -> tuple[float | None, tuple[str, ...]]:
        zones = [(zone, elevation, evidence) for zone, elevation, evidence in self.ground_zones
                 if zone.intersects(geometry)]
        values = {elevation for _, elevation, _ in zones}
        if len(values) == 1 and any(zone.covers(geometry) for zone, _, _ in zones):
            return next(iter(values)), tuple(sorted({evidence for _, _, evidence in zones}))
        return None, ()

    def _building(self, identifier, geometry, properties):
        osm = self.snapshot.source == "openstreetmap"
        levels = number(properties.get("building:levels" if osm else "num_floors"))
        floors = int(levels) if levels is not None and levels.is_integer() and 0 <= levels <= 1000 else None
        h = height(properties.get("height"))
        evidence = "source-reported height" if h is not None else None
        if identifier in self.measured_heights:
            h, reference = self.measured_heights[identifier]
            evidence = f"independent measurement: {reference}"
        elif h is None and floors and self.floor_height is not None:
            h = floors * self.floor_height
            evidence = f"floor assumption: {self.floor_height:g} m per reported floor"
        reason = None if h is not None else "no usable source height"
        min_height = properties.get("min_height")
        min_floor = number(properties.get("building:min_level" if osm else "min_floor"))
        if ((min_height is not None and number(min_height) != 0 and str(min_height).strip() != "0 m")
                or (min_floor is not None and min_floor > 0)):
            reason = "raised or unsupported building geometry"
            h = None
            evidence = None
        source_date = properties.get("source_date")
        sources = tuple(
            FeatureSource(str(entry["dataset"]), entry.get("version"), entry.get("update_time"), entry.get("license"),
                          number(entry.get("confidence")))
            for entry in (properties.get("sources") or ())
            if isinstance(entry, dict) and entry.get("dataset")
        ) or (FeatureSource(self.snapshot.source, license="ODbL-1.0" if osm else None),)
        version = properties.get("version")
        date = timestamp(source_date) if source_date else None
        parent = properties.get("building_id")
        return Building(identifier, geometry, h, floors, str(version) if version is not None else None,
                        date, sources, None, reason, str(parent) if parent else None, evidence)

    def query(self, point: GeoPoint, radius_m: float) -> BuildingQuery:
        if not (-85 < point.latitude < 85 and -180 < point.longitude < 180 and 0 < radius_m <= MAX_RADIUS_M):
            raise ValueError("AutoShadow requires a 1–500 m local query away from the poles and antimeridian")
        local = CRS.from_proj4(
            f"+proj=aeqd +lat_0={point.latitude} +lon_0={point.longitude} +datum=WGS84 +units=m"
        )
        to_wgs84 = Transformer.from_crs(local, 4326, always_xy=True)
        bounds = to_wgs84.transform_bounds(-radius_m, -radius_m, radius_m, radius_m)
        position = Point(point.longitude, point.latitude)
        covered = bounds[0] < bounds[2] and self.coverage.covers(box(*bounds))
        if not covered:
            return BuildingQuery((), False, self.snapshot, None, self.datum)
        indices = self.index.query(box(*bounds), predicate="intersects")
        if len(indices) > MAX_QUERY_FEATURES:
            raise BuildingsUnavailable("Building query exceeds its local candidate budget")
        candidates = [self.buildings[int(index)] for index in indices]
        if sum(get_num_coordinates(item.geometry) for item in candidates) > 12000:
            raise BuildingsUnavailable("Building query exceeds its local vertex budget")
        to_local = Transformer.from_crs(4326, local, always_xy=True)
        ground, grounds = self._ground(position)
        evidence = set(grounds)
        local_buildings = []
        parts_by_parent = {}
        for part in candidates:
            if part.parent_id and part.missing_height != "raised or unsupported building geometry":
                parts_by_parent.setdefault(part.parent_id, []).append(part.geometry)
        for item in candidates:
            if item.identifier in self.building_bases:
                base, reference = self.building_bases[item.identifier]
                evidence.add(reference)
            else:
                base, references = self._ground(item.geometry)
                evidence.update(references)
            geometry = item.geometry
            parts = parts_by_parent.get(item.identifier)
            if parts:
                remainder = geometry.difference(unary_union(parts))
                if remainder.is_empty:
                    continue
                if isinstance(remainder, (Polygon, MultiPolygon)):
                    geometry = remainder
            local_buildings.append(replace(item, geometry=transform(to_local.transform, geometry),
                                           base_elevation_m=base))
        return BuildingQuery(tuple(local_buildings), True, self.snapshot, ground, self.datum, tuple(sorted(evidence)))
