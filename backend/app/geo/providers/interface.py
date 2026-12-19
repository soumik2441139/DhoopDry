"""Stable internal provider boundary; provider implementations live beside this file."""
from dataclasses import dataclass
from typing import Literal, Protocol


@dataclass(frozen=True)
class GeoPoint:
    latitude: float
    longitude: float

@dataclass(frozen=True)
class SourceMetadata:
    dataset_id: str
    source: str
    horizontal_resolution_m: float | None
    vertical_datum: str
    retrieved_at: str
    age_hours: float | None

@dataclass(frozen=True)
class GeoFailure:
    code: Literal["nodata", "outside_coverage", "timeout", "provider_failure"]
    message: str
    retryable: bool

@dataclass(frozen=True)
class ElevationSample:
    point: GeoPoint
    elevation_m_asl: float | None
    metadata: SourceMetadata
    failure: GeoFailure | None = None

@dataclass(frozen=True)
class RasterWindow:
    bounds_wgs84: tuple[float, float, float, float]
    values_m_asl: list[list[float | None]]
    metadata: SourceMetadata
    failure: GeoFailure | None = None

@dataclass(frozen=True)
class BuildingGeometry:
    footprint_wgs84: list[GeoPoint]
    height_m_agl: float | None
    metadata: SourceMetadata

class GeoProvider(Protocol):
    def discover(self, point: GeoPoint) -> list[SourceMetadata]: ...
    def covers(self, dataset_id: str, point: GeoPoint) -> bool: ...
    def sample_elevation(self, dataset_id: str, point: GeoPoint) -> ElevationSample: ...
    def raster_window(self, dataset_id: str, bounds_wgs84: tuple[float, float, float, float]) -> RasterWindow: ...
    def buildings(self, point: GeoPoint, radius_m: float) -> list[BuildingGeometry] | GeoFailure: ...
