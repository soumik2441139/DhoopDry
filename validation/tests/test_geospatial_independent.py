"""Independent geospatial validation tests for CopernicusProvider, TerrainService, and azimuth conventions."""

from datetime import UTC, datetime
from math import atan2, cos, degrees, radians, sin
from types import SimpleNamespace

import numpy as np
import pytest
import rasterio
from pyproj import Geod
from rasterio.transform import from_origin

from app.geo.providers.copernicus import CopernicusProvider
from app.geo.providers.interface import GeoPoint
from app.horizon.engine import angle_at, obstruction_angle, profile, sky_view_factor
from app.horizon.terrain import TerrainService, TerrainUnavailable
from app.schemas.generated import GeoLocation, HorizonRequest, ObstructionSample
from app.solar.engine import positions

STEP_1ARCSEC = 1.0 / 3600.0
GEOD = Geod(ellps="WGS84")

REPRESENTATIVE_CITIES = {
    "Bhubaneswar": (20.2961, 85.8245),
    "Kolkata": (22.5726, 88.3639),
    "Delhi": (28.6139, 77.2090),
    "Shimla": (31.1048, 77.1734),
    "Mumbai": (19.0760, 72.8777),
}


def _write_synthetic_tile(
    directory,
    name: str,
    west: float,
    north: float,
    data: np.ndarray,
    step: float = STEP_1ARCSEC,
    crs: int | str = 4326,
    nodata: float = -9999.0,
):
    path = directory / f"{name}.tif"
    with rasterio.open(
        path,
        "w",
        driver="GTiff",
        height=data.shape[0],
        width=data.shape[1],
        count=1,
        dtype="float32",
        crs=crs,
        nodata=nodata,
        transform=from_origin(west, north, step, step),
    ) as dst:
        dst.write(data.astype("float32"), 1)
    return path


def _independent_reference_horizon(
    tile_paths: list,
    lat: float,
    lon: float,
    observer_height_m: float,
    radius_m: float,
    az_step_deg: int,
    radial_step_m: float,
) -> dict[int, float | None]:
    """Independent reference ray-caster using raw rasterio + pyproj without importing app.geo."""
    datasets = [rasterio.open(p) for p in tile_paths]
    try:
        def read_elev(qlat: float, qlon: float) -> float | None:
            for ds in datasets:
                b = ds.bounds
                if b.left <= qlon < b.right and b.bottom < qlat <= b.top:
                    r, c = ds.index(qlon, qlat)
                    val = ds.read(1, window=rasterio.windows.Window(c, r, 1, 1), masked=True)[0, 0]
                    if np.ma.is_masked(val) or not np.isfinite(val):
                        return None
                    return float(val)
            return None

        ground = read_elev(lat, lon)
        assert ground is not None
        out = {}
        n_steps = int(np.ceil(radius_m / radial_step_m))
        for az in range(0, 360, az_step_deg):
            max_ang = -90.0
            failed = False
            for i in range(1, n_steps + 1):
                d = min(i * radial_step_m, radius_m)
                qlon, qlat, _ = GEOD.fwd(lon, lat, az, d)
                h = read_elev(qlat, qlon)
                if h is None:
                    failed = True
                    break
                ang = degrees(atan2(h - (ground + observer_height_m), d))
                if ang > max_ang:
                    max_ang = ang
            out[az] = None if failed else max_ang
        return out
    finally:
        for ds in datasets:
            ds.close()


