# Frontend handoff · Sagnik → Soumik

## Stitch mobile release candidate

The [Stitch matrix](STITCH_IMPLEMENTATION_MATRIX.md) maps all 15 references to the React implementation and screenshots. `MobileShell.tsx` owns the header, explicit theme control and hash navigation. The planner keeps location, spot settings, valid shade evidence and saved SkyScan measurements in session state. Results retain their selected spot and hour across navigation until an input changes. The keyboard skip link focuses the current page without switching screens. MapLibre and the camera tools still load on demand.

Review [test coverage](TEST_REPORT.md), [performance](PERFORMANCE_REPORT.md), [physical device status](PHYSICAL_DEVICE_TEST_REPORT.md) and [backend dependencies](BACKEND_DEPENDENCIES.md). The existing `build:staging` command and Amplify configuration apply. The frontend expects the existing comparison and horizon evidence routes; the fallback remains usable before an AutoShadow catalog is configured.

## Per-spot shade evidence and SkyScan review

- `src/main.tsx` sends the selected WGS84 pin and clothesline height above local ground to `POST /api/v1/horizon/evidence`. The request uses the documented 150 m radius and 5° bearings. It includes raw bearings from a compatible sparse SkyScan profile. Legacy interpolated SkyScan profiles remain usable by themselves. Changing a pin, height or SkyScan profile clears that spot's automatic evidence. Requests tied to an older configuration are aborted.
- `src/Geometry.tsx` presents the diagnostic grid, source, missing inputs, height evidence and reported uncertainty. Supported negatives and zeroes remain numeric. Unknown bearings stay unknown. `src/Map.tsx` shows directional guides when the corresponding spot is selected in the pin picker. Their fixed screen-map scale represents bearing only. The actual profile is submitted intact to `/compare` when it has supported samples. Requests without usable geometry retain the manual or weather-only path.
- `src/Results.tsx` matches hourly backend values by timestamp. The forecast exposes visibility and received direct and diffuse radiation separately from the best-window suitability. The solar-position timestamp refers to the engine's evaluation instant. The response does not expose the corresponding azimuth or elevation.
- `src/Scan.tsx` uses the rear camera during an explicitly started preview. In upright portrait it projects the negative device z axis using the browser's Z-X-Y angles. It needs absolute heading or the browser compass estimate, two recent readings within 8° bearing and 5° elevation, and a user check against true north. The 1.5 s freshness limit and angle thresholds are UI heuristics. Landscape, unavailable sensors and held-flat devices fall back to manual input. Clear prompts before discarding directions, and one undo restores samples with their original sensor provenance. Frames remain local. Closing or hiding the view releases its camera and invalidates late permission responses.
- Spot height uses above-ground metres, never a guessed conversion from floor number or DSM surface. The optional rain shelter setting uses the backend's existing rain adjustment. The user can measure the shelter's shade through SkyScan.

### Backend and device dependencies

| Feature | Needed evidence or contract | Current behavior |
| --- | --- | --- |
| Solar trajectory | Per-spot backend azimuth and elevation with forecast and solar-position timestamps | Hourly sunlight status, radiation and horizon angle; trajectory marked unavailable |
| Building map and 2.5D | Bounded WGS84 Polygon and MultiPolygon features, identities, host relationships, height and base datum, height classification and attribution | Directional guides derived from `/horizon/evidence` |
| Balcony facing and floor conversion | Backend interpretation of facing, and a documented floor-height model and vertical reference | Confirmed map pin, editable above-ground height, manual skyline and rain shelter |
| Real AutoShadow | Approved building catalog with usable heights and consistent observer/base elevations | December 20 public staging returned `missing_geometry` for Delhi and Bhubaneswar. Choose SkyScan or weather-only comparison. |
| Calibrated AR | Physical Android and iPhone validation, compass quality, true-north reference and camera calibration | Approximate upright portrait suggestion and manual entry |

