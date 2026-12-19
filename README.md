# DhoopDry

Lazy Learners' AWS Winter Hacks 2026 project. Phase 0 establishes the shared API contract and runnable scaffolds. Scientific analysis is not implemented yet.

## Setup

Backend: `cd backend && python -m pip install -e ".[dev]" && uvicorn app.main:app --reload`. Documentation: http://localhost:8000/docs. Liveness: `/health`; readiness stays 503 until required providers exist.

Frontend: `cd frontend && npm ci && npm run dev`. Copy `.env.example` to a local `.env` and configure `VITE_BACKEND_URL` as needed.

Contract: `python scripts/export_schemas.py`; then `cd frontend && npm run contract:generate`. Public scientific endpoints currently return structured unavailable responses.