@pytest.mark.parametrize("city,coords", list(REPRESENTATIVE_CITIES.items()))
def test_representative_city_geodesic_and_synthetic_ridge_agreement(tmp_path, city, coords):
    """Independently verify CopernicusProvider against reference ray-caster at all 5 Indian cities."""
    lat, lon = coords
    nrows, ncols = 61, 61
    half = 30
    west = lon - (half + 0.5) * STEP_1ARCSEC
    north = lat + (half + 0.5) * STEP_1ARCSEC

    # Build an analytical E-W ridge to the south (rows > half) and flat elsewhere
    data = np.full((nrows, ncols), 50.0, dtype="float32")
    data[half + 5 :, :] = 120.0  # +70 m ridge ~150 m south of observer

    tile_name = "Copernicus_DSM_COG_10_N00_00_E000_00_DEM"
    path = _write_synthetic_tile(tmp_path, tile_name, west, north, data)

    provider = CopernicusProvider(tmp_path)
    pt = GeoPoint(lat, lon)
    tiles = provider.discover(pt)
    assert len(tiles) == 1
    assert tiles[0].vertical_datum == "EGM2008"
    assert tiles[0].horizontal_resolution_m == 30.0

    sample = provider.sample_elevation(tile_name, pt)
    assert sample.failure is None
    assert sample.elevation_m_asl == pytest.approx(50.0)

    horizon = provider.terrain_horizon(pt, observer_height_m=2.0, radius_m=600.0, azimuth_step_deg=30, radial_step_m=30.0)
    assert horizon.failure is None
    ref = _independent_reference_horizon([path], lat, lon, 2.0, 600.0, 30, 30.0)

    for ray in horizon.rays:
        assert ray.failure is None
        assert ray.elevation_deg == pytest.approx(ref[ray.azimuth_deg], abs=1e-9)

    # South (180 deg) must see the +70m ridge; North (0 deg) must see flat 50m -> negative angle from 2m observer
    south = next(r for r in horizon.rays if r.azimuth_deg == 180)
    north_ray = next(r for r in horizon.rays if r.azimuth_deg == 0)
    assert south.elevation_deg > 15.0
    assert north_ray.elevation_deg < 0.0


def test_east_west_arcsecond_spacing_shrinks_with_latitude():
    """Verify 1-arcsecond E-W ground spacing shrinks as cos(lat), critical for Shimla vs Mumbai."""
    for city, (lat, lon) in REPRESENTATIVE_CITIES.items():
        _, _, dist_ew = GEOD.inv(lon, lat, lon + STEP_1ARCSEC, lat)
        _, _, dist_ns = GEOD.inv(lon, lat, lon, lat + STEP_1ARCSEC)
        expected_ew = dist_ns * cos(radians(lat))
        assert dist_ew == pytest.approx(expected_ew, rel=0.01), f"Unexpected E-W spacing for {city}"
        assert 25.0 < dist_ew < 30.0


def test_multi_tile_seam_crossing_four_quadrants(tmp_path):
    """Verify rays crossing a 4-tile corner seam match independent reference."""
    # 2x2 grid of 11x11 tiles meeting at (lat=20.0, lon=85.0)
    n = 11
    step = STEP_1ARCSEC
    names = [
        ("Copernicus_DSM_COG_10_N20_00_E084_00_DEM", 84.0 - 0.5 * step, 20.0 + (n - 0.5) * step, 100.0),
        ("Copernicus_DSM_COG_10_N20_00_E085_00_DEM", 85.0 - 0.5 * step, 20.0 + (n - 0.5) * step, 130.0),
        ("Copernicus_DSM_COG_10_N19_00_E084_00_DEM", 84.0 - 0.5 * step, 20.0 - 0.5 * step, 100.0),
        ("Copernicus_DSM_COG_10_N19_00_E085_00_DEM", 85.0 - 0.5 * step, 20.0 - 0.5 * step, 115.0),
    ]
    # Note: make tiles touch cleanly without overlap:
    # West tiles: [85 - n*step, 85), East tiles: [85, 85 + n*step)
    # North tiles: (20, 20 + n*step], South tiles: (20 - n*step, 20]
    specs = [
        ("Copernicus_DSM_COG_10_N20_00_E084_00_DEM", 85.0 - n * step, 20.0 + n * step, 100.0),
        ("Copernicus_DSM_COG_10_N20_00_E085_00_DEM", 85.0, 20.0 + n * step, 130.0),
        ("Copernicus_DSM_COG_10_N19_00_E084_00_DEM", 85.0 - n * step, 20.0, 100.0),
        ("Copernicus_DSM_COG_10_N19_00_E085_00_DEM", 85.0, 20.0, 115.0),
    ]
    paths = []
    for name, west, north, val in specs:
        arr = np.full((n, n), val, dtype="float32")
        paths.append(_write_synthetic_tile(tmp_path, name, west, north, arr, step=step))

    provider = CopernicusProvider(tmp_path)
    # Observer just inside SW tile, 1.5 pixels from the seam
    obs_lat = 20.0 - 1.5 * step
    obs_lon = 85.0 - 1.5 * step
    horizon = provider.terrain_horizon(
        GeoPoint(obs_lat, obs_lon), observer_height_m=0.0, radius_m=150.0, azimuth_step_deg=45, radial_step_m=30.0
    )
    assert horizon.failure is None
    ref = _independent_reference_horizon(paths, obs_lat, obs_lon, 0.0, 150.0, 45, 30.0)
    for ray in horizon.rays:
        assert ray.failure is None
        assert ray.elevation_deg == pytest.approx(ref[ray.azimuth_deg], abs=1e-9)
    # NE (45 deg) crosses into the +30m NE tile; SE/E (90 deg) crosses into +15m SE tile
    ne = next(r for r in horizon.rays if r.azimuth_deg == 45)
    e = next(r for r in horizon.rays if r.azimuth_deg == 90)
    w = next(r for r in horizon.rays if r.azimuth_deg == 270)
    assert ne.elevation_deg > e.elevation_deg > w.elevation_deg


