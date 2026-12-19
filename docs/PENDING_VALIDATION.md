# December 20 validation

| Feature | Required test | Expected behaviour | Status |
|---|---|---|---|
| SkyScan | Independent Lambda environments, expiry, invalid capability, concurrent access | Valid reference resolves across environments. Expired or incorrect references fail without revealing whether a profile exists | SQLite and simulated DynamoDB coverage run. Live AWS pending |
| DynamoDB and S3 | Concurrent writes, TTL boundaries, throttling, data retention and artifact retrieval | Fresh values survive competing writes. Stale entries fail freshness checks. Large job output resolves from private S3 | Local simulated cache checks run. AWS integration pending |
| SQS | Duplicate delivery, worker timeout, DLQ redrive, idempotency conflict, large output | One terminal result per job. Retries recover expired leases. Exhausted infrastructure retries enter DLQ | Full worker and AWS failure injection pending |
| Forecast refresh | Scheduler invoke, geographic scope, expiry and provider outage | Only the configured demo forecast refreshes. Retries are bounded | Template verification only |
| API security | Cross-origin errors, stream limits, request floods, malicious inputs, leakage and dependency scanning | Requests stay within budgets. Errors and logs omit sensitive input. Findings are triaged | Basic limits tested. Extended review pending |
| Scientific engine | Analytical solar reference, historical replay, shadow and diffuse sensitivity, missing forecast and deadline handling | Consistent units and explicit missing data. Compare reference scenarios and document differences | Existing invariant tests run. Expanded evaluation and empirical validation pending |
| Physical drying | Paired textile mass series and independent score comparison | Repeatable observations with reported measurement uncertainty | Protocol prepared. Measurements pending |
| Frontend and maps | Browser workflow with real analysis, SkyScan reuse, job polling, failure states, responsive views and map attribution. Measure initial load and first map open | User can finish the planner and inspect an explainable result. The map loads on demand | Sagnik `d722a78` production build passed. Vite warns about the lazy MapLibre chunk size. Combined browser acceptance is pending |
| Lambda and AWS release | Cold and warm latency, deployed smoke, load under throttling, rollback | Health, weather, analysis and storage work on the approved Mumbai stack | Local container checks only. Deployment approval and credentials pending |
| Final release | Integrated teammate changes, real geo coverage, release acceptance and demo verification | Approved release meets product and submission requirements | Pending |
