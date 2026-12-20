"""Optional terrain integration. The provider and native libraries load on demand."""

import importlib
import logging
import os
import re
from collections import OrderedDict
from collections.abc import Callable, Sequence
from datetime import datetime
from math import ceil, isfinite
from pathlib import Path
from threading import Lock
from typing import Protocol

from app.cache.local import key_for
from app.geo.providers.interface import ElevationSample, GeoFailure, GeoPoint, SourceMetadata
from app.horizon.catalog import verify_catalog
from app.horizon.engine import sky_view_factor
from app.schemas.generated import CacheStatus, DataProvenance, HorizonProfile, HorizonRequest, ObstructionSample

MODEL_VERSION = "horizon-dsm-1"
LOGGER = logging.getLogger(__name__)


class TerrainRay(Protocol):
    @property
    def azimuth_deg(self) -> float: ...
    @property
    def elevation_deg(self) -> float | None: ...
    @property
    def failure(self) -> GeoFailure | None: ...


class TerrainResult(Protocol):
    @property
    def rays(self) -> Sequence[TerrainRay]: ...
    @property
    def sources(self) -> list[SourceMetadata]: ...
    @property
    def failure(self) -> GeoFailure | None: ...
    @property
    def uncertainty(self) -> str: ...


class TerrainProvider(Protocol):
    def discover(self, point: GeoPoint) -> list[SourceMetadata]: ...

    def sample_elevation(self, dataset_id: str, point: GeoPoint) -> ElevationSample: ...

    def terrain_horizon(
        self, point: GeoPoint, observer_height_m: float, radius_m: float,
        azimuth_step_deg: int, radial_step_m: float,
    ) -> TerrainResult: ...


class TerrainUnavailable(Exception):
    def __init__(self, message: str, retryable: bool = False):
        super().__init__(message)
        self.retryable = retryable


def load_copernicus(directory: Path, revision: str) -> TerrainProvider:
    verify_catalog(directory, revision)
    return importlib.import_module("app.geo.providers.copernicus").CopernicusProvider(directory)


