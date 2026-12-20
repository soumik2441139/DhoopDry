# AutoShadow backend handoff

## API for Sagnik

Call the existing `POST /api/v1/horizon` once per drying spot. Use the spot coordinates and the observer height above local ground in metres. A rooftop input should include the height from ground to the clothesline. Send the actual balcony pin where possible. A pin snapped into the building below its roof can be modelled as inside the host.

```json
{
  "location": {"latitude": 20.291, "longitude": 85.835},
  "observer_height_m": 8,
  "geometry_source": "building",
  "azimuth_resolution_deg": 5,
  "terrain_radius_m": 150,
  "obstruction_samples": [
    {"azimuth_deg": 150, "elevation_deg": 12, "uncertainty_deg": 3},
    {"azimuth_deg": 210, "elevation_deg": 14, "uncertainty_deg": 3}
  ]
}
```

- WGS84 coordinates and true-north clockwise bearings follow OpenAPI v1.0.0. AutoShadow supports an integer step that evenly divides 360, from 1° to 90°, a radius from 1 to 500 m, an observer height from 0 to 1,000 m, and up to 72 distinct optional SkyScan bearings. Use raw SkyScan bearings from this spot. A missing SkyScan sector cannot be recovered from a profile already interpolated by the legacy SkyScan endpoint.
- A 200 response is the existing `HorizonProfile`, with `model_version: "horizon-autoshadow-1"`. `samples` contains supported angles in degrees. For a sample grid with gaps, bearings absent from the array are unknown. Draw gaps across missing grid cells, including at north. An angle of 0° means the local model found no obstruction in that sampled direction. Mapping completeness remains unverified. `sky_view_factor` is null for a partial grid. `geometry_provenance` identifies dataset or SkyScan evidence, and `missing_data` carries uncertainty and coverage notes.
- Send the full returned profile as `spots[].horizon_profile` to `POST /api/v1/analyze` with the matching spot location. Preserve the model version and nominal resolution so the analysis leaves unsupported directions unfilled. For an unsupported daytime solar bearing, `hourly_exposure[].sunlit` is null and the radiation score uses a labelled open-sky estimate.
- An unconfigured building catalog without SkyScan, an invalid configured catalog, or a query above the candidate budget returns 503 `missing_geometry`. A configured catalog without geographic coverage can return 200 with an empty profile and a coverage note. Invalid requests return 422. Existing manual, terrain, `combined`, stored SkyScan and weather-only flows keep their current inputs.
- The frontend can use its current generated request and response types. The AutoShadow build adds no public fields. Please review the sparse profile and unknown sunshine handling before wiring the planner.

## Provider and elevation evidence

Set `DHOOPDRY_BUILDING_CATALOG` to the absolute path of an operator-staged JSON catalog and restart the process when replacing that catalog. The backend performs local reads and accepts no client-supplied data paths or URLs.

