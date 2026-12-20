# DhoopDry Independent Scientific & Geospatial Validation Report

**Author:** Atanu Das (Geospatial Data & Scientific Validation Engineer)  
**Baseline Commit:** `3c92605d39a94583b0360814bd832df05fe1d78b` (`origin/integration/dhoopdry`)  
**Model Version:** `opportunity-heuristic-2` (`validation_status="unvalidated"`, `drying_time_status="unavailable"`)

---

## 1. Executive Summary for Hackathon Judges

DhoopDry's scientific engine and geospatial pipeline were independently audited against reference astronomical equations, an independent `rasterio`/`pyproj` geodesic ray-caster, physical monotonicity invariants, and a 5-city live Open-Meteo benchmark (Bhubaneswar, Kolkata, Delhi, Shimla, Mumbai).

- **All 24 validation tests pass** (6 existing provider/contract tests + 12 independent geospatial tests + 6 scientific drying-engine regression tests).
- **Score saturation fixed & verified:** The previous bug where every best spot scored `1.00` is resolved via the fixed half-score reference (`X / (X + 4.0)`). Live winter scores ranged from `0.3730` (Delhi shaded balcony) to `0.7679` (Mumbai open rooftop).
- **Hyperlocal differentiation demonstrated on real winter weather:** Using identical live 24-hour Open-Meteo forecasts (Dec 20–21, 2026), an 8.4 m southern obstruction at 10 m distance produced **clear rooftop wins** in Kolkata (`0.5714` vs `0.5284`), Delhi (`0.4912` vs `0.3730`, **shifting the optimal 3-hour window by +1 hour**), and Shimla (`0.6771` vs `0.5299`), while lower-latitude Bhubaneswar and Mumbai showed smaller differences (`0.0067` and `0.0066`) because higher noon sun clears the obstruction.
- **Honest uncertainty & limitations:** Missing geometry explicitly reports `solar_visibility="visibility_unknown"` and `open_sky_fallback=True` without fabricating confidence. Physical textile-drying calibration remains **PENDING** (`validation/experiments/paired_drying_measurements.csv`).

---

## 2. Priority 1 — Geospatial Accuracy Validation

Verified in [`validation/tests/test_geospatial_independent.py`](tests/test_geospatial_independent.py) against an independent reference ray-caster:

| Check | Scope & Method | Result |
|---|---|---|
| **5-City Geodesic & Ridge Agreement** | Bhubaneswar, Kolkata, Delhi, Shimla, Mumbai synthetic 1-arcsec GeoTIFFs vs independent `GEOD.fwd` + `rasterio` ray-caster | **PASSED** (`abs tol <= 1e-9°` across all 12 bearings) |
| **Latitude-Dependent E-W Spacing** | `GEOD.inv` 1-arcsec E-W vs N-S spacing across all 5 cities | **PASSED** (matches $\cos(\text{lat})$ within 1%, 26.4–29.2 m) |
| **Multi-Tile Seam Crossing** | 2×2 touching tile grid with observer 1.5 pixels from corner | **PASSED** (exact match to independent multi-tile reader) |
| **Raster Orientation & CRS** | North-first/west-first `raster_window`; rejects EPSG:3857 and south-up transforms | **PASSED** |
| **Nearest-Pixel Quantization** | 26.6° synthetic slope (Shimla-like) sampled at 15 m | **OBSERVED** (>5 m quantization difference vs continuous slope; expected for nearest-cell `src.index`) |
| **Datum Alignment & Cache Isolation** | `TerrainService.horizon_for_observer` in `EGM2008`; rejects datum mismatch & observer below DSM; isolates cache keys | **PASSED** |
| **Azimuth Convention Consistency** | `pvlib` solar azimuth vs `CopernicusProvider` & `horizon/engine.py` (0=N, 90=E, 180=S, 270=W) | **PASSED** |
| **Sky View Factor (SVF)** | Uniform ring matches $\cos^2(h)$ exactly; non-uniform cluster documents unweighted-mean limitation | **PASSED** |

---

## 3. Priority 2 — Scientific Drying-Engine Validation

Verified in [`validation/tests/test_drying_engine_validation.py`](tests/test_drying_engine_validation.py) and `backend/tests/test_science.py`:

