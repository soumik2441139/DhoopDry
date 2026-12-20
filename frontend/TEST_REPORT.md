# Frontend verification

## Stitch candidate

The redesign is based on integration `430b97786aa1673e9754ec039f1b5aad1ee37823`. The suite retains the 23 behavioral cases below and adds navigation, browser back, preserved forecast hour, keyboard skip navigation, theme toggle, map, processing status and sparse saved-horizon correction coverage. The planner layout is exercised at 320, 360, 375, 390, 414, 430, 768, 1024, 1280, 1440 and 1920 px. Synthetic camera events and fixtures remain separate from live forecasts.

On Windows with Node 22.18.0 and Chromium 161.0.8219.4, `npm run typecheck`, `npm run lint`, `npm run build`, `npm run build:staging` and `npm run contract:check` passed. The final `npm test -- --reporter=line` run passed 25 of 25 tests in 18.6 s. MapLibre still triggers Vite's chunk-size warning and remains deferred until the map opens. The final build and browser runs used the unchanged lockfile.

The locally served production candidate used actual staging forecast responses through a test-harness bridge. Delhi at 390 px and Bhubaneswar at 1440 px each returned HTTP 200 and 24 records per spot, with `no_clear_winner`. Both horizon checks returned HTTP 503 `missing_geometry`, showed the fallback, and allowed the comparison to continue. The selected-hour score was visible and neither viewport overflowed horizontally. The redesigned candidate was served locally for these checks.

A separate clean `npm ci --offline` from the unchanged lockfile installed 205 packages. A 72-second recorded Chromium walkthrough submitted four example skyline angles to the existing SkyScan endpoint in local SQLite mode. The candidate sent the returned profile to the live comparison API and got HTTP 200 with 24 hourly records per spot. The recording labels the angles as examples.

Base revision `3c92605d39a94583b0360814bd832df05fe1d78b` on `integration/dhoopdry`. The frontend changes use the existing OpenAPI v1.0.0 request and response types.

## Reproduce

From `frontend/` with Node 22 and Chromium installed by Playwright:

```sh
npm ci
npx playwright install chromium
npm run typecheck
npm run lint
npm run build
npm run build:staging
npm run contract:check
npm test -- --reporter=line
```

Set `PLAYWRIGHT_FRONTEND_PORT` if port 5173 is occupied. Set `SCREEN_DIR` to capture a desktop planner, a 360 px planner, and a results screenshot backed by a synthetic geometry fixture. The normal frontend test suite routes API responses in Chromium. The optional Python `LIVE_API` browser journey uses a separate backend and is not part of that suite.

## Evidence

- Playwright passed 23 of 23 Chromium tests in 20.1 s. Earlier runs exposed reload-related browser test failures. The test server now runs with hot reload disabled, and the camera simulation sends continuing synthetic events before capture.
- Windows, Node 22.18.0 and headless Chromium 161.0.8219.4. Responsive layout was checked at 320, 360, 390, 430, 768, 1024 and 1440 px. Camera tests inject browser sensor events; physical Android, physical iPhone, Firefox and WebKit are outstanding.
- TypeScript, ESLint, both builds and TypeScript contract regeneration passed. A text check found neither the development fixture banner nor the comparison fixture marker in the final production JavaScript. Vite still reports its existing MapLibre chunk warning and ignored package-level `use client` directives from Lucide.
- AutoShadow tests cover per-spot request coordinates and height, partial bearing data, a missing catalog, retry, height invalidation and late responses. SkyScan tests cover permission failure, explicit sensor review, correction, deletion, undo, clear and manual fallback. Existing results tests cover ties, rain, deadlines and keeping the best-window score independent of the forecast hour.
- Public Amplify returned HTTPS 200. The AWS staging API returned health `live`. `POST /compare` returned 200 with 24 backend hourly records per spot in Delhi and Bhubaneswar, with `no_clear_winner` and `weather_only` for both pairs. `POST /horizon/evidence` returned 503 `missing_geometry` in both cities because the building catalog is unconfigured. The public weather-only path is live. The new UI was verified locally, and the partial-geometry browser test uses synthetic data.

## Bundle size

Vite production build output, minified kB followed by gzip kB. Map and SkyScan load on demand. These are asset sizes from the build, separate from measured network or page timings.

| Asset | Base revision | Candidate |
| --- | ---: | ---: |
| Initial JavaScript | 257.32 / 82.54 | 256.12 / 82.00 |
| Initial CSS | 20.40 / 8.28 | 20.65 / 8.37 |
| Deferred MapLibre JS | 1,059.78 / 286.57 | 1,061.13 / 287.08 |
| Deferred SkyScan JS | Included in initial JS | 10.50 / 3.97 |

Page-load timing, LCP, CLS, real network performance and camera orientation accuracy still require measured runs. The [frontend handoff](FRONTEND_HANDOFF.md) records the additional contract and data dependencies.
