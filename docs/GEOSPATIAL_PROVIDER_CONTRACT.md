# Geospatial provider contract

## Integration acceptance

Atanu can exercise dataset discovery, bounds checks, elevation samples and raster windows independently against `GeoProvider`. Supply one reproducible provider fixture with actual data attribution and one no-coverage example. Specify raster row direction, pixel-center transform, nodata mask, elevation datum and units. A provider error should carry its retryable status without leaking upstream credentials. Soumik will connect the validated adapter behind the existing horizon endpoint, enforce the radius and sampling budgets, and keep the manual profile fallback. A basemap alone provides location context and does not supply terrain obstruction samples.

`backend/app/geo/providers/interface.py` defines the stable typed protocol. Inputs use WGS84 latitude/longitude and bounds. Elevation is metres above sea level in the stated vertical datum. Building height is metres above ground. Null raster cells denote nodata; failures are structured with retryability. Metadata includes source, resolution, retrieval time and age. Providers discover datasets, check coverage, sample elevation, retrieve raster windows and return building geometry when available. They do not make drying recommendations. Soumik owns interface changes; Atanu implements providers against it.
