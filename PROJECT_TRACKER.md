# Project tracker

Statuses: Pending, In progress, Implemented, Tested, Blocked, Deployed. Evidence must support each status.

| Area | Task | Status | Evidence |
|---|---|---|---|
| Phase 0 | Repository, contract, scaffolds, branches | Tested | Contract v1.0.0 and five remote branches; baseline CI passed |
| Soumik | Weather, solar, manual horizon, comparative analysis, SkyScan | Tested | 18 backend and provider tests pass with the Phase 2 changes. Expanded validation is pending |
| Soumik | Persistent SkyScan, DynamoDB forecast cache and request limits | Tested | SQLite persistence, simulated DynamoDB operations and basic API limits pass locally |
| Soumik | Optional analysis jobs and forecast refresh | Implemented | Basic submission idempotency test passes. SQS, S3 and Scheduler cloud integration remains pending |
| Sagnik | Frontend application | Implemented | Remote `d722a78` planner and MapLibre build in a detached checkout. Combined browser acceptance is pending |
| Atanu | Geospatial providers | Pending | Interface only |
| Scientific validation | Empirical experiments | Pending | Paired fabric protocol prepared. No measured drying results |
| AWS infrastructure | Mumbai backend staging template | Tested | TypeScript check and CDK synth passed with default and optional paths |
| AWS infrastructure | Lambda image and local invocation | Tested | At 6d54ff2, Python 3.12 amd64 image built, GDAL 3.12.2 imported, and read-only Lambda emulator passed health, refresh, live weather, analysis, horizon and error checks. CI run 50528789951 passed four jobs |
| Integration | Backend, frontend and provider release | In progress | Phase 2 is on `soumik`. `integration/dhoopdry` remains at its previously tested backend baseline |
| Deployment | AWS backend staging | Deployed | Approved Mumbai stack `DhoopDryCore`, code `e5ab545`. HTTPS smoke passed live weather, cache reuse, SkyScan persistence, analysis and structured errors. ECR OS findings and cold starts require release review |
| Demo and submission | Demo assets | Pending | Not started |

December 20 checks are listed in [Pending validation](docs/PENDING_VALIDATION.md).

