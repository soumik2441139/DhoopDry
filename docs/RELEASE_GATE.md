# Release gate

Phase 2 started on `soumik` at `0d72d20ea343aef02131423491cbd1d86f198e8d`. This branch targets backend staging in Mumbai. Release verification requires an approved AWS account and budget, a reviewed CDK diff, a successful container smoke, a deployed backend smoke, and a run through the user's real frontend flow. Queue and scheduler features require their own staging checks before enabling them.

Soumik approved the Mumbai backend staging estimate and a separate USD 5 planning allowance for Amplify and Maps. The live smoke passed weather, cache, profile reuse, analysis and structured errors. The initial staging deploy recorded a 10-second initialization timeout. After moving the numerical import to the analysis path, CloudWatch measured one new initialization at 5.45 seconds. Measure the cold analysis and latency distribution before release. ECR Basic reported zero findings for the replacement OS image.

The public staging browser passed Delhi and Bhubaneswar analysis, SkyScan reference retrieval, mobile layout and a real map tile. Atanu's terrain adapter and independent report remain external dependencies. Review [pending validation](PENDING_VALIDATION.md) and [deployment](DEPLOYMENT.md).

## Deployment privilege gate

Before final release, complete the [CDK role migration](security/CDK_REMEDIATION_PLAN.md) under explicit approval. Record the stack's new RoleARN, approved change set, unchanged stateful resource IDs and image digest, tested recovery access, and live staging smoke results. Retire legacy privileges only after confirming other bootstrap consumers and recovery coverage. Simulations satisfy preparation evidence. They do not satisfy the live migration gate.
