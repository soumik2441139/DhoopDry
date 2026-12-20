# DhoopDry

**Find the right place and time to dry your clothes in winter.**

Built by **Lazy Learners** for AWS Winter Hacks 2026.

[Try the live web app](https://staging.dqfbmvkz2zy41.amplifyapp.com) · [Working source code](https://github.com/soumik2441139/DhoopDry/tree/integration/dhoopdry) · [CI results](https://github.com/soumik2441139/DhoopDry/actions) · [API health](https://1lvgpjwoe9.execute-api.ap-south-1.amazonaws.com/staging/health)

## The problem

Winter laundry dries slowly, and two nearby balconies or rooftops can receive very different sunlight. A city-level weather forecast alone cannot explain which drying spot is better.

DhoopDry combines hourly weather, solar geometry and available local obstruction evidence to recommend a drying location and time window while communicating uncertainty.

## What it does

- Compare balconies, rooftops and courtyards using hourly temperature, humidity, wind, rain and solar radiation.
- Estimate solar position and received sunlight with directional horizon evidence.
- Capture or manually enter skyline measurements with SkyScan.
- Explain recommendations, missing evidence and uncertainty.
- Support an Android application built with Capacitor.

## Source and deployment status

| Branch / environment | Purpose |
| --- | --- |
| [`main`](https://github.com/soumik2441139/DhoopDry/tree/main) | Public project overview and original bootstrap source; not the current working application |
| [`integration/dhoopdry`](https://github.com/soumik2441139/DhoopDry/tree/integration/dhoopdry) | Integrated application and release candidate; use this branch to inspect or run the implementation |
| [Amplify staging](https://staging.dqfbmvkz2zy41.amplifyapp.com) | Public web demo, manually published to the Amplify `staging` branch |
| API Gateway / Lambda | Mumbai (`ap-south-1`) staging backend |

The public deployment is a manually published snapshot, not an automatic deployment of every integration commit. The latest integrated code may be ahead of the hosted demo. See the [deployment record](https://github.com/soumik2441139/DhoopDry/tree/integration/dhoopdry/docs/DEPLOYMENT.md) for the documented release details.

## Architecture

```mermaid
flowchart TD
  U[React web / Capacitor Android] --> A[API Gateway]
  A --> L[FastAPI on AWS Lambda]
  L --> W[Open-Meteo forecasts]
  L --> S[pvlib solar geometry]
  L --> G[Optional GDAL / Copernicus / building horizons]
  L --> D[DynamoDB weather cache and profiles]
  L -. optional Advisor .-> B[Amazon Bedrock]
  U --> M[Amazon Location / MapLibre]
  L --> C[CloudWatch / X-Ray]
  E[ECR container images] --> L
```

**Stack:** React, TypeScript, FastAPI, Python, pvlib, Rasterio/GDAL, GeoTIFF, MapLibre, Capacitor and AWS CDK. AWS infrastructure includes Amplify, Lambda, API Gateway, DynamoDB, ECR, S3, Amazon Location, CloudWatch and X-Ray. Bedrock Advisor is implemented in the candidate and requires approved live inference configuration.

## Scientific approach and limitations

The engine combines vapour pressure deficit, wind, rain and received radiation to calculate a relative drying opportunity score. Local horizon evidence can attenuate direct and diffuse sunlight. Missing geometry is explicitly identified rather than replaced with invented building heights.

The score is not a calibrated drying-time prediction or probability. The terrain and building-aware candidate has local real-data and controlled-test evidence; broad automatic geometry coverage, physical fabric experiments and device sensor accuracy remain validation requirements.

## Run the working application locally

```bash
git clone -b integration/dhoopdry https://github.com/soumik2441139/DhoopDry.git
cd DhoopDry
cd backend
python -m pip install -e ".[dev]"
uvicorn app.main:app --reload
```

In a separate terminal, from the repository root:

```bash
cd frontend
npm ci
npm run dev
```

API documentation: http://localhost:8000/docs

## Documentation

| Topic | Reference |
| --- | --- |
| Architecture | [System design](https://github.com/soumik2441139/DhoopDry/tree/integration/dhoopdry/docs/ARCHITECTURE.md) |
| Science | [Scientific model](https://github.com/soumik2441139/DhoopDry/tree/integration/dhoopdry/docs/SCIENTIFIC_MODEL.md) · [Drying score](https://github.com/soumik2441139/DhoopDry/tree/integration/dhoopdry/docs/DRYING_SCORE.md) |
| Validation | [Release evidence](https://github.com/soumik2441139/DhoopDry/tree/integration/dhoopdry/docs/RELEASE_EVIDENCE_2026-12-20.md) |
| AWS | [Deployment](https://github.com/soumik2441139/DhoopDry/tree/integration/dhoopdry/docs/DEPLOYMENT.md) · [Service inventory](https://github.com/soumik2441139/DhoopDry/tree/integration/dhoopdry/docs/AWS_SERVICE_INVENTORY.md) |
| Android | [Build and demo guide](https://github.com/soumik2441139/DhoopDry/tree/integration/dhoopdry/docs/ANDROID_DEMO.md) |
| AI | [Advisor design](https://github.com/soumik2441139/DhoopDry/tree/integration/dhoopdry/docs/AI_ADVISOR.md) |
| API | [OpenAPI contract](https://github.com/soumik2441139/DhoopDry/tree/integration/dhoopdry/contracts/v1/openapi.yaml) |
| Release | [Release gates](https://github.com/soumik2441139/DhoopDry/tree/integration/dhoopdry/docs/RELEASE_GATE.md) |

## Team

Lazy Learners — Soumik, Sagnik and Atanu.

Built for AWS Winter Hacks 2026.
