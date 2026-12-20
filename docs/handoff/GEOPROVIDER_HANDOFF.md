# Copernicus surface provider handoff

For Atanu (independent validation) and Soumik (integration). Implementation and deterministic tests are in commit `5d80439` on `sagnik-geo-provider`, based on integration commit `a2f05c9`. The adapter implements the existing GeoProvider methods. Its additional terrain_horizon method returns internal ray results. Endpoint wiring is a separate integration step.

## Dataset and configuration

Use Copernicus DEM GLO-30 Public Cloud Optimized GeoTIFFs. Preserve the original tile names and the product licence/attribution with any distribution. Land coverage depends on the published tile list. Ocean or unavailable tiles yield outside_coverage when absent from the configured directory. The vertical reference is EGM2008, with heights in metres. Nominal horizontal posting is about 30 m. East-west spacing varies by latitude. See the [dataset registry and licence](https://registry.opendata.aws/copernicus-dem/) and [tile layout](https://copernicus-dem-30m.s3.amazonaws.com/readme.html).

For the Bhubaneswar check download [tile N20 E085](https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N20_00_E085_00_DEM/Copernicus_DSM_COG_10_N20_00_E085_00_DEM.tif). Verified SHA256 was `de5c6c9fb88889fe7341f2f04db1b7b66ec6bf44a688e1a862264944a5790a13`. Stage the file by its original name outside Git. Delhi requires its own covering tile. Include neighboring tiles within the chosen radius, especially near seams.

## Use from the backend

Install the integration branch's backend dependencies including Rasterio (GDAL GTiff driver), NumPy and pyproj. From backend/ use:

```python
from pathlib import Path
from app.geo.providers.copernicus import CopernicusProvider
from app.geo.providers.interface import GeoPoint

provider = CopernicusProvider(Path("/data/glo30"))
point = GeoPoint(20.2961, 85.8245)
tiles = provider.discover(point)
if tiles:
    elevation = provider.sample_elevation(tiles[0].dataset_id, point)
    print(elevation.elevation_m_asl, elevation.failure)
horizon = provider.terrain_horizon(point, observer_height_m=2, radius_m=900,
                                   azimuth_step_deg=30, radial_step_m=30)
print(horizon.failure, horizon.sources, horizon.rays, horizon.uncertainty)
```

Soumik can supply the trusted tile directory from application configuration and initialize the catalog once per process. The adapter opens GDAL datasets per request. It accepts staged local or mounted files. For Lambda, arrange read access to the selected tiles and include GDAL-compatible native dependencies. Scope any data download to a known manifest and storage budget before enabling the endpoint. The adapter itself does no network discovery. Empty, corrupt or incompatible startup catalogs raise configuration errors. Treat these as dependency failures at the composition boundary.

Map successful heights and terrain rays to existing model inputs. Use dataset_estimated provenance and preserve tile IDs, retrieval timestamps, resolution and assumptions. Dataset age remains unknown. Check both horizon.failure and every ray.failure before constructing a complete profile. Keep the manual fallback available for absent coverage or incomplete rays. Do not interpolate across failed rays without an explicit validated policy. Include tile version/checksum, observer-height convention, ray spacing and radius in cache keys.

## Geometry, bounds and uncertainty

Input coordinates use WGS84. Bounds are west, south, east, north. Rasterio applies the file geotransform. Samples use the containing pixel. A snapped raster window reports actual outer bounds and north-first rows with west-first columns. Nodata, masks and nonfinite values produce missing heights. A window must fit its named tile and at most 262,144 pixels. The horizon reader can cross tile boundaries.

Azimuth runs clockwise from true north. Samples follow WGS84 geodesics out to the requested radius. Each ray reports the maximum atan2 of vertical rise over horizontal distance. Negative horizons are retained. Observer height is an offset above the sampled **surface**. A reported building height above ground cannot be added blindly to a DSM that already includes the roof. Nearby walls, balcony ceilings, individual buildings and small ridges may be unresolved. Fixed spacing can miss ridges between samples. Earth curvature and atmospheric refraction are omitted. Use short ranges pending independent validation. The implementation caps the radius at 50 km, work at 8,192 ray samples and the catalog at 256 tiles. A building query returns an explicit unavailable result.

## Verification and tomorrow's review

Verified locally with Rasterio 1.4.4 and GDAL 3.10.3. From the repository root set PYTHONPATH to backend and run `python -m pytest -q backend/tests validation/tests`. All 23 tests passed. The provider and validation lint checks passed. Synthetic cases cover a 45° rise to the north, flat terrain with a raised observer, negative angles, zero elevation, nodata on a single ray, invalid bounds and coordinates, read failure and neighbor-tile coverage.

For the distributed real tile above, the example returned 43.95372009277344 m, twelve finite rays, 1.5146° north and 5.4937° west. A Delhi query on this Bhubaneswar-only catalog had no coverage. These are reproducibility observations. No surveyed accuracy or building-shadow validation has been performed.

Atanu should independently reproduce the raster indices and heights with GDAL tools, compare bearings against a separately implemented GIS terrain profile, check high-latitude spacing and multi-tile seams on real files, and assess angular/radial sensitivity, curvature and DSM observer bias against field measurements. Record coordinates, datum, tile versions, missing coverage and sampling parameters with the results.

## Integration verification after PR 2

GitHub records PR #2 as merged in 843fe45. Integration revision 8488a20 includes the unchanged reader and Soumik's optional terrain adapter in backend/app/horizon/terrain.py. Configure DHOOPDRY_TERRAIN_PROVIDER=copernicus-local, DHOOPDRY_TERRAIN_HEIGHT_REFERENCE=surface, DHOOPDRY_TERRAIN_TILE_DIR and DHOOPDRY_TERRAIN_MANIFEST_SHA256 using the verified two-tile manifest and the existing staging script. Invoke POST /api/v1/horizon with geometry_source=terrain and an explicit surface-relative observer height. scripts/smoke_terrain.py illustrates cache checks and how to pass the result to analysis. Keep a manual SkyScan horizon separate. On this revision the focused provider and integration tests (validation/tests and backend/tests/test_terrain.py) passed, 9 total. Offline Bhubaneswar sampling reproduced the elevation and north bearing above.
An added CRS regression test confirms that a projected GeoTIFF is rejected before angular indexing. The focused suite now passes 10 tests.
