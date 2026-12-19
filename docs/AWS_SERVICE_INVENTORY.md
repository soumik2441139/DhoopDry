# AWS service inventory

| Service | Readiness |
|---|---|
| Lambda, API Gateway, IAM, CloudFormation | Deployed in Mumbai. Public HTTPS API passed the staging smoke and Lambda reports Active on the verified amd64 digest |
| DynamoDB | Weather and profile tables deployed. HTTPS tests verified cache reuse and retrieving a stored SkyScan profile during analysis. Optional job table remains off |
| S3 | Two private buckets deployed. Actual terrain and large job artifact operations remain pending |
| ECR | Published and resolved patched digest `093478a2…` from the immutable bootstrap repository. Basic scan completed with zero OS findings |
| CloudWatch and X-Ray | Dashboard, one-week logs and tracing deployed. CloudWatch received request logs and Lambda trace metadata |
| SQS and Scheduler | Optional FIFO analysis queue, DLQ and one bounded forecast schedule. Default staging disables both |
| Amazon Location | Mumbai Maps tiles verified through the hosted browser. Restricted browser key expires December 26, 2026 at 19:36 UTC. Places remains pending |
| Amplify | [Public static staging](https://staging.dqfbmvkz2zy41.amplifyapp.com) deployed with SPA rewrite. Real browser analyses verified |
| Step Functions and SNS | Deferred until there is a real multistage provider workflow or opt-in notification use case |

Current verification covers the listed backend and public frontend paths. Broader acceptance and production release remain pending.
