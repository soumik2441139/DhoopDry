# AWS service inventory

| Service | Readiness |
|---|---|
| Lambda, API Gateway, IAM, CloudFormation | Deployed in Mumbai. Public HTTPS API passed the staging smoke and Lambda reports Active on the verified amd64 digest |
| DynamoDB | Weather and profile tables deployed. HTTPS tests verified cache reuse and retrieving a stored SkyScan profile during analysis. Optional job table remains off |
| S3 | Two private buckets deployed. Actual terrain and large job artifact operations remain pending |
| ECR | Published and resolved the verified digest from an immutable bootstrap repository. Basic scan completed with 27 high, 34 medium, 8 low and 1 undefined OS finding |
| CloudWatch and X-Ray | Dashboard, one-week logs and tracing deployed. CloudWatch received request logs and Lambda trace metadata |
| SQS and Scheduler | Optional FIFO analysis queue, DLQ and one bounded forecast schedule. Default staging disables both |
| Amazon Location | Mumbai Maps and Places configuration prepared. Browser integration and restricted key provisioning pending |
| Amplify | Static hosting procedure prepared. Frontend hosting connection and browser acceptance pending |
| Step Functions and SNS | Deferred until there is a real multistage provider workflow or opt-in notification use case |

Staging verification is limited to the backend paths above. Broader acceptance and production release remain pending.
