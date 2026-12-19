# Project tracker

Statuses: Pending, In progress, Implemented, Tested, Blocked, Deployed. Evidence must support each status.

| Area | Task | Status | Evidence |
|---|---|---|---|
| Phase 0 | Repository, contract, scaffolds, branches | Tested | Contract v1.0.0 and five remote branches; baseline CI passed |
| Soumik | Weather, solar, manual horizon, comparative analysis, SkyScan | Tested | Live Open-Meteo and analysis smoke succeeded; 13 automated tests pass; validation remains pending |
| Sagnik | Frontend application | Pending | Shell only |
| Atanu | Geospatial providers | Pending | Interface only |
| Scientific validation | Empirical experiments | Pending | No metrics |
| AWS infrastructure | CDK core stack | Tested | TypeScript check and CDK synth passed; Docker daemon unavailable, no deployment |
| Integration | Backend and infrastructure into integration branch | Tested | Merge 909098e; 13 backend/provider tests, lint, OpenAPI, frontend build and CDK synth passed locally; GitHub CI run 50505574428 passed; frontend result flow and geo adapter pending |
| Deployment | AWS release | Blocked | No release-ready frontend or geo integration; local AWS token invalid and AWS app requires reauthentication; Docker daemon unavailable |
| Demo and submission | Demo assets | Pending | Not started |

