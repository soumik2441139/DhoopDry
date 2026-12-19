# Security review

Staging uses HTTPS API Gateway, rate and burst limits, the shared regional concurrency quota, bounded forecast duration, spot counts, body size and horizon sampling. A browser deployment requires an explicit CORS origin. The weather provider uses a fixed endpoint. The API accepts directional measurements and has no user-controlled raster URL input.

SkyScan stores directional geometry and provenance without the submitted coordinates. The opaque reference contains an independent bearer capability. Keep it private and out of logs and analytics. DynamoDB stores its digest and a seven-day expiry. Jobs use high entropy client-generated UUIDv4 idempotency keys and expire after one hour. Treat job IDs and idempotency keys as private. S3 artifacts use private storage, TLS and expiry rules.

Runtime AWS permissions target the resources used by the API. Stage configuration must supply the approved origins. Production mode requires both DynamoDB tables and surfaces storage failures. Empty CORS configuration allows server-side smoke tests and same-origin use. Gateway-generated errors, account IAM, dependency audit and sustained abuse testing remain release checks. See [pending validation](PENDING_VALIDATION.md).

The first staging digest had 27 high OS findings. The patched digest returned zero OS findings in a completed ECR Basic scan. The public frontend uses a time-limited, referrer-restricted Maps key and the backend accepts only its exact origin for cross-origin browser requests. Application dependencies and final security acceptance remain pending. [ECR triage](ECR_TRIAGE.md)

## CDK execution-role remediation

The existing CloudFormation role still has administrator access. The [approval package](security/CDK_REMEDIATION_PLAN.md) proposes a stack-scoped MFA deployment identity, a dedicated CloudFormation execution role and a separate [migration and rollback procedure](security/MIGRATION_ROLLBACK.md). Preparation is read-only. Live service-role binding, effective permissions and recovery access must be verified before reducing existing administrator access.

## Terrain candidate inventory

The optional terrain image verifies a pinned catalog and reads only packaged GeoTIFFs. Catalog size, ray count and concurrent terrain work are bounded. The Lambda platform enforces the existing 25-second invocation timeout. The adapter does not accept raster paths or URLs from requests. Catalog files add no runtime IAM permissions. Remaining issues are a scan of the exact published terrain digest, inventory and triage of native libraries bundled in wheels, and actual memory and latency measurement on the authorized Lambda. Existing ECR Basic evidence applies to the deployed image and covers OS packages. See [ECR findings](ECR_TRIAGE.md) and [the deployment procedure](DEPLOYMENT.md#local-terrain-release-rehearsal).