def test_raster_window_orientation_and_crs_rejection(tmp_path):
    """Verify north-first/west-first raster_window ordering and rejection of non-north-up/projected CRS."""
    arr = np.arange(25, dtype="float32").reshape((5, 5))
    name = "Copernicus_DSM_COG_10_N20_00_E085_00_DEM"
    _write_synthetic_tile(tmp_path, name, 85.0, 20.0 + 5 * STEP_1ARCSEC, arr)
    provider = CopernicusProvider(tmp_path)
    win = provider.raster_window(name, (85.0, 20.0, 85.0 + 5 * STEP_1ARCSEC, 20.0 + 5 * STEP_1ARCSEC))
    assert win.failure is None
    # Row 0 is northmost (values 0..4), row 4 is southmost (values 20..24)
    assert win.values_m_asl[0] == [0.0, 1.0, 2.0, 3.0, 4.0]
    assert win.values_m_asl[4] == [20.0, 21.0, 22.0, 23.0, 24.0]

    # South-up transform (positive y pixel scale) must be rejected
    bad_dir = tmp_path / "south_up"
    bad_dir.mkdir()
    bad_path = bad_dir / f"{name}.tif"
    with rasterio.open(
        bad_path, "w", driver="GTiff", height=5, width=5, count=1, dtype="float32", crs=4326,
        transform=rasterio.Affine(STEP_1ARCSEC, 0, 85.0, 0, STEP_1ARCSEC, 20.0),
    ) as dst:
        dst.write(arr, 1)
    with pytest.raises(ValueError, match="north-up"):
        CopernicusProvider(bad_dir)


def test_nearest_pixel_quantization_error_on_steep_slope(tmp_path):
    """Quantify nearest-pixel quantization vs continuous linear slope (no bilinear interpolation)."""
    nrows, ncols = 21, 21
    step = STEP_1ARCSEC
    # Linear slope rising northward at 0.5 m per metre (~26.6 deg, Shimla-like relief)
    lat0, lon0 = 31.1048, 77.1734
    west = lon0 - 10.5 * step
    north = lat0 + 10.5 * step
    data = np.zeros((nrows, ncols), dtype="float32")
    for r in range(nrows):
        # row 10 is observer; rows < 10 are north
        dy_m = (10 - r) * 30.87
        data[r, :] = max(0.0, dy_m * 0.5)
    name = "Copernicus_DSM_COG_10_N31_00_E077_00_DEM"
    _write_synthetic_tile(tmp_path, name, west, north, data, step=step)
    provider = CopernicusProvider(tmp_path)
    # Sample at 15m north (falls inside row 10 or row 9 depending on exact cell center)
    qlon, qlat, _ = GEOD.fwd(lon0, lat0, 0, 15.0)
    sampled = provider.sample_elevation(name, GeoPoint(qlat, qlon)).elevation_m_asl
    continuous = 15.0 * 0.5
    # Nearest-cell sampling yields either 0.0 or ~15.4 m (quantization error >= 7.5 m on steep slope)
    assert abs(sampled - continuous) > 5.0


