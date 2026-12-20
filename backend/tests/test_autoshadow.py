"""Deterministic geometry checks. None of the fixtures represent surveyed buildings."""

import json
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from pyproj import CRS, Transformer
from shapely.geometry import MultiPolygon, box, mapping
from shapely.ops import transform

from app.geo.providers.interface import ElevationSample, GeoFailure, GeoPoint, SourceMetadata
from app.horizon.autoshadow.provider import LocalBuildingProvider
from app.horizon.autoshadow.service import AutoShadowService
from app.horizon.engine import profile_angle_at
from app.horizon.terrain import TerrainService
from app.main import app
from app.schemas.generated import AnalysisRequest, AnalysisResult, GeoLocation, HorizonRequest, WeatherForecast

NOW = datetime(2026, 12, 20, 5, tzinfo=UTC)
WGS84 = Transformer.from_crs(
    CRS.from_proj4("+proj=aeqd +lat_0=20.291 +lon_0=85.835 +datum=WGS84 +units=m"), 4326, always_xy=True,
)


def location(x=0, y=0):
    longitude, latitude = WGS84.transform(x, y)
    return GeoLocation(latitude=latitude, longitude=longitude)


def feature(identifier, poly, height=None, floors=None):
    return {
        "type": "Feature", "id": identifier, "geometry": mapping(transform(WGS84.transform, poly)),
        "properties": {"height": height, "num_floors": floors, "version": 2,
                       "source_date": NOW.isoformat(), "sources": [{"dataset": "test source"}]},
    }


def catalog(*features):
    return {
        "source": "synthetic_fixture", "version": "fixture-1", "retrieved_at": NOW.isoformat(),
        "source_date": NOW.isoformat(), "bounds": [85.832, 20.288, 85.838, 20.294],
        "vertical_datum": "EGM2008",
        "ground_zones": [{
            "geometry": mapping(box(85.832, 20.288, 85.838, 20.294)),
            "elevation_m": 40, "evidence": "synthetic level test plane",
        }],
        "data": {"type": "FeatureCollection", "features": features},
    }


def request(**kwargs):
    return HorizonRequest(**{
        "location": location(), "observer_height_m": 2, "geometry_source": "building",
        "azimuth_resolution_deg": 5, "terrain_radius_m": 100, **kwargs,
    })


def horizon(*features, terrain=None, **kwargs):
    service = AutoShadowService(provider=LocalBuildingProvider(catalog(*features)))
    return service.horizon(request(**kwargs), terrain or TerrainService())


SOUTH = feature("south", box(-3, -15, 3, -5), 25, 8)


def test_open_rooftop_and_host_below_roof():
    host = feature("host", box(-4, -4, 4, 4), 15)
    roof = horizon(host, observer_height_m=16)
    assert profile_angle_at(roof, 180) == 0
    assert roof.sky_view_factor == 1
    inside_host = horizon(host, observer_height_m=12)
    assert not inside_host.samples
    assert inside_host.sky_view_factor is None
    assert any("facade position is unknown" in reason for reason in inside_host.missing_data)
    at_wall = horizon(feature("wall", box(-4, -4, 4, 0), 15), observer_height_m=12)
    assert profile_angle_at(at_wall, 180) == 90
    assert profile_angle_at(at_wall, 0) == 0


def test_south_balcony_ten_metres_and_height():
    low = horizon(SOUTH)
    assert profile_angle_at(low, 180) == pytest.approx(77.735226, abs=1e-5)
    assert profile_angle_at(low, 0) == 0
    assert profile_angle_at(horizon(SOUTH, location=location(10)), 180) == 0
    assert profile_angle_at(horizon(SOUTH, observer_height_m=20), 180) == pytest.approx(45)
    assert profile_angle_at(horizon(SOUTH, observer_height_m=30), 180) == 0


def test_distance_height_and_direction_change_obstruction():
    small = feature("short", box(-3, -15, 3, -5), 7)
    distant = feature("distant", box(-3, -25, 3, -15), 25)
    behind = feature("north", box(-3, 5, 3, 15), 25)
    near_angle = profile_angle_at(horizon(SOUTH), 180)
    assert 0 < profile_angle_at(horizon(small), 180) < near_angle
    assert 0 < profile_angle_at(horizon(distant), 180) < near_angle
    assert profile_angle_at(horizon(behind), 180) == 0
    assert profile_angle_at(horizon(behind), 0) == pytest.approx(near_angle)


