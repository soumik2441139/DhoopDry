# Release gate

Phase 2 started on `soumik` at `0d72d20ea343aef02131423491cbd1d86f198e8d`. This branch targets backend staging in Mumbai. Release verification requires an approved AWS account and budget, a reviewed CDK diff, a successful container smoke, a deployed backend smoke, and a run through the user's real frontend flow. Queue and scheduler features require their own staging checks before enabling them.

Soumik approved account `379795357351`, Mumbai backend staging and the USD 10 monthly planning estimate. CDK bootstrap and `DhoopDryCore` completed. The live smoke passed weather, cache, profile reuse, analysis and structured errors. The first cold initialization exceeded 10 seconds and a warm health request took about 0.38 seconds end to end. ECR reported 27 high OS findings. Broader performance, dependency and security checks remain release gates.

Sagnik's frontend is available on `origin/sagnik`. Atanu's implementation and independent report are still external dependencies. Validate the actual code and evidence before labeling either integrated. Review [pending validation](PENDING_VALIDATION.md) and [deployment](DEPLOYMENT.md).
