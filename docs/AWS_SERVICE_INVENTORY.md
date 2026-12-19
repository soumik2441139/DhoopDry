# AWS service inventory

| Service | Readiness |
|---|---|
| Lambda, API Gateway, IAM, CloudFormation | Configured by CDK for Mumbai. Local image and template verification only |
| DynamoDB | Separate profile, weather and opt-in job tables. Profile and weather adapter tests use simulated AWS interactions |
| S3 | Private terrain bucket and opt-in large job artifacts with lifecycle configuration. Cloud read/write verification pending |
| ECR | CDK bootstrap asset publishing configured. Account registry scan settings and image retention require review before deployment |
| CloudWatch and X-Ray | One-week logs, dashboard, tracing and opt-in queue metrics configured. Live signals pending |
| SQS and Scheduler | Optional FIFO analysis queue, DLQ and one bounded forecast schedule. Default staging disables both |
| Amazon Location | Mumbai Maps and Places configuration prepared. Browser integration and restricted key provisioning pending |
| Amplify | Static hosting procedure prepared. Frontend hosting connection and browser acceptance pending |
| Step Functions and SNS | Deferred until there is a real multistage provider workflow or opt-in notification use case |

Deployment and AWS service verification remain pending.
