import hashlib
import json
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from app.geo.providers.interface import GeoFailure, SourceMetadata
from app.horizon.catalog import verify_catalog
from app.horizon.terrain import TerrainService
from app.main import app


@pytest.fixture(autouse=True)
def restore_terrain_service():
    original = app.state.terrain
    yield
    app.state.terrain = original


@pytest.fixture
def request_body():
    return {
        "location": {"latitude": 20.2961, "longitude": 85.8245},
        "observer_height_m": 2,
        "geometry_source": "terrain",
        "azimuth_resolution_deg": 30,
        "terrain_radius_m": 900,
    }


def result(partial=False):
    failed = GeoFailure("nodata", "internal location omitted", False)
    return SimpleNamespace(
        failure=None,
        uncertainty="Synthetic test rays",
        sources=[SourceMetadata("test-tile", "unit-test provider", 30, "EGM2008",
                                "2026-12-19T12:00:00Z", None)],
        rays=[
            SimpleNamespace(azimuth_deg=bearing, elevation_deg=None if partial and bearing == 0 else 10,
                            failure=failed if partial and bearing == 0 else None)
            for bearing in range(0, 360, 30)
        ],
    )


def test_terrain_contract_and_cache(request_body):
    calls = []

    def compute(*args):
        calls.append(args)
        return result()

    def factory():
        calls.append("load")
        return SimpleNamespace(terrain_horizon=compute)

    app.state.terrain = TerrainService(factory, "a" * 64)
    with TestClient(app) as client:
        assert client.get("/health").status_code == 200
        assert not calls
        first = client.post("/api/v1/horizon", json=request_body)
        assert first.status_code == 200, first.text
        profile = first.json()
        assert profile["cache_status"] == "miss"
        assert len(profile["samples"]) == 12
        assert profile["geometry_provenance"]["classification"] == "dataset_estimated"
        assert "EGM2008" in profile["geometry_provenance"]["details"]
        assert profile["geometry_provenance"]["retrieved_at"].startswith("2026-12-19")
        assert profile["missing_data"] == ["building-scale, balcony and overhead obstructions"]
        cached = client.post("/api/v1/horizon", json=request_body).json()
        assert cached == {**profile, "cache_status": "hit"}
        assert len(calls) == 2
        moved = client.post("/api/v1/horizon", json={**request_body, "observer_height_m": 3})
        assert moved.json()["cache_status"] == "miss"
        assert calls[-1][1] == 3


def test_partial_or_disabled_terrain_and_manual_fallback(request_body):
    app.state.terrain = TerrainService()
    with TestClient(app) as client:
        disabled = client.post("/api/v1/horizon", json=request_body)
        assert disabled.status_code == 503 and disabled.json()["code"] == "missing_geometry"
        app.state.terrain = TerrainService(lambda: SimpleNamespace(terrain_horizon=lambda *_: result(partial=True)))
        partial = client.post("/api/v1/horizon", json=request_body)
        assert partial.status_code == 503 and partial.json()["retryable"] is False
        assert "internal location" not in partial.text
        assert not app.state.terrain.profiles
        invalid = client.post("/api/v1/horizon", json={**request_body, "azimuth_resolution_deg": 11})
        assert invalid.status_code == 422
        manual = client.post("/api/v1/horizon", json={
            **request_body, "geometry_source": "combined",
            "obstruction_samples": [{"azimuth_deg": angle, "elevation_deg": 5} for angle in (0, 120, 240)],
        })
        assert manual.status_code == 200
        assert manual.json()["geometry_provenance"]["classification"] == "manually_configured"
        assert "terrain" in manual.json()["missing_data"]


def test_catalog_rejects_tampered_or_extra_tiles(tmp_path):
    tiles = tmp_path / "tiles"
    tiles.mkdir()
    stem = "Copernicus_DSM_COG_10_N20_00_E085_00_DEM"
    tile = tiles / (stem + ".tif")
    tile.write_bytes(b"test")
    manifest = {"tiles": [{"stem": stem, "bytes": 4, "sha256": hashlib.sha256(b"test").hexdigest()}]}
    encoded = json.dumps(manifest, sort_keys=True, separators=(",", ":")).encode()
    (tmp_path / "manifest.json").write_bytes(encoded)
    revision = hashlib.sha256(encoded).hexdigest()
    verify_catalog(tiles, revision)
    with pytest.raises(ValueError, match="configured revision"):
        verify_catalog(tiles, "0" * 64)
    unlisted = tiles / "unlisted.tif"
    unlisted.touch()
    with pytest.raises(ValueError, match="does not match"):
        verify_catalog(tiles, revision)
    unlisted.unlink()
    tile.write_bytes(b"fake")
    with pytest.raises(ValueError, match="checksum mismatch"):
        verify_catalog(tiles, revision)
