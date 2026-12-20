# DhoopDry scientific validation plan

The current model estimates sunlight and drying suitability. Analytical fixtures check implementation invariants. Field observations are needed to assess agreement with real skylines, sun visibility and textile drying.

## Sites and independent inputs

Choose a rooftop and a nearby obstructed balcony sharing regional weather. Add a second balcony at a different facade and an open comparison site near meaningful terrain relief. Record the clothesline location, horizontal position error, observer height above ground, facade direction, and a sketch of any recess or overhang. Record UTC timestamps and any local time zone separately. For an absolute elevation, record the vertical datum, reference source and uncertainty for observer and building bases. Record roof height independently of the DSM where possible.

Capture true-north skyline bearings with a calibrated instrument and repeat them with a phone SkyScan. Keep raw measurements, gaps, uncertainty estimates and the calibration method. Keep a second operator's trace independent until both traces are recorded. A camera view helps identify a skyline feature. It supplies no automatic distance or roof-height measurement in this implementation.

Observe direct sunlight from the same fixed position using a sharp shadow cast by a small vertical object. Record obscured observations due to cloud separately from geometric shade. Sample repeatedly near predicted transition times. Preserve missing observations and variable cloud periods. Report comparisons on identical time points and log exclusions before calculating metrics.

## Comparison matrix

| Comparison | Metric | Evidence to retain |
| --- | --- | --- |
| Surveyed skyline, raw SkyScan and automatic horizon | Angular MAE, signed error and 90th-percentile absolute error on common measured bearings | Original traces, instrument resolution, azimuth alignment, unknown sectors, footprint and height revisions |
| Direct visibility at rooftop, both balconies and terrain site | Counts of visible, obstructed, unknown and cloud-obscured observations. Agreement and balanced accuracy on observed visible and obstructed cases | Time-stamped independent observations, modeled midpoint, regional weather run and exclusions |
| Height and direction sensitivity | Change each surveyed building height and phone bearing or elevation by its stated measurement uncertainty. Record rays and windows that change | Exact input perturbations, source, horizon, received radiation and resulting rank. These are deterministic sensitivity runs |
| Historical replay | Supported forecast hours, window start and end stability and rank agreement across successive issue times | Forecast issue times with valid times, identical geometry revision, fixed deadline and source availability |
| Runtime and cache | Cold and warm latency distributions with workload size, hit ratio, errors and process or container memory | Runtime version, actual hardware, step, radius, candidate and vertex counts, catalog digest and deployment state |

Publish coverage alongside every agreement statistic. Separate observed measurement error, model error and data unavailability. Repeat across dates and sun angles before proposing accuracy claims. Preserve ties in the analysis and report when first place changes under plausible input perturbations.

## Paired drying experiment

Use the [paired fabric drying protocol](PHYSICAL_EXPERIMENT_PROTOCOL.md). Pair identical pieces of fabric with comparable starting moisture, randomized placement and repeated weigh-ins. Document cloth composition, starting and dry mass, local exposure, wind, weather, time, and balance resolution. Compare measured mass loss and rank with the suitability index separately for each trial. Keep the physical endpoint independent of the model score. Calibrated drying duration requires a later study.

## Independent review

When an independent reviewer is available, provide the raw observations and model inputs, documented exclusions, source snapshots or stable references, GPS uncertainty and code revision. Re-run the DSM seam and nodata checks and both real building smoke extracts before comparing against the withheld observations. Preserve the immutable results and observed limitations. No field measurements are included in the current implementation evidence.
