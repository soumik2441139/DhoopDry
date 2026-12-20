"""Compose building, compatible DSM and user-supplied SkyScan angles."""

from datetime import UTC, datetime
from functools import lru_cache
from math import isfinite
from pathlib import Path
from threading import Lock

from shapely.errors import ShapelyError

from app.geo.providers.interface import GeoPoint
from app.horizon.engine import AUTOSHADOW_MODEL, bounded_angle_at, profile, sky_view_factor
from app.horizon.terrain import TerrainService, TerrainUnavailable
from app.schemas.generated import DataProvenance, HorizonProfile, HorizonRequest, ObstructionSample

from .provider import MAX_RADIUS_M, BuildingProvider, BuildingsUnavailable, LocalBuildingProvider
from .rays import cast


@lru_cache(maxsize=1)
def configured_service(catalog_path: str) -> "AutoShadowService":
    return AutoShadowService(catalog_path)


class AutoShadowService:
    def __init__(self, catalog_path: str = "", provider: BuildingProvider | None = None):
        self.catalog_path = catalog_path
        self.provider = provider
        self.lock = Lock()

    def _provider(self) -> BuildingProvider | None:
        with self.lock:
            if self.provider is None and self.catalog_path:
                try:
                    self.provider = LocalBuildingProvider.load(Path(self.catalog_path))
                except (OSError, ValueError, KeyError, TypeError, ShapelyError) as exc:
                    raise BuildingsUnavailable("Configured building catalog is invalid or unreadable") from exc
            return self.provider

    def horizon(self, request: HorizonRequest, terrain: TerrainService) -> HorizonProfile:
        radius = request.terrain_radius_m
        step = int(request.azimuth_resolution_deg)
        if (not 1 <= radius <= MAX_RADIUS_M or not 1 <= step <= 90 or step != request.azimuth_resolution_deg
                or 360 % step or not isfinite(request.observer_height_m)
                or request.observer_height_m > 1000 or abs(request.location.latitude) >= 85
                or abs(request.location.longitude) == 180):
            raise ValueError("AutoShadow requires a 1–500 m radius and integer resolution dividing 360")
        manual = profile(request.obstruction_samples, source="skyscan") if request.obstruction_samples else None
        provider = self._provider()
        if provider is None and manual is None:
            raise BuildingsUnavailable("Building data is not configured")

        point = GeoPoint(request.location.latitude, request.location.longitude)
        query = provider.query(point, radius) if provider else None
        rays = {ray.azimuth_deg: ray for ray in cast(query, request.observer_height_m, radius, step)} if query else {}
        terrain_profile = None
        details = []
        missing = {"overhangs, trees and fine facade details"}
        if terrain.factory is None:
            missing.add("DSM terrain is disabled; obstruction outside the building radius is unknown")
        elif query and query.ground_elevation_m is not None and query.vertical_datum:
            try:
                terrain_profile = terrain.horizon_for_observer(
                    request, query.ground_elevation_m + request.observer_height_m, query.vertical_datum
                )
            except TerrainUnavailable as exc:
                missing.add(f"DSM terrain unavailable: {exc}")
        else:
            missing.add("DSM terrain unavailable: compatible absolute observer elevation is missing")
        terrain_samples = ({sample.azimuth_deg: sample.elevation_deg for sample in terrain_profile.samples}
                           if terrain_profile else {})
        if terrain_profile:
            details.append(f"DSM: {terrain_profile.geometry_provenance.details}")
            if terrain_profile.missing_data and "incomplete DSM rays" in terrain_profile.missing_data:
                missing.add("incomplete DSM rays")
        if query:
            snapshot = query.snapshot
            date = snapshot.source_date.isoformat() if snapshot.source_date else "unknown"
            details.append(f"Buildings: {snapshot.source}, snapshot {snapshot.version}, source date {date}, "
                           f"retrieved {snapshot.retrieved_at.isoformat()}, ground datum {query.vertical_datum}. "
                           "Extract coverage describes query extent; mapping completeness is unverified.")
            sources = sorted({source.dataset for item in query.buildings for source in item.sources})
            if sources:
                details.append(f"Footprint attribution: {', '.join(sources)}.")
            if query.ground_evidence:
                details.append(f"Ground evidence: {', '.join(query.ground_evidence)}.")
        else:
            missing.add("building catalog unavailable")
        if manual:
            details.append("User-supplied SkyScan angles interpolate only across arcs of at most 90 degrees.")
        details.append(f"Local radius {radius:g} m. Available silhouettes fuse by angular maximum.")

        samples = []
        for azimuth in range(0, 360, step):
            ray = rays.get(azimuth)
            building_angle = ray.elevation_deg if ray else None
            if ray:
                missing.update(ray.missing)
            dsm_angle = terrain_samples.get(azimuth)
            auto_angle = building_angle
            if terrain.factory is not None:
                auto_angle = (max(building_angle, dsm_angle)
                              if building_angle is not None and dsm_angle is not None else None)
            manual_angle, uncertainty = bounded_angle_at(manual.samples, azimuth, 90) if manual else (None, None)
            # A manual estimate can fill a gap, while known automatic obstructions remain relevant.
            if manual_angle is not None:
                known = [angle for angle in (manual_angle, building_angle, dsm_angle) if angle is not None]
                angle = max(known)
                if auto_angle is not None and abs(manual_angle - auto_angle) > max(5, uncertainty or 0):
                    missing.add("SkyScan and automatic angles disagree in at least one direction")
            else:
                angle = auto_angle
            if angle is not None:
                samples.append(ObstructionSample(azimuth_deg=azimuth, elevation_deg=angle,
                                                 uncertainty_deg=uncertainty))
        complete = len(samples) == 360 // step
        if not complete:
            missing.add(f"{360 // step - len(samples)} sampled directions have no supported obstruction angle")
        provenance = DataProvenance(
            classification=("synthetic_fixture" if query and query.snapshot.source == "synthetic_fixture"
                            else "dataset_estimated" if query and query.covered else
                            "sensor_estimated" if manual else "assumed"),
            source="AutoShadow", retrieved_at=datetime.now(UTC), details=" ".join(details),
        )
        return HorizonProfile(
            samples=samples, geometry_provenance=provenance, resolution_deg=step,
            sky_view_factor=sky_view_factor(samples) if complete else None,
            missing_data=sorted(missing), cache_status="bypass", model_version=AUTOSHADOW_MODEL,
        )
