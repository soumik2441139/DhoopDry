# DhoopDry

Lazy Learners' AWS Winter Hacks 2026 project. The `soumik` branch contains a real-weather scientific backend and a synthesized AWS CDK core stack. The frontend result flow and geospatial providers remain separate team work. The drying-opportunity score is an unvalidated relative index, not a drying-time prediction.

## Setup

Backend: `cd backend && python -m pip install -e ".[dev]" && uvicorn app.main:app --reload`. Documentation: http://localhost:8000/docs. Liveness: `/health`; readiness stays 503 until a recent successful weather request.

Frontend: `cd frontend && npm ci && npm run dev`. Copy `.env.example` to a local `.env` and configure `VITE_BACKEND_URL` as needed.

Contract: `python scripts/export_schemas.py`; then `cd frontend && npm run contract:generate`. See [architecture](docs/ARCHITECTURE.md), [scientific model](docs/SCIENTIFIC_MODEL.md) and [backend integration](docs/BACKEND_INTEGRATION.md).