def test_terrain_service_datum_alignment_and_cache_isolation(tmp_path):
    """Verify TerrainService aligns absolute EGM2008 observer elevation and isolates cache keys."""
    arr = np.full((21, 21), 100.0, dtype="float32")
    arr[0:5, :] = 130.0  # ridge to the north
    name = "Copernicus_DSM_COG_10_N20_00_E085_00_DEM"
    _write_synthetic_tile(tmp_path, name, 85.0 - 10.5 * STEP_1ARCSEC, 20.0 + 10.5 * STEP_1ARCSEC, arr)
    provider = CopernicusProvider(tmp_path)
    service = TerrainService(lambda: provider, revision="a" * 64)

    req = HorizonRequest(
        location=GeoLocation(latitude=20.0, longitude=85.0),
        observer_height_m=2.0,
        geometry_source="terrain",
        azimuth_resolution_deg=90,
        terrain_radius_m=300.0,
    )
    # Surface-relative 2m -> observer at 102m ASL
    p_rel = service.horizon(req)
    # Absolute 102m EGM2008 -> identical profile
    p_abs = service.horizon_for_observer(req, elevation_m=102.0, datum="EGM2008")
    assert [s.elevation_deg for s in p_rel.samples] == pytest.approx([s.elevation_deg for s in p_abs.samples])
    assert p_abs.cache_status == "miss"

    # Repeating absolute query hits cache
    p_abs_hit = service.horizon_for_observer(req, elevation_m=102.0, datum="EGM2008")
    assert p_abs_hit.cache_status == "hit"

    # Different absolute elevation must NOT hit same cache entry
    p_higher = service.horizon_for_observer(req, elevation_m=112.0, datum="EGM2008")
    assert p_higher.cache_status == "miss"
    assert p_higher.samples[0].elevation_deg < p_abs.samples[0].elevation_deg

    # Observer below sampled DSM surface must fail explicitly
    with pytest.raises(TerrainUnavailable, match="below the sampled DSM surface"):
        service.horizon_for_observer(req, elevation_m=95.0, datum="EGM2008")

    # Incompatible vertical datum must fail explicitly
    with pytest.raises(TerrainUnavailable, match="datum"):
        service.horizon_for_observer(req, elevation_m=102.0, datum="WGS84")


def test_azimuth_convention_consistency_pvlib_and_horizon():
    """Verify pvlib solar azimuth (0=N, 90=E, 180=S, 270=W) matches horizon profile_angle_at."""
    delhi = GeoLocation(latitude=28.6139, longitude=77.2090)
    # Winter solstice morning (~03:30 UTC = 09:00 IST -> SE), solar noon (~06:50 UTC -> S), afternoon (~10:30 UTC -> SW)
    times = [
        datetime(2025, 12, 21, 3, 30, tzinfo=UTC),
        datetime(2025, 12, 21, 6, 50, tzinfo=UTC),
        datetime(2025, 12, 21, 10, 30, tzinfo=UTC),
    ]
    pos = positions(delhi, times)
    assert 90 < pos[0].azimuth_deg < 160  # morning SE
    assert 165 < pos[1].azimuth_deg < 195  # noon S
    assert 200 < pos[2].azimuth_deg < 270  # afternoon SW

    # Southern obstruction centered at 180 deg must match noon solar azimuth
    samples = [ObstructionSample(azimuth_deg=az, elevation_deg=45.0 if az == 180 else 0.0) for az in range(0, 360, 30)]
    assert angle_at(samples, pos[1].azimuth_deg) > 20.0
    assert angle_at(samples, 0.0) == 0.0
    assert obstruction_angle(18.4, 10.0, 10.0) == pytest.approx(degrees(atan2(8.4, 10.0)))


def test_sky_view_factor_isotropic_exactness_and_nonuniform_limitation():
    """Verify SVF = cos^2(h) for uniform ring, and document non-uniform sample weighting limitation."""
    uniform_30 = [ObstructionSample(azimuth_deg=az, elevation_deg=30.0) for az in range(0, 360, 30)]
    assert sky_view_factor(uniform_30) == pytest.approx(cos(radians(30.0)) ** 2, abs=1e-9)

    uniform_0 = [ObstructionSample(azimuth_deg=az, elevation_deg=0.0) for az in range(0, 360, 30)]
    assert sky_view_factor(uniform_0) == pytest.approx(1.0, abs=1e-9)

    # Non-uniform cluster: 2 samples at 45 deg, 1 sample at 0 deg -> unweighted mean biases toward cluster
    nonuniform = [
        ObstructionSample(azimuth_deg=0, elevation_deg=45.0),
        ObstructionSample(azimuth_deg=10, elevation_deg=45.0),
        ObstructionSample(azimuth_deg=180, elevation_deg=0.0),
    ]
    svf = sky_view_factor(nonuniform)
    assert svf == pytest.approx((0.5 + 0.5 + 1.0) / 3.0, abs=1e-9)