The catalog has `source` (`overture`, `openstreetmap` or `synthetic_fixture`), `version`, `retrieved_at`, optional `source_date`, `bounds` as west/south/east/north, and `data`. The dates use ISO 8601 with a timezone. Stage a WGS84 GeoJSON FeatureCollection of Overture buildings, a bounded OSM API 0.6 map JSON response, or normalized GeoJSON carrying OSM tags. Automatic extraction uses one catalog at a time. Prefer Overture for footprint coverage and consider OSM when it provides better local evidence. Keep the original snapshot, attribution and applicable license with any redistribution. [Overture building schema](https://docs.overturemaps.org/schema/reference/buildings/building/) · [OpenStreetMap building tags](https://wiki.openstreetmap.org/wiki/S3DB).

The internal `BuildingProvider.query(GeoPoint, radius_m)` returns bounded candidate polygons in an observer-centred azimuthal equidistant projection, with positive x east and positive y north. It returns coverage, snapshot metadata, feature IDs, source heights, floor counts, per-feature versions and attributions, optional base elevations, missing-height reasons and the observer's ground evidence. The catalog caps size at 12 MiB and its bounding box at 0.05° per axis. An indexed query enforces 256 footprints and 12,000 vertices. Source heights are used as reported. OSM floors are retained separately from roof height. Neither source is treated as a complete building inventory.

For quantitative rays, stage ground evidence with one shared `vertical_datum` (`EGM2008`, `EGM96`, or `WGS84_ELLIPSOID`). A `ground_zones` entry supplies WGS84 polygon `geometry`, constant `elevation_m` and a short `evidence` reference. Use a constant-elevation zone only where the evidence supports it. The observer pin must be covered. A whole-building footprint can use that same kind of ground zone or an independent `building_bases` entry keyed by feature ID, with `elevation_m` and `evidence`. Use GeoJSON IDs or OSM IDs such as `way/123` and `relation/456`. Per-building evidence takes precedence. Height above ground is added to the referenced building base to obtain the roof elevation.

Copernicus GLO-30 uses EGM2008. For AutoShadow, its adapter converts the independently referenced observer elevation to an offset above the sampled DSM cell. A datum mismatch, missing cell or observer below the cell leaves the DSM contribution unavailable. If terrain is configured, an automatic grid cell requires both building and DSM support. Manual SkyScan can supply a missing angle where its bearings cover the direction, keeping the maximum of supported estimates. Manual arcs wider than 90° stay unsupported. The maximum uses angular silhouettes and avoids adding a footprint height to a DSM cell that already includes the structure.

Crossing a solid host wall from inside or at the facade to a roof above the observer can produce a 90° obstruction. At or above the roof, the host contributes no positive angle. Hole interiors and tangential contacts are treated separately from prism interiors. Overlaps combine by maximum, while footprints with over 85% intersection-over-union and more than 1 m disagreement in source height make their affected rays unknown. These thresholds identify likely duplicate or conflicting records. Position error, missing footprints, coarse azimuth sampling and the use of flat tops can all affect the result. The model does not resolve overhangs, elevated parts, sloped roof profiles or vegetation. Field validation of sunlight and fabric drying is pending.

## Real-data smoke evidence

Both Bhubaneswar extracts used WGS84 bounds `[85.833, 20.289, 85.837, 20.293]` and a 150 m query from `20.291, 85.835`. The Delhi check used the same radius. A supported bearing on these footprint-only snapshots indicates that no indexed footprint intersected the sampled ray. All three profiles had null sky-view factors.

| Snapshot | Footprints in extract | Query candidates | Usable source heights | Floor counts | Supported rays |
| --- | ---: | ---: | ---: | ---: | ---: |
| Bhubaneswar, Overture `2026-12-16.0` | 205 | 98 | 0 | 0 | 10 / 72 |
| Bhubaneswar, OSM API 0.6 | 51 | 27 | 0 | 0 | 37 / 72 |
| Delhi, OSM API 0.6 | 141 | 26 | 0 | 23 | 20 / 72 |

- Overture was retrieved at `2026-12-20T05:25:17.079868Z`. The downloaded GeoJSON SHA-256 was `5213fbdcff1b6ea9e791112a818390b22ca9203fc3bf658dcdf2bdb4ccffdec5`.
- OSM was retrieved at `2026-12-20T05:18:32.640839Z`, with the most recent included building edit at `2023-12-16T12:51:19Z`. The raw JSON SHA-256 was `18d0b67e2868b246ffa30797999aac14d578e7f30dc0b88b590e57e70c9fb94d`. [Bhubaneswar OSM map request](https://www.openstreetmap.org/api/0.6/map.json?bbox=85.833,20.289,85.837,20.293).
- Delhi OSM was retrieved at `2026-12-20T05:29:05.497842Z` using bounds `[77.2205, 28.6235, 77.2275, 28.6305]` and centre `28.627, 77.224`. The raw SHA-256 was `7bb0780c80f21a37663d1b61c20bd07aabff119ee4cebc0e5a80434db7bc8a73`. A smaller export was rejected because it omitted a member way from a building relation. [Delhi OSM map request](https://www.openstreetmap.org/api/0.6/map.json?bbox=77.2205,28.6235,77.2275,28.6305).
- Overture includes some Google Open Buildings footprint attribution. Google's separate 2.5D Temporal product estimates height on an approximately 4 m effective grid. Its latest annual layer is 2023, and modelled roof positions can be shifted. Joining those raster values to footprints needs sampling, alignment and independent height checks. The smoke tests used no heights from that product. [Google Open Buildings 2.5D Temporal](https://sites.research.google/gr/open-buildings/temporal/).

To reproduce, download the bounded OSM map response above or export the pinned Overture `building` layer with `overturemaps download --release 2026-12-16.0 --bbox=85.833,20.289,85.837,20.293 -f geojson --type=building -o bbs.geojson`. Keep raw files outside Git. Set `PYTHONPATH=backend` from the repository root and run the following with the actual retrieval timestamp and a new catalog path.

```text
python scripts/smoke_autoshadow.py bbs.geojson catalog.json --source overture --version 2026-12-16.0 --source-date 2026-12-16T00:00:00Z --retrieved-at 2026-12-20T05:25:17.079868Z --bounds 85.833 20.289 85.837 20.293
python -m pytest -q backend/tests validation/tests
```

Deterministic fixtures verified positive and negative host cases, missing elevation, conflicting footprints, partial terrain, datum alignment and the change in sunlight and drying rank between two spots 10 m apart. Real-data acceptance for quantitative roof angles and radiation remains pending a source with usable heights, independently referenced bases and a surveyed spot.
