# Security review

Staging uses HTTPS API Gateway, rate and burst limits, the shared regional concurrency quota, bounded forecast duration, spot counts, body size and horizon sampling. A browser deployment requires an explicit CORS origin. The weather provider uses a fixed endpoint. The API accepts directional measurements and has no user-controlled raster URL input.

SkyScan stores directional geometry and provenance without the submitted coordinates. The opaque reference contains an independent bearer capability. Keep it private and out of logs and analytics. DynamoDB stores its digest and a seven-day expiry. Jobs use high entropy client-generated UUIDv4 idempotency keys and expire after one hour. Treat job IDs and idempotency keys as private. S3 artifacts use private storage, TLS and expiry rules.

Runtime AWS permissions target the resources used by the API. Stage configuration must supply the approved origins. Production mode requires both DynamoDB tables and surfaces storage failures. Empty CORS configuration allows server-side smoke tests and same-origin use. Gateway-generated errors, account IAM, dependency audit and sustained abuse testing remain release checks. See [pending validation](PENDING_VALIDATION.md).

The basic ECR scan of the deployed staging digest reported 27 high, 34 medium, 8 low and 1 undefined OS finding. Triage the high findings and scan application dependencies before production release. [ECR basic scanning scope](https://docs.aws.amazon.com/AmazonECR/latest/userguide/image-scanning.html)