The [backend handoff](../docs/handoff/AUTOSHADOW_BACKEND_HANDOFF.md) records a Bhubaneswar bounded Overture sample with 205 footprints and zero usable source heights, plus bounded OpenStreetMap extracts with the same limitation. Overture's optional height and building-part fields and OSM tags can support an approved catalog when populated. Google Open Buildings 2.5D Temporal provides annual 2016–2023 modeled presence and height rasters over South Asia at 4 m effective resolution under CC BY 4.0 or ODbL. A repeatable neighborhood evaluation would need coverage checks, footprint alignment and independent height comparisons. [Overture buildings](https://docs.overturemaps.org/guides/buildings/) · [OSM height tag](https://wiki.openstreetmap.org/wiki/Height) · [Google Open Buildings Temporal](https://sites.research.google/gr/open-buildings/temporal/)

Review the sagnik branch against integration/dhoopdry. Changes are confined to frontend/. Keep the frozen OpenAPI 1.0.0 contract. The backend on main or sagnik alone is a Phase 0 stub.

## Run locally

Use Node 22 and run these commands in frontend/.

```sh
npm ci
npm run dev
```

Run the integration backend separately on port 8000 with its Python dependencies installed. From that checkout's backend directory use `python -m uvicorn app.main:app`. Open http://localhost:5173. The integration API permits localhost and 127.0.0.1 on that port. Production needs HTTPS and a corresponding API CORS allowlist.

For Vite, configure frontend/.env.local and restart or rebuild. All VITE_ values are visible to browsers.

| Variable | Purpose |
|---|---|
| VITE_BACKEND_URL | Required HTTPS API address in production. Supply the Gateway origin with its stage path if applicable. A trailing /api/v1 is accepted. Local development defaults to http://localhost:8000. |
| VITE_DEV_FIXTURE_MODE | Set to true only for a labelled fixed example. Defaults off. Production excludes fixture imports. |
| VITE_MAP_STYLE_URL | Complete MapLibre style URL supplied by the team, including the desired basemap layers and attribution. Required for production mapping. |
| VITE_AMAZON_LOCATION_API_KEY | Optional browser map key restricted to approved origins and map read operations. Only appended to HTTPS Maps hosts under amazonaws.com or api.aws. Never supply IAM secrets. |