- **Astronomical Reference:** `app.solar.engine.positions` matches independent Spencer/Duffie-Beckman solar elevation equations within `< 1.0°` at Delhi winter and summer solstices.
- **FAO-56 VPD:** `vpd_kpa(T, RH)` matches `0.6108 * exp(17.27*T/(T+237.3)) * (1 - RH/100)` to `1e-12` relative tolerance.
- **Physical Monotonicity:** Higher RH strictly reduces score; higher temperature (VPD) and wind (up to 10 m/s cap) strictly increase score; precipitation probability and accumulation penalize exposed spots down to `0.0` at 100% rain probability.
- **Shade & Diffuse Radiation:** Obstructions zero out `received_direct_wm2` when `solar_elevation <= horizon_elevation` while preserving `diffuse_radiation_wm2 * sky_view_factor > 0`.
- **No Score Saturation:** Single-spot and multi-spot scores are identical and strictly `< 1.00`.
- **Missing Geometry Honesty:** `horizon_profile=None` sets `geometry_evidence="weather_only"`, `shade_unknown=True`, `solar_visibility="visibility_unknown"`, and `open_sky_fallback=True`.

---

## 4. Priority 3 — Comparative Benchmark (Live Open-Meteo 24h)

Executed via [`validation/benchmarks/run_comparative_benchmark.py`](benchmarks/run_comparative_benchmark.py) on **2026-12-20** using live Open-Meteo 24h forecasts. Note: Tier C terrain and Tier D building (8.4 m @ 10 m, 135°–225°) use deterministic synthetic geometry so all 5 cities are compared on a controlled baseline.

### Rooftop (Tier B) vs Obstructed Balcony (Tier D)

| City | Rooftop Score | Balcony Score | Delta | Comparison Status | Winner |
|---|---:|---:|---:|---|---|
| **Bhubaneswar** (20.30°N) | 0.6534 | 0.6467 | 0.0067 | `no_clear_winner` | `None` |
| **Mumbai** (19.08°N) | 0.7679 | 0.7613 | 0.0066 | `no_clear_winner` | `None` |
| **Kolkata** (22.57°N) | 0.5714 | 0.5284 | 0.0431 | `clear_winner` | `rooftop` |
| **Delhi** (28.61°N) | 0.4912 | 0.3730 | 0.1182 | `clear_winner` | `rooftop` |
| **Shimla** (31.10°N) | 0.6771 | 0.5299 | 0.1472 | `clear_winner` | `rooftop` |

Full 20-row tier breakdown (received Wh/m², shadow hours, optimal windows, latency `3.20–6.34 ms`) is stored in [`validation/benchmarks/benchmark_results.csv`](benchmarks/benchmark_results.csv) and [`validation/benchmarks/benchmark_results.json`](benchmarks/benchmark_results.json).

---

## 5. Discovered Limitations & Defects

1. **Unweighted `sky_view_factor` for non-uniform manual samples** (`backend/app/horizon/engine.py:65-69`, Severity: Low): When manual/SkyScan samples are unevenly spaced, `sum(cos²(h)) / len(samples)` over-weights clustered bearings. *Proposed fix:* Azimuthal-arc weighting (with Soumik's coordination).
2. **Nearest-pixel DEM sampling** (`backend/app/geo/providers/copernicus.py:91-96`, Severity: Low): Documented behavior; introduces quantization on steep relief.
3. **Missing building heights in real Indian Overture extracts** (Severity: Medium): Confirmed in `PROJECT_TRACKER.md`; SkyScan manual calibration is essential for balcony-level accuracy.
4. **Local Windows sandbox test hang on `TestClient` / `httpx` async** (Severity: Environment): `backend/tests/test_api.py` and `test_weather.py::test_provider_failure` stalled under `starlette 1.11.2` + `anyio 4.4.0` + `httpx 0.27.0` in the local Windows sandbox; core scientific and geospatial `pytest` suites ran cleanly without `TestClient`.

---

## 6. Validated vs Unverified Assumptions

- **Validated:** Solar position geometry, FAO-56 VPD math, directional horizon interpolation, multi-tile raster reads, datum alignment, fixed-scale score bounds & monotonicity, missing-geometry flagging.
- **Unverified / Pending:** Real-world textile moisture-loss calibration (`validation/experiments/paired_drying_measurements.csv` is pending); real-site surveyed skyline vs SkyScan field accuracy.
