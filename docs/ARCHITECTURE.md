# DhoopDry architecture

The public interface is [API Contract v1.0.0](../contracts/v1/openapi.yaml). The browser uses that contract through generated TypeScript types. FastAPI validates requests with Pydantic models generated from the same specification.

```mermaid
flowchart LR
  Browser[React client] --> Gateway[API Gateway]
  Gateway --> API[FastAPI on Lambda]
  API --> Weather[Open-Meteo]
  API --> Geo[Geospatial provider interface]
  API --> Engine[pvlib solar + horizon + opportunity engine]
  API --> DDB[DynamoDB cache metadata]
  API --> S3[S3 cache and terrain assets]
  Engine --> API
  Geo --> Engine
  API --> Browser
```

Local development runs the same FastAPI app with Uvicorn and uses the process-local cache. The deployed configuration selects DynamoDB and S3 for weather cache metadata and objects. Cache keys contain H3 region plus exact coordinates; user-specific horizon profiles are never reused solely because they share a region. Stored values are checked for freshness in application code, since DynamoDB TTL cleanup is eventual.

Atanu's `GeoProvider` will supply terrain and building evidence. Until a provider is connected, the API supports user-supplied horizon samples and SkyScan calibration, and reports terrain/building data as missing. A recommendation uses real forecast weather, pvlib solar position, geometric shadow adjustment, and an explicitly unvalidated relative opportunity index. The frontend can display results without mandatory login or AWS credentials in local development.

The CDK core stack declares API Gateway, a container Lambda, S3, DynamoDB, ECR, Amazon Location, Amplify, CloudWatch logs and resource-scoped IAM grants. Its template synthesizes, but the container has not been built locally and no cloud resources have been deployed. SQS, Step Functions, Scheduler and notifications remain out of the critical path until a measured job workflow justifies them.

## Current integration limits

- `sagnik` has only the Phase 0 frontend shell; there is no end-to-end result UI yet.
- `atanu` has only the frozen provider interface; there is no real terrain or building adapter yet.
- SkyScan profile IDs use in-process storage and are not durable across Lambda instances. Clients should include the returned profile inline for now.
- Scientific validation and physical fabric experiments are pending. The preliminary historical results in the master brief are not reproduced in this repository.
