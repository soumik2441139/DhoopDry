# AutoShadow backend handoff

## API for Sagnik

The science branch and the mobile capture work in [PR #7](https://github.com/soumik2441139/DhoopDry/pull/7) touch some of the same planner files. Review their merge together. The science branch consumes backend hourly values and requests sparse SkyScan storage. Preserve PR #7's reviewed sensor-capture work when integrating it. A physical phone check remains part of that handoff.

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
- Send the full returned profile as `spots[].horizon_profile` to `POST /api/v1/compare` with the matching spot location. Preserve the model version and nominal resolution so the analysis leaves unsupported directions unfilled. The legacy `/api/v1/analyze` response still works for existing clients. In the structured result, use `spots[].relative_opportunity_score` for the best window and `spots[].hourly_conditions[].relative_hourly_suitability` for the selected hour. Match readings by `timestamp`. The solar position is evaluated at `solar_position_timestamp`. For an unsupported daytime bearing, the received direct component is null and `open_sky_fallback` identifies a score that uses unadjusted forecast evidence.
- For a diagnostic view, send the same request to `POST /api/v1/horizon/evidence`. The response includes the v1 profile and a complete bearing grid with nullable building, terrain and SkyScan angles, the sources used, missing evidence and any available angular uncertainty. A retained sample can still have a missing-source note when another source supplied its angle.
- Send `preserve_gaps=true` to `POST /api/v1/skyscan/profile` to persist the original measurements and retain arcs wider than 90° as unknown. Pass optional timezone-aware `measured_at` in the query and the existing `orientation_calibration` field in the body. Submit corrected measurements to create a new profile reference. An opt-in profile returns raw bearings with no nominal step. For AutoShadow, pass raw measured bearings into `obstruction_samples`. The legacy dense SkyScan output cannot recover the original angles.
- An unconfigured building catalog without SkyScan, an invalid configured catalog, or a query above the candidate budget returns 503 `missing_geometry`. A configured catalog without geographic coverage can return 200 with an empty profile and a coverage note. Invalid requests return 422. Existing manual, terrain, `combined`, stored SkyScan and weather-only flows keep their current inputs.
- The frontend can use its current generated request and response types. The AutoShadow build adds no public fields. Please review the sparse profile and unknown sunshine handling before wiring the planner.

## Provider and elevation evidence

Set `DHOOPDRY_BUILDING_CATALOG` to the absolute path of an operator-staged JSON catalog and restart the process when replacing that catalog. The backend performs local reads and accepts no client-supplied data paths or URLs.

The catalog has `source` (`overture`, `openstreetmap` or `synthetic_fixture`), `version`, `retrieved_at`, optional `source_date`, `bounds` as west/south/east/north, and `data`. The dates use ISO 8601 with a timezone. Stage a WGS84 GeoJSON FeatureCollection of Overture buildings, a bounded OSM API 0.6 map JSON response, or normalized GeoJSON carrying OSM tags. Automatic extraction uses one catalog at a time. Prefer Overture for footprint coverage and consider OSM when it provides better local evidence. Keep the original snapshot, attribution and applicable license with any redistribution. [Overture building schema](https://docs.overturemaps.org/schema/reference/buildings/building/) · [OpenStreetMap building tags](https://wiki.openstreetmap.org/wiki/S3DB).

The internal `BuildingProvider.query(GeoPoint, radius_m)` returns bounded candidate polygons in an observer-centred azimuthal equidistant projection, with positive x east and positive y north. It returns coverage, snapshot metadata, feature IDs, source heights, floor counts, per-feature versions and attributions, optional base elevations, missing-height reasons and the observer's ground evidence. The catalog caps size at 12 MiB and its bounding box at 0.05° per axis. An indexed query enforces 256 footprints and 12,000 vertices. An operator-staged `measured_heights` entry can take precedence over the source height. Supply `height_m` and an `evidence` reference keyed by feature ID. Floor counts are preserved by default. An operator who has a defensible local assumption can set `floor_height_assumption_m`. Derived heights are labelled in the response. Neither source is treated as a complete building inventory.

An Overture catalog can include the corresponding `building_part` export under `parts_data`. A ground-connected part with `building_id` replaces the matching portion of its parent's outline. The unmatched portion of the parent remains. Raised or unsupported parts remain uncertain. Ray casting enforces an intersection budget and checks a two-second computation deadline between bearings. The process-local profile cache is capped at 32 entries for five minutes. It keys the exact observer, radius, step, manual samples and dataset revisions. Incomplete configured DSM results bypass cache.

For quantitative rays, stage ground evidence with one shared `vertical_datum` (`EGM2008`, `EGM96`, or `WGS84_ELLIPSOID`). A `ground_zones` entry supplies WGS84 polygon `geometry`, constant `elevation_m` and a short `evidence` reference. Use a constant-elevation zone only where the evidence supports it. The observer pin must be covered. A whole-building footprint can use that same kind of ground zone or an independent `building_bases` entry keyed by feature ID, with `elevation_m` and `evidence`. Use GeoJSON IDs or OSM IDs such as `way/123` and `relation/456`. Per-building evidence takes precedence. Height above ground is added to the referenced building base to obtain the roof elevation.

Copernicus GLO-30 uses EGM2008. For AutoShadow, its adapter converts the independently referenced observer elevation to an offset above the sampled DSM cell. A datum mismatch, missing cell or observer below the cell leaves the DSM contribution unavailable. If terrain is configured, an automatic grid cell requires both building and DSM support. Manual SkyScan can supply a missing angle where its bearings cover the direction, keeping the maximum of supported estimates. Manual arcs wider than 90° stay unsupported. The maximum uses angular silhouettes and avoids adding a footprint height to a DSM cell that already includes the structure.

A pin inside a footprint below its roof leaves the facade position unresolved and preserves an unknown building angle. A ray from the facade into a solid wall may produce a 90° obstruction. At or above the roof, the host contributes no positive angle. Hole interiors and tangential contacts are treated separately from prism interiors. Overlaps combine by maximum, while footprints with over 85% intersection-over-union and more than 1 m disagreement in source height make their affected rays unknown. An exact SkyScan bearing takes precedence when the user reports uncertainty of 5° or less. Disagreements remain visible. These thresholds are modeling policy. Position error, missing footprints, coarse azimuth sampling and flat tops can all affect the result. The model does not resolve overhangs, raised parts, sloped roofs or vegetation. Field validation remains pending.

## Real-data smoke evidence

Both Bhubaneswar extracts used WGS84 bounds `[85.833, 20.289, 85.837, 20.293]` and a 150 m query from `20.291, 85.835`. The Delhi check used the same radius. A supported bearing on these footprint-only snapshots indicates that no indexed footprint intersected the sampled ray. All three profiles had null sky-view factors.

| Snapshot | Footprints in extract | Query candidates | Usable source heights | Floor counts | Supported rays |
| --- | ---: | ---: | ---: | ---: | ---: |
| Bhubaneswar, Overture `2026-12-16.0` | 205 | 98 | 0 | 0 | 10 / 72 |
| Bhubaneswar, OSM API 0.6 | 51 | 27 | 0 | 0 | 37 / 72 |
| Delhi, OSM API 0.6 | 141 | 26 | 0 | 23 | 20 / 72 |
| Delhi, Overture `2026-12-16.0` | 358 including 45 parts | 55 | 0 | 59 | 19 / 72 |

- Overture was retrieved at `2026-12-20T05:25:17.079868Z`. The downloaded GeoJSON SHA-256 was `5213fbdcff1b6ea9e791112a818390b22ca9203fc3bf658dcdf2bdb4ccffdec5`.
- OSM was retrieved at `2026-12-20T05:18:32.640839Z`, with the most recent included building edit at `2023-12-16T12:51:19Z`. The raw JSON SHA-256 was `18d0b67e2868b246ffa30797999aac14d578e7f30dc0b88b590e57e70c9fb94d`. [Bhubaneswar OSM map request](https://www.openstreetmap.org/api/0.6/map.json?bbox=85.833,20.289,85.837,20.293).
- Delhi OSM was retrieved at `2026-12-20T05:29:05.497842Z` using bounds `[77.2205, 28.6235, 77.2275, 28.6305]` and centre `28.627, 77.224`. The raw SHA-256 was `7bb0780c80f21a37663d1b61c20bd07aabff119ee4cebc0e5a80434db7bc8a73`. A smaller export was rejected because it omitted a member way from a building relation. [Delhi OSM map request](https://www.openstreetmap.org/api/0.6/map.json?bbox=77.2205,28.6235,77.2275,28.6305).
- Delhi's Overture export used the same bounds. Its 313 building outlines and 45 parts contained 59 floor counts and zero source heights. Within the Bhubaneswar bounds above, the same pinned parts layer returned zero records. Keep source files outside Git and preserve ODbL attribution and applicable redistribution terms with any packaged catalog. [Overture buildings source and licensing](https://docs.overturemaps.org/guides/buildings/).
- Overture includes some Google Open Buildings footprint attribution. Google's separate 2.5D Temporal product estimates height on an approximately 4 m effective grid. Its latest annual layer is 2023, and modelled roof positions can be shifted. Joining those raster values to footprints needs sampling, alignment and independent height checks. The smoke tests used no heights from that product. [Google Open Buildings 2.5D Temporal](https://sites.research.google/gr/open-buildings/temporal/).

To reproduce, download the bounded OSM map response above or export the pinned Overture `building` layer with `overturemaps download --release 2026-12-16.0 --bbox=85.833,20.289,85.837,20.293 -f geojson --type=building -o bbs.geojson`. Keep raw files outside Git. Set `PYTHONPATH=backend` from the repository root and run the following with the actual retrieval timestamp and a new catalog path.

```text
python scripts/smoke_autoshadow.py bbs.geojson catalog.json --source overture --version 2026-12-16.0 --source-date 2026-12-16T00:00:00Z --retrieved-at 2026-12-20T05:25:17.079868Z --bounds 85.833 20.289 85.837 20.293
python -m pytest -q backend/tests validation/tests
```

Deterministic fixtures verified positive and negative host cases, missing elevation, conflicting footprints, partial terrain, datum alignment and the change in sunlight and drying rank between two spots 10 m apart. Real-data acceptance for quantitative roof angles and radiation remains pending a source with usable heights, independently referenced bases and a surveyed spot.

## Local science rehearsal

Use the already staged terrain catalog and a local catalog produced by the smoke script. With `PYTHONPATH=backend`, run `python scripts/measure_science.py <building-catalog.json> .cache/dhoopdry-terrain --live-weather`. The optional flag fetches the current 24-hour weather forecast. For the Delhi part data, use `overturemaps download` with the pinned release, Delhi bounds above and `--type=building_part`, then pass the downloaded file to `smoke_autoshadow.py --parts`.

The December 20 run used local Windows Python 3.12 and the two verified Copernicus tiles. It used 900 m DSM rays at 30° spacing and the 150 m building grid above. The analysis compared 2 m and 12 m offsets above the sampled DSM surface as a controlled perturbation. These offsets describe model inputs for the reproducible rehearsal; the run did not survey actual balconies.

| Metric | Bhubaneswar | Delhi |
| --- | ---: | ---: |
| DSM elevation at extract centre, EGM2008 | 48.38 m | 214.34 m |
| DSM south obstruction at 2 m offset | −0.52° | 2.40° |
| Terrain bearings | 12 | 12 |
| Forecast hours with different hourly suitability, out of 24 | 11 | 10 |
| Building query median | 19.54 ms | 10.88 ms |
| Building horizon miss / median hit | 88.88 / 1.37 ms | 26.24 / 0.91 ms |
| DSM point-read median | 37.03 ms | 36.89 ms |
| DSM cold horizon / median hit | 1,542.71 / 0.11 ms | 1,048.45 / 0.34 ms |
| Open-Meteo fetch / local analysis median | 1,976.71 / 16.53 ms | 1,458.32 / 13.30 ms |

Both comparisons returned `no_clear_winner` under the existing 95% comparison rule. Timings are a local rehearsal, with five repetitions for each median and one cold or miss measurement. They do not characterize Lambda latency or verify predicted shade in the field.

The standard local Lambda image was 1,535,726,552 bytes with GDAL 3.12.2. The read-only emulator accepted the mounted Delhi catalog, returned 19 supported bearings out of 72, and hit the profile cache on repetition. The first health invocation including startup polling took 2.25 seconds. Docker reported 129.2 MiB of container memory after forecast refresh, live comparison and horizon tests under a 1 GiB limit. This is a point-in-time observation.