def test_unknown_height_floors_missing_coverage_and_ground():
    unknown = feature("unknown", box(-3, -15, 3, -5), floors=9)
    provider = LocalBuildingProvider(catalog(unknown))
    record, = provider.query(GeoPoint(20.291, 85.835), 100).buildings
    assert record.height_m is None and record.floor_count == 9 and record.version == "2"
    assert [source.dataset for source in record.sources] == ["test source"] and record.source_date == NOW
    assert record.missing_height == "no usable source height"
    partial = horizon(unknown)
    assert profile_angle_at(partial, 180) is None
    assert profile_angle_at(partial, 195) is None
    assert profile_angle_at(partial, 0) == 0
    assert partial.sky_view_factor is None
    outside = horizon(SOUTH, location=GeoLocation(latitude=20, longitude=85))
    assert not outside.samples
    assert "outside the building extract" in outside.missing_data
    no_ground = AutoShadowService(provider=LocalBuildingProvider({**catalog(SOUTH), "ground_zones": []}))
    partial = no_ground.horizon(request(), TerrainService())
    assert profile_angle_at(partial, 180) is None
    assert "missing compatible building or observer ground elevation" in partial.missing_data


def test_independent_building_base_elevation():
    provider = LocalBuildingProvider({
        **catalog(SOUTH),
        "building_bases": {"south": {"elevation_m": 22, "evidence": "synthetic lower ground"}},
    })
    result = AutoShadowService(provider=provider).horizon(request(), TerrainService())
    assert profile_angle_at(result, 180) == pytest.approx(45)
    assert "synthetic lower ground" in result.geometry_provenance.details


def dsm(partial=False, datum="EGM2008"):
    source = SourceMetadata("fixture-dsm", "synthetic DSM", 30, datum, NOW.isoformat(), None)
    calls = []

    def terrain_horizon(point, height, radius, step, spacing):
        calls.append(height)
        return SimpleNamespace(failure=None, sources=[source], uncertainty="fixture", rays=[
            SimpleNamespace(
                azimuth_deg=bearing,
                elevation_deg=None if partial and bearing == 0 else 20,
                failure=GeoFailure("nodata", "fixture gap", False) if partial and bearing == 0 else None,
            ) for bearing in range(0, 360, step)
        ])

    provider = SimpleNamespace(
        discover=lambda point: [source], sample_elevation=lambda _, point: ElevationSample(point, 41, source),
        terrain_horizon=terrain_horizon,
    )
    return TerrainService(lambda: provider), calls


def test_partial_terrain_and_duplicate_structures_combine_by_maximum():
    terrain, offsets = dsm(partial=True)
    joined = horizon(SOUTH, terrain=terrain)
    assert offsets == [1]  # Observer is at 42 m, DSM cell at 41 m.
    assert profile_angle_at(joined, 0) is None
    assert profile_angle_at(joined, 358) is None
    assert profile_angle_at(joined, 90) == 20
    assert profile_angle_at(joined, 180) == pytest.approx(77.735226, abs=1e-5)
    assert "incomplete DSM rays" in joined.missing_data
    assert "fixture-dsm" in joined.geometry_provenance.details
    assert not terrain.profiles
    incompatible, offsets = dsm(datum="EGM96")
    mismatch = horizon(SOUTH, terrain=incompatible)
    assert not mismatch.samples and not offsets
    assert any("datum" in message for message in mismatch.missing_data)
    below_surface, offsets = dsm()
    assert not horizon(SOUTH, terrain=below_surface, observer_height_m=0).samples
    assert not offsets


def test_conflicting_sources_overlaps_and_manual_fallback():
    duplicate = feature("duplicate", box(-3, -15, 3, -5), 10)
    conflict = horizon(SOUTH, duplicate)
    assert profile_angle_at(conflict, 180) is None
    assert "conflicting heights for overlapping footprints" in conflict.missing_data
    # A distinct overlapping footprint does not contribute twice.
    overlap = feature("overlap", box(-8, -12, 8, -7), 12)
    assert profile_angle_at(horizon(SOUTH, overlap), 180) == profile_angle_at(horizon(SOUTH), 180)
    manual = [{"azimuth_deg": az, "elevation_deg": 12, "uncertainty_deg": 2} for az in (150, 210)]
    filled = horizon(SOUTH, duplicate, obstruction_samples=manual)
    assert profile_angle_at(filled, 180) == 12
    narrow = horizon(SOUTH, duplicate, obstruction_samples=[
        {"azimuth_deg": 45, "elevation_deg": 15}, {"azimuth_deg": 270, "elevation_deg": 15},
    ])
    assert profile_angle_at(narrow, 180) is None
    disagreement = horizon(SOUTH, obstruction_samples=manual)
    assert profile_angle_at(disagreement, 180) > 77
    assert any("disagree" in reason for reason in disagreement.missing_data)


