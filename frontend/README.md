# Frontend development

Run npm ci and npm run dev from frontend. In frontend/.env.local set
VITE_BACKEND_URL=http://localhost:8000 for the local API.
For a fixed example only, set VITE_DEV_FIXTURE_MODE=true and restart Vite.
This overrides analyze inputs with the shared rooftop example during development.
Production builds always call the API. Errors never trigger a fixture fallback.

Branch on reply.status before reading reply.data. HTTP 202 carries a job ID
and polling URL. HTTP 200 carries an analysis. Run npm run typecheck,
npm run build and npm run contract:check before opening an integration PR.
Run node tests/client.mjs to check response handling and fixture isolation.