class TerrainService:
    def __init__(self, factory: Callable[[], TerrainProvider] | None = None, revision: str = ""):
        self.factory = factory
        self.revision = revision
        self.provider: TerrainProvider | None = None
        self.init_failed = False
        self.lock = Lock()
        self.profiles: OrderedDict[str, HorizonProfile] = OrderedDict()

    @classmethod
    def from_environment(cls):
        name = os.getenv("DHOOPDRY_TERRAIN_PROVIDER", "off")
        if name == "off":
            return cls()
        revision = os.getenv("DHOOPDRY_TERRAIN_MANIFEST_SHA256", "")
        if (name != "copernicus-local" or os.getenv("DHOOPDRY_TERRAIN_HEIGHT_REFERENCE") != "surface"
                or not re.fullmatch(r"[a-f0-9]{64}", revision)):
            LOGGER.warning("terrain_configuration_invalid")
            return cls()
        directory = Path(os.getenv("DHOOPDRY_TERRAIN_TILE_DIR", ""))
        return cls(lambda: load_copernicus(directory, revision), revision)

    def horizon(self, request: HorizonRequest) -> HorizonProfile:
        return self._horizon(request)

    def horizon_for_observer(self, request: HorizonRequest, elevation_m: float, datum: str) -> HorizonProfile:
        """Align the existing DSM observer offset to independent absolute elevation evidence."""
        return self._horizon(request, absolute_observer=(elevation_m, datum))

    def _horizon(self, request: HorizonRequest, absolute_observer: tuple[float, str] | None = None) -> HorizonProfile:
        if self.factory is None:
            raise TerrainUnavailable("Terrain data is not configured")
        step = int(request.azimuth_resolution_deg)
        radius = request.terrain_radius_m
        spacing = min(30.0, radius)
        if (step < 1 or step != request.azimuth_resolution_deg or 360 % step
                or not isfinite(request.observer_height_m)
                or (360 // step) * ceil(radius / spacing) > 8192):
            raise ValueError("Terrain resolution must evenly divide 360 and fit the sampling limit")

        key = key_for("terrain-profile-v1", {
            "model": MODEL_VERSION, "manifest": self.revision, "height_reference": "surface",
            "point": (request.location.latitude, request.location.longitude), "absolute_observer": absolute_observer,
            "height_m": request.observer_height_m, "radius_m": radius,
            "azimuth_step_deg": step, "radial_step_m": spacing,
        })
        if not self.lock.acquire(blocking=False):
            raise TerrainUnavailable("Terrain provider is busy", retryable=True)
        try:
            if key in self.profiles:
                self.profiles.move_to_end(key)
                return self.profiles[key].model_copy(update={"cache_status": CacheStatus.hit}, deep=True)
            if self.init_failed:
                raise TerrainUnavailable("Terrain provider could not initialize")
            if self.provider is None:
                try:
                    self.provider = self.factory()
                except Exception as exc:  # noqa: BLE001 - isolate optional native provider startup failures
                    LOGGER.warning("terrain_init_failed category=%s", type(exc).__name__)
                    self.init_failed = True
                    raise TerrainUnavailable("Terrain provider could not initialize") from None
            try:
                point = GeoPoint(request.location.latitude, request.location.longitude)
                height = request.observer_height_m
                if absolute_observer is not None:
                    elevation, datum = absolute_observer
                    sources = self.provider.discover(point)
                    if len(sources) != 1 or sources[0].vertical_datum != datum:
                        raise TerrainUnavailable("DSM observer elevation datum or cell is unavailable")
                    sample = self.provider.sample_elevation(sources[0].dataset_id, point)
                    if sample.failure or sample.elevation_m_asl is None or sample.metadata.vertical_datum != datum:
                        raise TerrainUnavailable("DSM observer cell elevation is unavailable")
                    height = elevation - sample.elevation_m_asl
                    if not isfinite(height) or height < 0:
                        raise TerrainUnavailable("Observer is below the sampled DSM surface")
                result = self.provider.terrain_horizon(
                    point, height, radius, step, spacing,
                )
                profile = self._profile(result, step, radius, spacing, absolute_observer)
            except TerrainUnavailable:
                raise
            except Exception as exc:  # noqa: BLE001 - translate native and adapter failures at this boundary
                LOGGER.warning("terrain_read_failed category=%s", type(exc).__name__)
                raise TerrainUnavailable("Terrain data could not be read", retryable=True) from None
            if len(profile.samples) != 360 // step:
                return profile.model_copy(update={"cache_status": CacheStatus.bypass})
            self.profiles[key] = profile
            if len(self.profiles) > 64:
                self.profiles.popitem(last=False)
            return profile.model_copy(deep=True)
        finally:
            self.lock.release()

    def _profile(
        self, result: TerrainResult, step: int, radius: float, spacing: float,
        absolute_observer: tuple[float, str] | None = None,
    ) -> HorizonProfile:
        failures = [failure for failure in (result.failure, *(ray.failure for ray in result.rays)) if failure]
        if result.failure or (failures and absolute_observer is None):
            raise TerrainUnavailable("Complete terrain coverage is unavailable for this site and radius",
                                     retryable=any(failure.retryable for failure in failures))
        expected = set(range(0, 360, step))
        if (not result.sources or len(result.rays) != len(expected)
                or {ray.azimuth_deg for ray in result.rays} != expected
                or (absolute_observer is None and any(
                    ray.elevation_deg is None or not isfinite(ray.elevation_deg) for ray in result.rays
                ))):
            raise TerrainUnavailable("A complete terrain horizon is unavailable")
        samples = [
            ObstructionSample(azimuth_deg=ray.azimuth_deg, elevation_deg=ray.elevation_deg)
            for ray in sorted(result.rays, key=lambda ray: ray.azimuth_deg)
            if ray.failure is None and ray.elevation_deg is not None and isfinite(ray.elevation_deg)
        ]
        sources = result.sources
        first = sources[0]
        if ((absolute_observer is not None and first.vertical_datum != absolute_observer[1])
                or any((source.source, source.vertical_datum) != (first.source, first.vertical_datum)
                       for source in sources)):
            raise TerrainUnavailable("Terrain sources have incompatible provenance")
        ids = ", ".join(sorted({source.dataset_id for source in sources}))
        height_reference = ("Observer elevation is aligned to the DSM datum by a sampled surface offset."
                            if absolute_observer else "Observer height is above the sampled DSM surface.")
        provenance = DataProvenance(
            classification="dataset_estimated", source=first.source,
            retrieved_at=max(datetime.fromisoformat(source.retrieved_at) for source in sources),
            dataset_resolution_m=(max(source.horizontal_resolution_m for source in sources)
                                  if all(source.horizontal_resolution_m is not None for source in sources) else None),
            dataset_age_hours=(max(source.age_hours for source in sources)
                               if all(source.age_hours is not None for source in sources) else None),
            details=(f"Tiles: {ids}. Manifest SHA-256: {self.revision}. Vertical datum: {first.vertical_datum}. "
                     f"{height_reference} Radius {radius:g} m, "
                     f"radial spacing {spacing:g} m. {result.uncertainty}"),
        )
        return HorizonProfile(
            samples=samples, geometry_provenance=provenance, resolution_deg=step,
            sky_view_factor=sky_view_factor(samples) if len(samples) == len(expected) else None,
            missing_data=["building-scale, balcony and overhead obstructions"]
            + (["incomplete DSM rays"] if len(samples) < len(expected) else []),
            cache_status="miss", model_version=MODEL_VERSION,
        )
