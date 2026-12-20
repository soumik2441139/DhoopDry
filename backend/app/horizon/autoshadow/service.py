"""Compose building, compatible DSM and user-supplied SkyScan angles."""

from datetime import UTC, datetime
from functools import lru_cache
from math import isfinite
from pathlib import Path
from threading import Lock

from shapely.errors import ShapelyError

from app.cache.local import LocalCache, key_for
from app.geo.providers.interface import GeoPoint
from app.horizon.engine import AUTOSHADOW_MODEL, MAX_SKYSCAN_GAP, bounded_angle_at, profile, sky_view_factor
from app.horizon.terrain import TerrainService, TerrainUnavailable
from app.schemas.generated import (
    CacheStatus,
    DataProvenance,
    HorizonEvidence,
    HorizonProfile,
    HorizonRayEvidence,
    HorizonRequest,
    ObstructionSample,
)

from .provider import MAX_RADIUS_M, BuildingProvider, BuildingsUnavailable, LocalBuildingProvider
from .rays import cast


def _bounded_references(references: list[str] | tuple[str, ...], maximum: int) -> list[str]:
    selected = [item[:200] for item in references[:maximum]]
    if len(references) > maximum:
        selected.append(f"{len(references) - maximum} additional references")
    return selected


@lru_cache(maxsize=1)
def configured_service(catalog_path: str) -> "AutoShadowService":
    return AutoShadowService(catalog_path)


