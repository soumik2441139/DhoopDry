# Release gate

Phase 2 started on `soumik` at `0d72d20ea343aef02131423491cbd1d86f198e8d`. This branch targets backend staging in Mumbai. Release verification requires an approved AWS account and budget, a reviewed CDK diff, a successful container smoke, a deployed backend smoke, and a run through the user's real frontend flow. Queue and scheduler features require their own staging checks before enabling them.

Soumik approved the Mumbai backend staging estimate and a separate USD 5 planning allowance for Amplify and Maps. The live smoke passed weather, cache, profile reuse, analysis and structured errors. The initial staging deploy recorded a 10-second initialization timeout. After moving the numerical import to the analysis path, CloudWatch measured one new initialization at 5.45 seconds. Measure the cold analysis and latency distribution before release. ECR Basic reported zero findings for the replacement OS image.

The public staging browser passed Delhi and Bhubaneswar analysis, SkyScan reference retrieval, mobile layout and a real map tile. The packaged terrain candidate now passes locally and still needs AWS approval and Atanu's independent report. Review [pending validation](PENDING_VALIDATION.md) and [deployment](DEPLOYMENT.md).

## Deployment privilege gate

Before final release, complete the [CDK role migration](security/CDK_REMEDIATION_PLAN.md) under explicit approval. Record the stack's new RoleARN, approved change set, unchanged stateful resource IDs and image digest, tested recovery access, and live staging smoke results. Retire legacy privileges only after confirming other bootstrap consumers and recovery coverage. Simulations satisfy preparation evidence. They do not satisfy the live migration gate.

## Science candidate gate

The documented [local rehearsal](handoff/AUTOSHADOW_BACKEND_HANDOFF.md#local-science-rehearsal) uses real forecasts, real DSM tiles and real footprint extracts. Quantitative building-shadow acceptance still needs independently referenced observer and building elevations and measured site evidence. Staging reported healthy on December 20 with the legacy API surface. The candidate planner requires the new comparison endpoint, so verify an approved backend release before publishing the matching planner build. Any AutoShadow catalog packaged into a release needs separate data and runtime review. The existing least-privilege approval package remains the release path for IAM and stack changes.

## Submission checklist

Use the [Winter Hacks submission package](HACKATHON_SUBMISSION.md) for the organizer requirements, write-up and demo outline. A hackathon submission demonstrating the current public planner and a separate local terrain run does not imply production approval for the terrain image.

- [ ] Record the reviewed integration commit, immutable backend image digest, frontend build/job, public URL and expected API stage. Preserve the frozen contract.
- [ ] Attach the reproducible two-city demo and Copernicus attribution from [the terrain rehearsal](DEPLOYMENT.md#local-terrain-release-rehearsal). Label the forecast as live model output and the terrain result as an unvalidated DSM estimate. Include a missing-coverage example and a manual SkyScan fallback.
- [ ] If the public demo enables terrain, approve publishing the terrain image, verify its digest and checksummed catalog in AWS, and smoke both cities, the missing-data path and SkyScan. The provider and packaged catalog were tested locally. Get Atanu's independent validation before any measured accuracy claim.
- [ ] Scan the exact candidate OS image, inventory wheel-bundled libraries and triage applicable findings. Review least-privilege access and rollback readiness with Soumik.
- [ ] Verify real city analyses, SkyScan replay, map attribution, HTTPS, mobile layout, throttling, cold start and fallback behavior on the approved deployment. Keep unresolved tests in the tracker.
