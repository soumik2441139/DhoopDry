"""Windowed Copernicus GLO-30 surface reads via Rasterio's GDAL GTiff driver."""

from contextlib import ExitStack
from dataclasses import dataclass
from datetime import UTC, datetime
from math import atan2, ceil, degrees, isfinite
from pathlib import Path

import numpy as np
import rasterio
from pyproj import Geod
from rasterio.errors import RasterioError
from rasterio.windows import Window, from_bounds

from .interface import ElevationSample, GeoFailure, GeoPoint, RasterWindow, SourceMetadata

GEOD = Geod(ellps="WGS84")
OUTSIDE = GeoFailure("outside_coverage", "No configured tile covers this location", False)
INVALID = GeoFailure("provider_failure", "Invalid WGS84 coordinates or sampling parameters", False)
NODATA = GeoFailure("nodata", "Surface height unavailable in the raster mask", False)
IO_ERROR = GeoFailure("provider_failure", "Configured elevation tile could not be read", True)
READ_ERRORS = (OSError, RasterioError)


def valid(point):
    return (
        isfinite(point.latitude)
        and -90 <= point.latitude <= 90
        and isfinite(point.longitude)
        and -180 <= point.longitude <= 180
    )


@dataclass(frozen=True)
class HorizonRay:
    azimuth_deg: float
    elevation_deg: float | None
    failure: GeoFailure | None


@dataclass(frozen=True)
class TerrainHorizon:
    rays: list[HorizonRay]
    sources: list[SourceMetadata]
    failure: GeoFailure | None
    uncertainty: str = (
        "Finite rays sample a nominal 30 m surface. Terrain between samples, nearby walls, "
        "canopy and the true observer ground level are uncertain."
    )


