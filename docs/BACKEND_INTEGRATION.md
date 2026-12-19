# Backend integration

Local URL: `http://localhost:8000`. Run `cd backend && python -m pip install -e ".[dev]" && uvicorn app.main:app --reload`. Health: `GET /health`. Readiness is 503 until a recent successful weather fetch. OpenAPI UI: `/docs`.

Copy `fixtures/analysis_request.json`'s `data` member as the POST body for `/api/v1/analyze`. Set `VITE_BACKEND_URL=http://localhost:8000` for local use. A 200 response includes hourly exposure, weather provenance and model uncertainty. SkyScan returns an opaque capability in `profile_id`. Pass the complete string as `spot.horizon_profile_id` and keep it out of logs. It expires after seven days. Inline profiles still work. The API accepts up to eight spots and a 64 KiB request body.

Synchronous analysis remains the default. On a queue-enabled stack a client can opt in using `Prefer: respond-async` and a fresh UUIDv4 `Idempotency-Key`. Repeat the key with the same body on retry. A 202 response supplies a `poll_url` and an opaque job ID. Poll until completion or failure within the one-hour retention period.

For the MapLibre handoff, use Mumbai `maps.geo.ap-south-1.api.aws` and `places.geo.ap-south-1.api.aws`. Define `VITE_AWS_LOCATION_REGION` and `VITE_AWS_LOCATION_API_KEY` only when wiring Sagnik's client. Provision a browser key restricted to the approved referrers and the required Maps and Places actions. Preserve attribution from the selected style and map data. The current frontend branch does not consume these variables. [AWS Location API keys and MapLibre](https://docs.aws.amazon.com/location/latest/developerguide/using-apikeys.html)

Atanu can import `app.solar.engine.positions`, `app.horizon.engine.angle_at`, `app.horizon.engine.obstruction_angle`, and the frozen `app.geo.providers.interface.GeoProvider`. Run replay tests with `python -m pytest backend/tests validation/tests` from the repository root after `pip install -e 'backend[dev]'`. The engine has no geography provider wired yet; `/api/v1/horizon` accepts manual samples and returns a structured missing-geometry error for terrain-only requests.
