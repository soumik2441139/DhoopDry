# Backend integration

Local URL: `http://localhost:8000`. Run `cd backend && python -m pip install -e ".[dev]" && uvicorn app.main:app --reload`. Health: `GET /health`. Readiness is 503 until a recent successful weather fetch. OpenAPI UI: `/docs`.

Copy `fixtures/analysis_request.json`'s `data` member as the POST body for `/api/v1/analyze`. The live endpoint fetches real Open-Meteo weather. `frontend` should set `VITE_BACKEND_URL=http://localhost:8000`. Current responses follow contract v1.0.0. A 200 result includes hourly exposure, weather provenance and unvalidated-model uncertainty. SkyScan POST produces an in-process profile ID; this storage is not durable across restarts or Lambda instances, so callers should include the returned horizon inline for now. Sagnik should handle 422, 429, 502, 503 and 504 structured errors.

Atanu can import `app.solar.engine.positions`, `app.horizon.engine.angle_at`, `app.horizon.engine.obstruction_angle`, and the frozen `app.geo.providers.interface.GeoProvider`. Run replay tests with `python -m pytest backend/tests validation/tests` from the repository root after `pip install -e 'backend[dev]'`. The engine has no geography provider wired yet; `/api/v1/horizon` accepts manual samples and returns a structured missing-geometry error for terrain-only requests.
