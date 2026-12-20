# Project tracker

Statuses: Pending, In progress, Implemented, Tested, Blocked, Deployed. Evidence must support each status.

| Area | Task | Status | Evidence |
|---|---|---|---|
| Phase 0 | Repository, contract, scaffolds, branches | Tested | Contract v1.0.0 and five remote branches; baseline CI passed |
| Soumik | Weather, solar, manual horizon, comparative analysis, SkyScan | Tested | 18 backend and provider tests pass with the Phase 2 changes. Expanded validation is pending |
| Soumik | P0 fixed scale drying score | Deployed | `dfa8de2` corrects request-relative saturation. Targeted Python checks and live Delhi, Bhubaneswar, Maps and SkyScan checks passed |
| Soumik | Persistent SkyScan, DynamoDB forecast cache and request limits | Tested | SQLite persistence, simulated DynamoDB operations and basic API limits pass locally |
| Soumik | Optional analysis jobs and forecast refresh | Implemented | Basic submission idempotency test passes. SQS, S3 and Scheduler cloud integration remains pending |
| Sagnik | Frontend application | Deployed | PR #1 commits integrated through `913014f`. Amplify staging hosts the combined app with Amazon Location maps |
| Sagnik / Atanu | Geospatial provider and validation | Tested locally | PR #2 code and tests integrated with original history. Independent validation by Atanu remains pending |
| Soumik | Terrain endpoint and packaged release rehearsal | Tested locally | Read-only image catalog verified both real tiles. Delhi and Bhubaneswar returned elevation and 12 bearings each. Real forecasts showed lower received radiation with terrain, identical spot inputs tied, and missing coverage returned 503 |
| Soumik | Building-aware and hourly science candidate | Tested locally | Integrated PR #6 work and the structured recommendation fix on the science branch. Local smoke exercised two real DSM tiles, real Open-Meteo forecasts and bounded local Overture catalogs. Delhi returned 45 real parts. Both Overture extracts lacked usable heights. See the [science rehearsal](docs/handoff/AUTOSHADOW_BACKEND_HANDOFF.md#local-science-rehearsal) |
| Soumik / Sagnik | Directional and hourly API handoff | Deployed API, frontend refinement in review | Live OpenAPI advertises structured compare and per-bearing evidence. Automatic terrain and building catalogs returned explicit unavailable responses. The pending frontend evidence UI is in PR #10 |
| Soumik | Shade-aware comparisons and future windows | Tested locally | Candidate avoids declaring a winner from unsupported radiation and filters elapsed recommendation windows. Six real-weather API runs and two local DSM cases are recorded in the [release evidence](docs/RELEASE_EVIDENCE_2026-12-20.md) |
| Scientific validation | Empirical experiments | Pending | Paired fabric protocol prepared. No measured drying results |
| AWS infrastructure | Mumbai backend staging template | Tested | TypeScript check and CDK synth passed with default and optional paths |
| AWS infrastructure | Lambda image and local invocation | Tested | At 6d54ff2, Python 3.12 amd64 image built, GDAL 3.12.2 imported, and read-only Lambda emulator passed health, refresh, live weather, analysis, horizon and error checks. CI run 50528789951 passed four jobs |
| Integration | Frontend and backend staging | Tested | Contract unchanged. Local and hosted browser smokes passed both cities and SkyScan persistence. CI covered backend, contracts, build and CDK |
| Deployment | AWS backend staging | Deployed | Mumbai `DhoopDryCore` reports the active December 20 digest beginning `b35546fa`. Health and OpenAPI passed. See [deployment details](docs/DEPLOYMENT.md) |
| Deployment | AWS frontend staging | Deployed | [Amplify](https://staging.dqfbmvkz2zy41.amplifyapp.com) manual job 4 succeeded, and the public page returned 200 |
| Security | OS container patch | Tested | ECR Basic reported zero findings on the replacement digest. Application dependency review remains pending |
| Security | CDK least-privilege remediation | Prepared | Read-only [approval package](docs/security/CDK_REMEDIATION_PLAN.md) and [rollback runbook](docs/security/MIGRATION_ROLLBACK.md). AWS role creation, stack rebinding and legacy access changes await explicit approval |
| Integration | Hosting build and CORS configuration | Prepared | Root Amplify build spec and local fixture guard prepared. Live preflight accepts the exact hosted origin and denies loopback. No new cloud deployment |
| Demo and submission | Demo materials | Prepared | [Official checklist, write-up and recording outline](docs/HACKATHON_SUBMISSION.md) are ready. Recording, student verification confirmation and submission remain pending |

December 20 checks are listed in [Pending validation](docs/PENDING_VALIDATION.md).

The [Android demo handoff](docs/ANDROID_DEMO.md) covers the native package, device checks and submission sequence. The Android feature branch starts at `430b977` and includes Sagnik's merged per-spot evidence and SkyScan review. The comparison correctness changes in PR #11 are independently reviewable backend work.