def test_direction_evidence_measured_correction_and_cache():
    terrain, _ = dsm()
    service = AutoShadowService(provider=LocalBuildingProvider(catalog(SOUTH)))
    override = request(obstruction_samples=[{"azimuth_deg": 180, "elevation_deg": 12, "uncertainty_deg": 3}])
    report = service.evidence(override, terrain)
    south = next(ray for ray in report.rays if ray.azimuth_deg == 180)
    assert south.building_deg > 77 and south.terrain_deg == 20
    assert south.elevation_deg == south.skyscan_deg == 12
    assert south.used_sources == ["skyscan"]
    assert south.uncertainty_deg == 3 and "SkyScan and automatic angles disagree" in south.missing
    empty = TerrainService()
    virgin = service.evidence(override, empty)
    assert virgin.profile.cache_status == "miss"
    virgin.rays.clear()
    cached = service.evidence(override, empty)
    assert cached.profile.cache_status == "hit" and len(cached.rays) == 72
    metres_apart = service.evidence(request(location=location(10)), empty)
    assert metres_apart.profile.cache_status == "miss"
    assert profile_angle_at(metres_apart.profile, 180) == 0


def test_ground_connected_parts_replace_parent_footprint():
    parent = feature("parent", box(-5, -15, 5, -5), 31)
    part = feature("part", box(-5, -15, 5, -5), 7)
    part["properties"]["building_id"] = "parent"
    record = catalog(parent)
    record["source"] = "overture"
    record["parts_data"] = {"type": "FeatureCollection", "features": [part]}
    provider = LocalBuildingProvider(record)
    query = provider.query(GeoPoint(20.291, 85.835), 100)
    assert [item.identifier for item in query.buildings] == ["part"]
    part_horizon = AutoShadowService(provider=provider).horizon(request(), TerrainService())
    assert profile_angle_at(part_horizon, 180) == pytest.approx(45)
    part["properties"]["min_height"] = 3
    provider = LocalBuildingProvider(record)
    assert profile_angle_at(AutoShadowService(provider=provider).horizon(request(), TerrainService()), 180) is None


def test_height_evidence_precedence_and_opt_in_floor_assumption():
    record = catalog(SOUTH, feature("floors", box(-5, 5, 5, 10), floors=4))
    record["floor_height_assumption_m"] = 3.1
    record["measured_heights"] = {"south": {"height_m": 22, "evidence": "fixture independent height"}}
    south, floors = LocalBuildingProvider(record).buildings
    assert south.height_m == 22 and "fixture independent height" in south.height_evidence
    assert floors.height_m == pytest.approx(12.4) and floors.height_evidence.startswith("floor assumption")


def test_multipolygon_holes_and_intersection():
    multi = feature("multi", MultiPolygon([box(-8, -8, -5, -6), box(5, -8, 8, -6)]), 25)
    assert profile_angle_at(horizon(multi), 180) == 0
    assert profile_angle_at(horizon(multi), 135) > 0
    courtyard = box(-8, -8, 8, 8).difference(box(-4, -4, 4, 4))
    assert profile_angle_at(horizon(feature("courtyard", courtyard, 6)), 180) == pytest.approx(45)


