# Release gate

Phase 2 started on `soumik` at `0d72d20ea343aef02131423491cbd1d86f198e8d`. This branch targets backend staging in Mumbai. Release verification requires an approved AWS account and budget, a reviewed CDK diff, a successful container smoke, a deployed backend smoke, and a run through the user's real frontend flow. Queue and scheduler features require their own staging checks before enabling them.

AWS STS reported account `379795357351` in `ap-south-1`. Read-only CloudFormation checks found neither the bootstrap stack nor `DhoopDryCore`. The template diff adds the API Gateway REST stage, container Lambda and scoped roles, two DynamoDB tables, two private S3 buckets, CloudWatch resources and tracing. CDK bootstrap would add shared publishing roles and asset stores including ECR. Account confirmation and budget approval are still needed.

Sagnik's frontend is available on `origin/sagnik`. Atanu's implementation and independent report are still external dependencies. Validate the actual code and evidence before labeling either integrated. Review [pending validation](PENDING_VALIDATION.md) and [deployment](DEPLOYMENT.md).
