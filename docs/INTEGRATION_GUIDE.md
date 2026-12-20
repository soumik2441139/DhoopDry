# Integration

Pull requests target `integration/dhoopdry`. Soumik resolves shared changes and tests the combined application. Promote an accepted integration commit to `main` by reviewed pull request. The team remote is [DhoopDry](https://github.com/soumik2441139/DhoopDry).

Run schema generation and compatibility checks for approved contract edits. The manual horizon and weather analysis endpoints work locally. See [backend integration](BACKEND_INTEGRATION.md) for storage references, queue opt-in and the location handoff.

The combined application runs on [public Amplify staging](https://staging.dqfbmvkz2zy41.amplifyapp.com). The staging build keeps the AWS API Gateway `/staging` prefix. The backend permits the exact Amplify origin. Run `node scripts/smoke_planner.mjs` with `SMOKE_WEB_URL`, `SMOKE_API_BASE` and `SMOKE_MAP=true` for the browser check. Both cities and profile ID reuse passed on the hosted application. Use the [deferred test list](PENDING_VALIDATION.md) for release acceptance.

## CORS diagnosis

Sagnik's PR #1 was merged through `913014f`. The browser client appends `/api/v1` to the configured base and keeps `/staging`. Keep the base as `https://1lvgpjwoe9.execute-api.ap-south-1.amazonaws.com/staging`. The hosted origin has no path or trailing slash in the allowlist.

API Gateway maps `ANY` on `/{proxy+}` to the Lambda. FastAPI's CORS middleware handles `OPTIONS` for app routes before endpoint execution. The live preflight returned 200 from the Amplify origin and advertised GET and POST plus `Content-Type`, `X-Request-ID`, `Prefer`, and `Idempotency-Key`. The same request from `http://127.0.0.1:5173` returned 400 with `Disallowed CORS origin` and no allow-origin header. Use a local backend for the loopback browser flow. For a different approved hosted frontend, put its exact HTTPS origin in `DHOOPDRY_ALLOWED_ORIGINS` at CDK synthesis. The stack rejects wildcard, path-bearing and HTTP values.

API Gateway responses generated before Lambda, such as throttles or requests using the wrong stage path, can arrive without FastAPI's CORS headers. Inspect browser network status and API Gateway logs when the application preflight passes but a request still appears blocked. [AWS proxy integration CORS](https://docs.aws.amazon.com/apigateway/latest/developerguide/how-to-cors.html#apigateway-using-cors-lambda-proxy)

The integration checks passed nine targeted Python tests, the 11-test local Playwright suite, client URL and response checks, and generated contract validation. The staging build retained the approved API base and excluded development fixtures even when the fixture flag was deliberately enabled. The artifact guard rejected a wrong stage path and an injected fixture chunk. The live AWS check in this pass was limited to preflight inspection.
