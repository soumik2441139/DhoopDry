# Dataset Provenance, Reliability, and Limitations

## 1. Dataset Inventory and Attribution

| Dataset | Role in DhoopDry | Spatial Resolution / Posting | Vertical Datum / CRS | License & Attribution |
|---|---|---|---|---|
| **Open-Meteo Forecast API** | Hourly temperature, RH, wind (10 m), precipitation, direct/diffuse/shortwave horizontal radiation | ~11–25 km (underlying NWP blend: ICON / GFS / ECMWF) | Surface / 2 m / 10 m | CC BY 4.0 (non-commercial) / Open-Meteo terms; attribution required |
| **Copernicus DEM GLO-30 Public** | Regional terrain & urban surface elevation (DSM) | 1 arcsecond (~30 m N-S; ~26–29 m E-W across India) | WGS84 (EPSG:4326), EGM2008 vertical datum | Copernicus WorldDEM-30 Licence (see `fixtures/COPERNICUS_NOTICE.txt`) |
| **Overture Maps / OpenStreetMap** | 2.5D building footprints & heights for AutoShadow | Vector footprints (sub-metre vertices) | WGS84 (EPSG:4326); local metric projection in AutoShadow | ODbL / CDLA-Permissive-2.0 per feature source |
| **Google Open Buildings 2.5D Temporal** | Candidate building height & footprint source (not yet wired into production catalog) | ~4 m rasterized height / vector footprints | WGS84 | CC BY 4.0 (Google Research) |

## 2. Reliability & Technical Limitations

### 2.1 Terrain Dataset (Copernicus GLO-30)
- **DSM vs Bare-Earth (DTM):** GLO-30 is a Digital Surface Model (2010–2015 TanDEM-X acquisition) that already includes rooftops and dense tree canopy. Adding a building's height-above-ground directly onto a GLO-30 cell double-counts the building. `TerrainService.horizon_for_observer` handles this by aligning absolute observer elevation (`EGM2008`) to the sampled DSM cell.
- **Rooftop vs Balcony Resolvability:** At ~30 m horizontal posting, GLO-30 **cannot resolve** individual balconies, courtyard walls (<15 m wide), overhangs, or narrow urban canyons. It resolves macro-terrain relief (e.g., Shimla ridges) and large building blocks.
- **Nearest-Cell Sampling:** `CopernicusProvider._read` uses `src.index(lon, lat)` (nearest pixel) rather than bilinear interpolation. On steep slopes (e.g., 26.6° Shimla-like relief), this introduces up to ±0.5 pixel (~15 m horizontal / ~7.5 m vertical) quantization error.
- **Latitude-Dependent Spacing:** 1 arcsecond E-W spacing shrinks as $\cos(\text{lat})$: ~29.2 m in Mumbai (19.1°N), ~27.1 m in Delhi (28.6°N), ~26.4 m in Shimla (31.1°N).
- **Omitted Physics:** Earth curvature ($d^2 / 2R_e$) and atmospheric refraction are omitted; negligible at 900 m (<0.1 m) and ~0.22° at the 50 km hard cap.

### 2.2 Building Footprints & Heights (AutoShadow)
- **Missing Building Heights in Indian Cities:** As documented in `PROJECT_TRACKER.md` and `AUTOSHADOW_BACKEND_HANDOFF.md`, the tested Overture extracts for Delhi and Bhubaneswar supplied footprints but **zero usable building heights**. Without heights, AutoShadow explicitly marks intersecting rays as unknown (`missing_building_height`) rather than guessing.
- **Solid-Prism Approximation:** AutoShadow models buildings as flat-topped extrusions; pitched roofs, balconies, overhangs, and trees are unmodeled.

### 2.3 Weather Forecasts (Open-Meteo)
- **Regional Scale:** ~11–25 km grid cells mean two nearby spots (rooftop vs shaded balcony) share identical temperature, RH, wind, and incoming horizontal radiation. Local wind sheltering (e.g., leeward courtyard) is not resolved by 10 m regional wind.

## 3. Feasible Improvements Within Hackathon Timeline
1. **SkyScan Manual Calibration (Already Implemented):** Use sparse SkyScan measurements for balconies where 30 m DSM and height-less building footprints cannot resolve local obstructions.
2. **Area-Weighted Sky View Factor:** Weight `sky_view_factor` by azimuthal sector width ($\Delta\phi_i / 360^\circ$) when manual/SkyScan samples are non-uniformly spaced.
3. **Paired Physical Experiment:** Execute the 2-hour paired swatch weigh-in (`validation/experiments/paired_drying_measurements.csv`) to provide real-world rank-order evidence before submission.