class AutoShadowService:
    def __init__(self, catalog_path: str = "", provider: BuildingProvider | None = None):
        self.catalog_path = catalog_path
        self.provider = provider
        self.lock = Lock()
        self.profiles = LocalCache(max_entries=32)

    def _provider(self) -> BuildingProvider | None:
        with self.lock:
            if self.provider is None and self.catalog_path:
                try:
                    self.provider = LocalBuildingProvider.load(Path(self.catalog_path))
                except (OSError, ValueError, KeyError, TypeError, ShapelyError) as exc:
                    raise BuildingsUnavailable("Configured building catalog is invalid or unreadable") from exc
            return self.provider

    def horizon(self, request: HorizonRequest, terrain: TerrainService) -> HorizonProfile:
        return self.evidence(request, terrain).profile

    def evidence(self, request: HorizonRequest, terrain: TerrainService) -> HorizonEvidence:
        radius = request.terrain_radius_m
        step = int(request.azimuth_resolution_deg)
        if (not 1 <= radius <= MAX_RADIUS_M or not 1 <= step <= 90 or step != request.azimuth_resolution_deg
                or 360 % step or not isfinite(request.observer_height_m)
                or request.observer_height_m > 1000 or abs(request.location.latitude) >= 85
                or abs(request.location.longitude) == 180):
            raise ValueError("AutoShadow requires a 1–500 m radius and integer resolution dividing 360")
        if len(request.obstruction_samples or ()) > 72:
            raise ValueError("AutoShadow accepts at most 72 SkyScan samples")
        manual = profile(request.obstruction_samples, source="skyscan") if request.obstruction_samples else None
        provider = self._provider()
        if provider is None and manual is None:
            raise BuildingsUnavailable("Building data is not configured")
        revision = getattr(provider, "revision", None)
        key = None
        if revision and (terrain.factory is None or terrain.revision):
            key = key_for(AUTOSHADOW_MODEL, {"request": request.model_dump(mode="json"), "building_catalog": revision,
                                            "terrain_enabled": terrain.factory is not None, "terrain": terrain.revision})
            cached = self.profiles.get(key)
            if cached is not None:
                result = cached.model_copy(deep=True)
                result.profile.cache_status = CacheStatus.hit
                return result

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
            if revision:
                details.append(f"Catalog SHA-256: {revision}.")
            sources = sorted({source.dataset for item in query.buildings for source in item.sources})
            if sources:
                details.append(f"Footprint attribution: {', '.join(_bounded_references(sources, 16))}.")
            if any(part.height_evidence and part.height_evidence.startswith("floor assumption:")
                   for part in query.buildings):
                missing.add("some catalog heights use an operator-selected floor assumption")
            if query.ground_evidence:
                details.append(f"Ground evidence: {', '.join(_bounded_references(query.ground_evidence, 16))}.")
        else:
            missing.add("building catalog unavailable")
        if manual:
            details.append("User-supplied SkyScan angles interpolate only across arcs of at most 90 degrees.")
        details.append(f"Local radius {radius:g} m. Available silhouettes fuse by angular maximum unless "
                       "an exact SkyScan bearing reports uncertainty of 5 degrees or less.")

        samples = []
        evidence = []
        exact_manual = {sample.azimuth_deg for sample in manual.samples} if manual else set()
        for azimuth in range(0, 360, step):
            ray = rays.get(azimuth)
            building_angle = ray.elevation_deg if ray else None
            gaps = set(ray.missing) if ray else {"building catalog unavailable"}
            missing.update(gaps)
            dsm_angle = terrain_samples.get(azimuth)
            auto_angle = building_angle
            if terrain.factory is not None:
                auto_angle = (max(building_angle, dsm_angle)
                              if building_angle is not None and dsm_angle is not None else None)
                if dsm_angle is None:
                    gaps.add("DSM bearing unavailable")
            manual_angle, uncertainty = (bounded_angle_at(manual.samples, azimuth, MAX_SKYSCAN_GAP)
                                         if manual else (None, None))
            available = {"skyscan": manual_angle, "buildings": building_angle, "terrain": dsm_angle}
            preferred_manual = (azimuth in exact_manual and uncertainty is not None and uncertainty <= 5)
            if manual_angle is not None:
                angle = manual_angle if preferred_manual else max(a for a in available.values() if a is not None)
                if auto_angle is not None and abs(manual_angle - auto_angle) > max(5, uncertainty or 0):
                    gaps.add("SkyScan and automatic angles disagree")
                    missing.add("SkyScan and automatic angles disagree in at least one direction")
            else:
                angle = auto_angle
                if manual:
                    gaps.add("SkyScan bearing unavailable")
            used = ["skyscan"] if preferred_manual else [
                name for name, value in available.items() if angle is not None and value == angle
            ]
            chosen_uncertainty = uncertainty if used == ["skyscan"] else None
            if angle is not None:
                samples.append(ObstructionSample(azimuth_deg=azimuth, elevation_deg=angle,
                                                 uncertainty_deg=chosen_uncertainty))
            evidence.append(HorizonRayEvidence(
                azimuth_deg=azimuth, elevation_deg=angle, building_deg=building_angle, terrain_deg=dsm_angle,
                skyscan_deg=manual_angle, used_sources=used, uncertainty_deg=chosen_uncertainty, missing=sorted(gaps),
                building_height_evidence=_bounded_references(ray.height_evidence, 8) if ray else [],
            ))
        complete = len(samples) == 360 // step
        if not complete:
            missing.add(f"{360 // step - len(samples)} sampled directions have no supported obstruction angle")
        provenance = DataProvenance(
            classification=("synthetic_fixture" if query and query.snapshot.source == "synthetic_fixture"
                            else "dataset_estimated" if query and query.covered else
                            "sensor_estimated" if manual else "assumed"),
            source="AutoShadow", retrieved_at=datetime.now(UTC), details=" ".join(details),
        )
        cacheable = key is not None and (terrain.factory is None or len(terrain_samples) == 360 // step)
        horizon = HorizonProfile(
            samples=samples, geometry_provenance=provenance, resolution_deg=step,
            sky_view_factor=sky_view_factor(samples) if complete else None,
            missing_data=sorted(missing), cache_status="miss" if cacheable else "bypass", model_version=AUTOSHADOW_MODEL,
        )
        result = HorizonEvidence(profile=horizon, rays=evidence)
        if cacheable:
            self.profiles.put(key, result.model_copy(deep=True), ttl_seconds=300)
        return result
