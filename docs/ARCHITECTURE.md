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
  API --> S3[Private S3 for large artifacts]
  API --> Queue[SQS analysis queue, optional]
  Queue --> API
  Engine --> API
  Geo --> Engine
  API --> Browser
```

Local development runs FastAPI with a process-local weather cache and a persistent SQLite profile store. Deployed mode requires separate DynamoDB weather and profile tables. Weather cache keys contain H3 region plus coordinates. Profile retrieval also requires the bearer capability. The application checks expiry before returning a record.

Atanu's `GeoProvider` will supply terrain and building evidence. Until a provider is connected, the API supports user-supplied horizon samples and SkyScan calibration, and reports terrain/building data as missing. A recommendation uses real forecast weather, pvlib solar position, geometric shadow adjustment, and an explicitly unvalidated relative opportunity index. The frontend can display results without mandatory login or AWS credentials in local development.

CDK publishes the Lambda image through its bootstrap ECR repository. The Mumbai stack declares API Gateway, Lambda, DynamoDB, private S3, IAM, CloudWatch and tracing. Opt-in analysis jobs use FIFO SQS with a DLQ. A conditional DynamoDB lease fences result writes, and larger outputs use private S3. An optional schedule refreshes one demo forecast. Amplify and Amazon Location are configured separately once frontend integration is ready. [Service inventory](AWS_SERVICE_INVENTORY.md)

## Current integration limits

- `sagnik` has a planner and job polling. Combined browser acceptance remains pending.
- `atanu` has only the frozen provider interface; there is no real terrain or building adapter yet.
- Staging verified DynamoDB profile retrieval through analysis. Job persistence requires a separate enabled staging check.
- Scientific validation and physical fabric experiments are pending. The preliminary historical results in the master brief are not reproduced in this repository.
