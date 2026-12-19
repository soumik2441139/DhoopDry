# Frontend handoff · Sagnik → Soumik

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
| VITE_BACKEND_URL | API origin, default http://localhost:8000. The client appends /api/v1. |
| VITE_DEV_FIXTURE_MODE | Set to true only for a labelled fixed example. Defaults off. Production excludes fixture imports. |
| VITE_MAP_STYLE_URL | Complete MapLibre style URL supplied by the team, including the desired basemap layers and attribution. Required for production mapping. |
| VITE_AMAZON_LOCATION_API_KEY | Optional browser map key restricted to approved origins and map read operations. Only appended to HTTPS maps.geo.REGION.amazonaws.com requests. Never supply IAM secrets. |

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