class CopernicusProvider:
    """Use a trusted directory of local GLO-30 tiles (or mounted files)."""

    def __init__(self, directory: Path):
        self.tiles = {}
        # Configuration errors must be visible to the deploying operator.
        paths = sorted(Path(directory).glob("Copernicus_DSM_COG_10_*_DEM.tif"))
        if not 1 <= len(paths) <= 256:
            raise ValueError("Configure between one and 256 GLO-30 GeoTIFF tiles")
        for path in paths:
            with rasterio.open(path) as src:
                affine = src.transform
                if (
                    src.driver != "GTiff"
                    or src.crs != rasterio.CRS.from_epsg(4326)
                    or src.count != 1
                    or affine.a <= 0
                    or affine.e >= 0
                    or affine.b
                    or affine.d
                ):
                    raise ValueError("Expected a north-up WGS84 single-band GeoTIFF")
                self.tiles[path.stem] = (path, src.bounds)

    def _meta(self, dataset_id):
        return SourceMetadata(
            dataset_id, "Copernicus DEM GLO-30 Public", 30.0, "EGM2008", datetime.now(UTC).isoformat(), None
        )

    def covers(self, dataset_id: str, point: GeoPoint) -> bool:
        if not valid(point) or dataset_id not in self.tiles:
            return False
        _, bounds = self.tiles[dataset_id]
        return bounds.left <= point.longitude < bounds.right and bounds.bottom < point.latitude <= bounds.top

    def discover(self, point: GeoPoint) -> list[SourceMetadata]:
        return [self._meta(key) for key in self.tiles if self.covers(key, point)]

    @staticmethod
    def _read(src, point):
        row, col = src.index(point.longitude, point.latitude)
        cell = src.read(1, window=Window(col, row, 1, 1), masked=True, out_dtype="float64")
        if cell.size != 1 or np.ma.is_masked(cell[0, 0]) or not np.isfinite(cell[0, 0]):
            return None
        return float(cell[0, 0])

    def sample_elevation(self, dataset_id: str, point: GeoPoint) -> ElevationSample:
        failure, height = None, None
        if not valid(point):
            failure = INVALID
        elif not self.covers(dataset_id, point):
            failure = OUTSIDE
        else:
            try:
                with rasterio.open(self.tiles[dataset_id][0]) as src:
                    height = self._read(src, point)
                if height is None:
                    failure = NODATA
            except READ_ERRORS:
                failure = IO_ERROR
        return ElevationSample(point, height, self._meta(dataset_id), failure)

    def raster_window(self, dataset_id: str, bounds_wgs84: tuple[float, float, float, float]) -> RasterWindow:
        west, south, east, north = bounds_wgs84
        result = RasterWindow(bounds_wgs84, [], self._meta(dataset_id))

        def failed(reason):
            return RasterWindow(bounds_wgs84, [], result.metadata, reason)

        if not (valid(GeoPoint(south, west)) and valid(GeoPoint(north, east)) and west < east and south < north):
            return failed(INVALID)
        if dataset_id not in self.tiles:
            return failed(OUTSIDE)
        path, bbox = self.tiles[dataset_id]
        if west < bbox.left or east > bbox.right or north > bbox.top or south < bbox.bottom:
            return failed(OUTSIDE)
        try:
            with rasterio.open(path) as src:
                # Snap outwards, discounting floating-point noise at pixel boundaries.
                raw = from_bounds(*bounds_wgs84, transform=src.transform)
                c, r = int(round(raw.col_off, 9)), int(round(raw.row_off, 9))
                window = Window(
                    c, r, ceil(round(raw.col_off + raw.width, 9)) - c, ceil(round(raw.row_off + raw.height, 9)) - r
                )
                if window.width * window.height > 262144:
                    return failed(INVALID)
                data = src.read(1, window=window, masked=True, out_dtype="float64").filled(np.nan)
                actual_bounds = src.window_bounds(window)
            values = [[float(v) if np.isfinite(v) else None for v in row] for row in data]
            return RasterWindow(actual_bounds, values, result.metadata)
        except READ_ERRORS:
            return failed(IO_ERROR)

    def buildings(self, point: GeoPoint, radius_m: float):
        if not valid(point) or not isfinite(radius_m) or radius_m <= 0:
            return INVALID
        return GeoFailure("nodata", "This surface raster supplies no building footprints", False)

    def terrain_horizon(
        self,
        point: GeoPoint,
        observer_height_m: float,
        radius_m: float,
        azimuth_step_deg: int = 10,
        radial_step_m: float = 30,
    ) -> TerrainHorizon:
        """Observer height above sampled DSM. A missing cell invalidates its whole ray."""
        if (
            not valid(point)
            or not isfinite(observer_height_m)
            or observer_height_m < 0
            or not 0 < radius_m <= 50000
            or not 1 <= radial_step_m <= radius_m
            or type(azimuth_step_deg) is not int
            or not 1 <= azimuth_step_deg <= 90
            or 360 % azimuth_step_deg
            or (360 // azimuth_step_deg) * ceil(radius_m / radial_step_m) > 8192
        ):
            return TerrainHorizon([], [], INVALID)
        sources, opened, rays = {}, {}, []
        with ExitStack() as stack:

            def sample(position):
                key = next((k for k in self.tiles if self.covers(k, position)), None)
                if key is None:
                    return None, OUTSIDE
                if key not in sources:
                    sources[key] = self._meta(key)
                try:
                    if key not in opened:
                        opened[key] = stack.enter_context(rasterio.open(self.tiles[key][0]))
                    value = self._read(opened[key], position)
                    return value, NODATA if value is None else None
                except READ_ERRORS:
                    return None, IO_ERROR

            ground, failure = sample(point)
            if failure:
                return TerrainHorizon([], list(sources.values()), failure)
            for bearing in range(0, 360, azimuth_step_deg):
                highest = -90.0
                for i in range(1, ceil(radius_m / radial_step_m) + 1):
                    distance = min(i * radial_step_m, radius_m)
                    lon, lat, _ = GEOD.fwd(point.longitude, point.latitude, bearing, distance)
                    height, failure = sample(GeoPoint(lat, lon))
                    if failure:
                        break
                    highest = max(highest, degrees(atan2(height - ground - observer_height_m, distance)))
                rays.append(HorizonRay(bearing, None if failure else highest, failure))
        return TerrainHorizon(rays, list(sources.values()), None)
