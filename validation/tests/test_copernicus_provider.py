"""All generated rasters below are synthetic geometry, in metres."""

from math import atan2, degrees

import numpy as np
import pytest
import rasterio
from app.geo.providers.copernicus import CopernicusProvider
from app.geo.providers.interface import GeoPoint
from rasterio.transform import from_origin

STEP = 1 / 3600
CENTER = GeoPoint(0, 0)
TILE = "Copernicus_DSM_COG_10_SYNTHETIC_DEM"


def tile(directory, name=TILE, left=-2.5 * STEP, data=None):
    values = np.full((5, 5), 100, dtype="float32") if data is None else data
    with rasterio.open(
        directory / (name + ".tif"),
        "w",
        driver="GTiff",
        height=5,
        width=5,
        count=1,
        dtype="float32",
        crs=4326,
        nodata=-9999,
        transform=from_origin(left, 2.5 * STEP, STEP, STEP),
    ) as src:
        src.write(values, 1)


@pytest.fixture
def provider(tmp_path):
    data = np.full((5, 5), 100, dtype="float32")
    data[1, 2], data[2, 1], data[0, 0] = 132, -9999, 0
    tile(tmp_path, data=data)
    return CopernicusProvider(tmp_path)


def test_sample_and_window(provider):
    assert provider.discover(CENTER)[0].vertical_datum == "EGM2008"
    assert provider.sample_elevation(TILE, CENTER).elevation_m_asl == 100
    bounds = (-2.5 * STEP, -2.5 * STEP, 2.5 * STEP, 2.5 * STEP)
    window = provider.raster_window(TILE, bounds)
    assert window.bounds_wgs84 == pytest.approx(bounds)
    assert window.values_m_asl[2] == [100, None, 100, 100, 100]
    assert window.values_m_asl[0][0] == 0
    assert provider.sample_elevation(TILE, GeoPoint(0, -STEP)).failure.code == "nodata"


def test_known_rays_and_missing_cells(provider):
    result = provider.terrain_horizon(CENTER, 2, 60, 90, 30)
    north, east, south, west = result.rays
    assert [r.azimuth_deg for r in result.rays] == [0, 90, 180, 270]
    assert north.elevation_deg == pytest.approx(45)
    assert (
        east.elevation_deg
        == south.elevation_deg
        == pytest.approx(degrees(atan2(-2, 60)))
    )
    assert west.elevation_deg is None and west.failure.code == "nodata"
    assert result.sources[0].dataset_id == TILE and result.uncertainty


def test_invalid_and_absent(provider):
    assert provider.discover(GeoPoint(80, 80)) == []
    assert (
        provider.sample_elevation(TILE, GeoPoint(80, 80)).failure.code
        == "outside_coverage"
    )
    assert (
        provider.sample_elevation(TILE, GeoPoint(float("nan"), 0)).failure.code
        == "provider_failure"
    )
    assert provider.raster_window(TILE, (1, 1, 0, 0)).failure
    assert (
        provider.raster_window(TILE, (-1, -1, 1, 1)).failure.code == "outside_coverage"
    )
    assert provider.terrain_horizon(CENTER, 0, 50000, 1, 1).failure
    assert provider.buildings(CENTER, 50).code == "nodata"


def test_read_failure_after_discovery(provider, tmp_path):
    (tmp_path / (TILE + ".tif")).unlink()
    assert provider.sample_elevation(TILE, CENTER).failure.code == "provider_failure"
    assert (
        provider.raster_window(TILE, (0, 0, STEP, STEP)).failure.code
        == "provider_failure"
    )
    assert (
        provider.terrain_horizon(CENTER, 0, 60, 90).failure.code == "provider_failure"
    )


def test_cross_tile_ray(tmp_path):
    tile(tmp_path)
    boundary_point = GeoPoint(0, 2 * STEP)
    first = CopernicusProvider(tmp_path).terrain_horizon(boundary_point, 0, 30, 90)
    assert first.rays[1].failure.code == "outside_coverage"
    tile(tmp_path, "Copernicus_DSM_COG_10_NEIGHBOUR_DEM", left=2.5 * STEP)
    joined = CopernicusProvider(tmp_path).terrain_horizon(boundary_point, 0, 30, 90)
    assert joined.rays[1].elevation_deg == 0 and len(joined.sources) == 2


def test_projected_raster_cannot_be_misread_as_degrees(tmp_path):
    tile(tmp_path)
    with rasterio.open(tmp_path / (TILE + ".tif"), "r+") as dataset:
        dataset.crs = "EPSG:3857"
    with pytest.raises(ValueError, match="WGS84"):
        CopernicusProvider(tmp_path)
