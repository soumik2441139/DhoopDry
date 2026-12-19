# DhoopDry API Contract v1.0.0

`contracts/v1/openapi.yaml` is the canonical source of truth (JSON syntax valid as YAML). `scripts/export_schemas.py` generates standalone JSON Schemas. `scripts/build_contract.py` is a Phase 0 bootstrap only. `openapi-typescript` generates `frontend/src/types/api.generated.ts`. Backend Pydantic request models are checked against required OpenAPI fields in tests; further model generation should replace these hand-maintained runtime models before the scientific endpoints ship.

Coordinates are WGS84; distances and heights metres; temperature °C; humidity 0–100%; wind m/s; pressure and VPD kPa; radiation W/m²; integrated energy Wh/m²; angles degrees; azimuth clockwise from true north. Timestamps include a timezone. Weather radiation's temporal basis is explicit (`instantaneous`, `preceding_hour_average`, or `unknown`). Missing observations use null and are never silently zero.

Ground elevation is terrain altitude above sea level. Surface elevation may include a built surface. Observer height and building height are above ground. Obstruction elevation is relative to the observer's horizontal plane. No calibrated probability or validated drying duration is claimed without validation evidence.

Success is 200; asynchronous acceptance is 202 with job ID and poll URL. Errors use `StructuredError`: 400/422 invalid input; 404 unknown job; 409 expired job; 429 rate limit; 502 missing upstream data/provider failure; 503 missing geometry/coverage/infrastructure; 504 timeout; 500 scientific failure. Implementations must not expose tracebacks or secrets. Synthetic fixture provenance is permitted only in development/test environments.

Breaking changes require Soumik's approval, version update, regenerated schemas/types/fixtures, integration docs, and passing contract tests. The first contract is frozen at 1.0.0 for parallel development.

