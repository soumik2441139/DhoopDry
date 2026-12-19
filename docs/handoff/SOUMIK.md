# Soumik handoff

Branch: `soumik`. Own backend API, schemas, weather, solar, horizon, drying, cache, workers, core, infrastructure, contracts and CI. Shared interfaces are OpenAPI v1.0.0 and `GeoProvider`. Set up with `git clone <REPOSITORY_URL> && cd DhoopDry && git switch soumik` once a remote exists. Run backend install and `python -m pytest backend/tests`; regenerate contracts with `python scripts/export_schemas.py`. Deliver real scientific endpoints, provider integration and AWS CDK. Test error paths, readiness and contract compatibility. Merge via `integration/dhoopdry`. Current scientific endpoints are unavailable; validation evidence is empty.

