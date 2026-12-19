# Integration

Pull requests target `integration/dhoopdry`. Soumik resolves shared changes and tests the combined application. Promote an accepted integration commit to `main` by reviewed pull request. The team remote is [DhoopDry](https://github.com/soumik2441139/DhoopDry).

Run schema generation and compatibility checks for approved contract edits. The manual horizon and weather analysis endpoints work locally. See [backend integration](BACKEND_INTEGRATION.md) for storage references, queue opt-in and the location handoff.

The combined application runs on [public Amplify staging](https://staging.dqfbmvkz2zy41.amplifyapp.com). The staging build keeps the AWS API Gateway `/staging` prefix. The backend permits the exact Amplify origin. Run `node scripts/smoke_planner.mjs` with `SMOKE_WEB_URL`, `SMOKE_API_BASE` and `SMOKE_MAP=true` for the browser check. Both cities and profile ID reuse passed on the hosted application. Use the [deferred test list](PENDING_VALIDATION.md) for release acceptance.