def test_osm_relation_members_and_provenance():
    outer = [(85.834, 20.290), (85.836, 20.290), (85.836, 20.292), (85.834, 20.292)]
    inner = [(85.8345, 20.2905), (85.8355, 20.2905), (85.8355, 20.2915), (85.8345, 20.2915)]
    elements = [{"type": "node", "id": i, "lon": x, "lat": y} for i, (x, y) in enumerate(outer + inner)]
    elements += [
        {"type": "way", "id": 100, "nodes": [0, 1, 2]},
        {"type": "way", "id": 101, "nodes": [2, 3, 0]},
        {"type": "way", "id": 102, "nodes": [4, 5, 6, 7, 4]},
        {"type": "relation", "id": 200, "version": 9, "timestamp": NOW.isoformat(),
         "tags": {"type": "multipolygon", "building": "yes", "height": "30 ft", "building:levels": "3"},
         "members": [{"type": "way", "ref": i, "role": role}
                     for i, role in [(100, "outer"), (101, "outer"), (102, "inner")]]},
    ]
    manifest = catalog()
    bounds = dict(zip(("minlon", "minlat", "maxlon", "maxlat"), manifest["bounds"]))
    provider = LocalBuildingProvider({
        **manifest, "source": "openstreetmap", "data": {"bounds": bounds, "elements": elements},
    })
    record, = provider.buildings
    assert record.identifier == "relation/200"
    assert record.height_m == pytest.approx(9.144)
    assert record.floor_count == 3 and record.source_date == NOW and record.version == "9"
    assert len(record.geometry.geoms[0].interiors) == 1


@pytest.fixture
def building_only_terrain():
    original = app.state.terrain
    app.state.terrain = TerrainService()
    try:
        yield
    finally:
        app.state.terrain = original


@pytest.mark.usefixtures("building_only_terrain")
def test_api_to_solar_radiation_and_drying_recommendation(monkeypatch, tmp_path):
    path = tmp_path / "buildings.json"
    path.write_text(json.dumps(catalog(SOUTH)), encoding="utf-8")
    monkeypatch.setenv("DHOOPDRY_BUILDING_CATALOG", str(path))
    with TestClient(app) as client:
        profiles = []
        for place in (location(), location(10)):
            response = client.post("/api/v1/horizon", json=request(location=place).model_dump(mode="json"))
            assert response.status_code == 200, response.text
            profiles.append(response.json())
        invalid = client.post("/api/v1/horizon", json={**request().model_dump(mode="json"), "building_url": "test"})
        assert invalid.status_code == 422
    items = [{
        "timestamp": NOW + timedelta(hours=i + 1), "temperature_c": 25, "relative_humidity_pct": 50,
        "wind_speed_mps": 2, "precipitation_mm": 0, "precipitation_probability_pct": 0,
        "direct_radiation_wm2": 500, "diffuse_radiation_wm2": 0, "solar_irradiance_wm2": 500,
        "dew_point_c": 14, "wind_direction_deg": 0, "cloud_cover_pct": 0,
    } for i in range(3)]
    forecast = WeatherForecast(
        location=location(), source_timestamp=NOW, retrieved_at=NOW, hours=items,
        radiation_temporal_basis="preceding_hour_average",
        provenance={"classification": "synthetic_fixture", "source": "test", "retrieved_at": NOW}, quality_notes=[],
    )
    analysis_request = AnalysisRequest(location=location(), forecast_hours=3, spots=[
        {"spot_id": name, "name": name, "type": "balcony", "observer_height_m": 2,
         "location": place, "geometry_assumptions": [], "horizon_profile": profile}
        for name, place, profile in zip(("shaded", "clear"), (location(), location(10)), profiles)
    ])
    async def fixture_forecast(*_):
        return forecast, "bypass"

    monkeypatch.setattr(app.state.weather, "forecast", fixture_forecast)
    with TestClient(app) as client:
        response = client.post("/api/v1/analyze", json=analysis_request.model_dump(mode="json", exclude_none=True))
    assert response.status_code == 200, response.text
    result = AnalysisResult.model_validate(response.json())
    assert result.recommendation.spot_id == "clear"
    shaded, clear = result.spots
    assert shaded.hourly_exposure[1].sunlit is False
    assert shaded.hourly_exposure[1].incoming_radiation_wm2 == 0
    assert clear.hourly_exposure[1].sunlit is True
    assert clear.hourly_exposure[1].incoming_radiation_wm2 == 500
    assert clear.relative_opportunity_score > shaded.relative_opportunity_score
    analysis_request.spots[0].horizon_profile = horizon(
        feature("missing-height", box(-3, -15, 3, -5))
    )
    with TestClient(app) as client:
        response = client.post("/api/v1/analyze", json=analysis_request.model_dump(mode="json", exclude_none=True))
    assert response.status_code == 200, response.text
    result = AnalysisResult.model_validate(response.json())
    assert result.spots[0].hourly_exposure[1].sunlit is None
    assert "shaded: unsupported AutoShadow solar direction" in result.uncertainty.missing_inputs
