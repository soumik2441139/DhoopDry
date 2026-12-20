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

The optional terrain service in `backend/app/horizon/terrain.py` adapts the directional rays from Sagnik's Copernicus provider without changing the frozen `GeoProvider` protocol. It initializes the catalog and native libraries on the first explicit terrain request. A complete, versioned dataset profile can be supplied to analysis with the existing inline horizon field. An incomplete or unavailable terrain profile returns `503 missing_geometry`. Manual SkyScan remains independent and takes precedence when manual samples are supplied in combined mode. A recommendation uses forecast weather, pvlib solar position and an unvalidated opportunity index. AWS analysis never pulls terrain objects automatically.

The local AutoShadow candidate adds a trusted, bounded building catalog and a directional evidence endpoint. It projects footprints into an observer-centred metric frame and composes the building silhouette with datum-aligned DSM and SkyScan evidence. `/api/v1/compare` returns timestamp-aligned hourly conditions and the separate recommended window. The existing `/api/v1/analyze` response remains available for legacy and queued clients. See the [API integration handoff](handoff/AUTOSHADOW_BACKEND_HANDOFF.md).

CDK publishes the Lambda image through its bootstrap ECR repository. The Mumbai stack declares API Gateway, Lambda, DynamoDB, private S3, IAM, CloudWatch and tracing. Opt-in analysis jobs use FIFO SQS with a DLQ. A conditional DynamoDB lease fences result writes, and larger outputs use private S3. An optional schedule refreshes one demo forecast. Amplify and Amazon Location are configured separately once frontend integration is ready. [Service inventory](AWS_SERVICE_INVENTORY.md)

## Current integration limits

- Hosted planner and manual SkyScan already passed lightweight acceptance. Automatic terrain selection in the planner remains pending.
- The Phase 4 branch includes Sagnik's reviewed PR #2 provider with its original history. The standard image keeps terrain off. The optional image verifies and packages a bounded local catalog with no runtime S3 or network fetch. Independent validation by Atanu is pending.
- Staging verified DynamoDB profile retrieval through analysis. Job persistence requires a separate enabled staging check.
- Scientific validation and physical fabric experiments are pending. The preliminary historical results in the master brief are not reproduced in this repository.