Opening the map fetches the viewed area from the map provider. Development without a style uses attributed OpenStreetMap raster tiles for small interactive tests only. Follow the [tile policy](https://operations.osmfoundation.org/policies/tiles/). No bulk downloads, prefetch or offline packs. Without a style in production or WebGL support, use the location inputs. Overlapping pins share a location until individually placed. Basemap features are context only.

## Integration checks

- POST /api/v1/analyze sends 24 hours, editable observer heights in metres and selected spot positions. Initial city and heights are editable examples. Weather is regional. Results use device-local time with zone labels. Null observations remain unavailable.
- A 202 response triggers bounded GET polling at /api/v1/jobs/{job_id}. GETs retry once for network and selected server failures. POSTs require manual retry. Input changes discard pending results.
- POST /api/v1/skyscan/profile accepts three or more unique bearings and uncertainty. Reuse the returned inline horizon for that spot. Changing the location or height invalidates calibration. Preview and approximate compass readings are optional. Confirm angles manually. Images remain local.
- GET /api/v1/validation/summary supplies validation evidence. Empty evidence is displayed explicitly. Check Method & evidence after analysis for source and model details.
- Contract request for Soumik on PR #1 covers solar elevation, hourly opportunity and georeferenced shadow or footprint data. v1 returns hourly exposure and per-spot relative scores only. Avoid inferring calibrated completion times or measured shadows.

## Verify

```sh
npm run typecheck
npm run lint
npm run contract:check
node tests/client.mjs
npm run build
npx playwright install chromium
npm test
```

Playwright starts a temporary Vite server. Default tests intercept API responses with shared development fixtures. For the optional real forecast test, set LIVE_API to the Python executable with the integration backend installed (for example, python in an activated environment). Keep ports 5173 and 8000 free. The test starts Uvicorn and requests a Bhubaneswar city-centre forecast from Open-Meteo through the backend. Set SCREEN_DIR to an existing directory for optional screenshots.

Before release, verify the configured AWS map, production CORS, camera and compass on hardware, and deployment separately. The MapLibre chunk is loaded only on demand.

## Verification record

Chromium passed 11 isolated tests and one live test using LIVE_CITY=Delhi against integration commit 2d6d254. The default Bhubaneswar run exposed a provider wind direction of 360° rejected by WeatherHour. Reported on PR #1. Recheck the default city after the provider fix. The map test checks canvas or fallback with tile traffic blocked. Physical sensors and AWS map credentials remain unverified.

## Amplify Hosting

Choose the integration revision containing the frontend. Set the monorepo app root to `frontend` and use Node.js 22. From that directory, install with `npm ci` and build with `npm run build`. Publish `dist` with the pattern `**/*`. Preserve repository-level access during the build because generated types and development fixtures come from the monorepo. Set VITE_BACKEND_URL in the Amplify build environment and rebuild after changes. Configure the optional map settings above. For SPA deep links, rewrite extensionless application paths to /index.html with status 200 and serve asset paths directly.

Soumik should allow the exact Amplify HTTPS origin in API Gateway CORS for GET, POST, OPTIONS and Content-Type. On the hosted origin, check the preflight, both city forecasts, spot comparisons, manual horizon submission, provider errors and map attribution. On a physical phone, deny camera permission, correct a manual sample, then grant permission and confirm the preview stops when closed. Asynchronous SkyScan needs a profile-shaped job result in the public contract before the browser can apply a queued calibration.
Local staging-candidate verification against cf146dd passed for real Delhi and Bhubaneswar forecasts, including the corrected north wind bearing. Six targeted Chromium checks passed for Bhubaneswar, queued results, mobile comparison, manual SkyScan and the two failure cases. The additional Delhi live check passed. A four-bearing calibration returned HTTP 200 with 72 normalized samples. TypeScript, lint, client configuration checks and Vite production build passed. Repeat these checks on AWS once the URL and map settings are available.

## Phase 3 staging demo

Use Node 22 and run npm ci, then npm run build:staging from frontend. Vite loads the public API Gateway origin from .env.staging and compiles the production client. Provide VITE_MAP_STYLE_URL and an origin- and action-restricted VITE_AMAZON_LOCATION_API_KEY in the approved build environment when available. For the approved Amplify manual upload, archive the contents of dist at the archive root. Use HTTPS, the SPA rewrite above and the exact hosted origin in the API CORS allowlist. See [the demo flow](DEMO_FLOW.md) for recording steps.

Direct AWS checks using the frontend API client returned two comparisons and 24 forecast hours each for Delhi and Bhubaneswar. Staging normalized four manually configured directions into 72 samples, and the Bhubaneswar request included that balcony horizon. Local Chromium checks passed for queued analysis, cancellation after changing cities, manual angle correction, camera denial, unavailable compass, mobile layout and a real local-backend Delhi forecast. The first forecast now shows an additional loading message after eight seconds. Individual client requests time out after 40 seconds. Retrying analysis requires user action.

## Hosted verification

On the [Amplify staging planner](https://staging.dqfbmvkz2zy41.amplifyapp.com), Chromium completed Delhi and Bhubaneswar analyses at 360 × 800 with real weather, HTTP 200 and no horizontal overflow. Cross-origin calls to the Mumbai staging API succeeded. Bhubaneswar manual calibration returned HTTP 200 and the saved profile identifier worked in a second analysis. At desktop width, correcting an elevation from 11° to 13° updated the saved sample. The desktop map accepted zoom, pan and a balcony pin, rendered two markers and displayed AWS and HERE attribution. A successful Amazon Location tile request was also observed in portrait.

The release notes associate Amplify job 2 with integration revision 253a755. These checks exercised the public URL directly. Physical camera and compass behavior still require a handset. Soumik owns deployment and key restriction verification. For reproduction, see scripts/smoke_planner.mjs on the integration branch.
