# AWS service inventory

| Service | Readiness |
|---|---|
| Lambda, API Gateway, IAM, CloudFormation | Deployed in Mumbai. Public HTTPS API passed the staging smoke and Lambda reports Active on the verified amd64 digest |
| DynamoDB | Weather and profile tables deployed. HTTPS tests verified cache reuse and retrieving a stored SkyScan profile during analysis. Optional job table remains off |
| S3 | Two private buckets deployed. Actual terrain and large job artifact operations remain pending |
| ECR | Active score correction digest `1d4ede00…` from the immutable bootstrap repository. Basic scan completed with zero OS findings |
| CloudWatch and X-Ray | Dashboard, one-week logs and tracing deployed. CloudWatch received request logs and Lambda trace metadata |
| SQS and Scheduler | Optional FIFO analysis queue, DLQ and one bounded forecast schedule. Default staging disables both |
| Amazon Location | Mumbai Maps tiles verified through the hosted browser. Restricted browser key expires December 26, 2026 at 19:36 UTC. Places remains pending |
| Amplify | [Public static staging](https://staging.dqfbmvkz2zy41.amplifyapp.com) deployed with SPA rewrite. Real browser analyses verified |
| Step Functions and SNS | Deferred until there is a real multistage provider workflow or opt-in notification use case |
| AWS Budgets | Existing account-wide USD 1 budget has actual 85% and 100% notifications and a 100% forecast notification. Email subscription verified for the actual 85% threshold |

Amplify app `dqfbmvkz2zy41`, branch `staging`, job `3` publishes the score fix. Planning allowances remain USD 10 monthly for backend staging and USD 5 monthly for static hosting and map requests. The release reused the existing stack, app, restricted Maps key and budget alerts.

Current verification covers the listed backend and public frontend paths. Broader acceptance and production release remain pending.

The science candidate reuses the proxy API, Lambda runtime and local catalog interface. On December 20 the public health endpoint responded and its OpenAPI listed the legacy routes. The new structured comparison and detailed horizon endpoints were tested locally.
