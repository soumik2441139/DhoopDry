# DhoopDry

DhoopDry helps people choose where and when to hang laundry on winter days. It compares forecast weather and modeled sunlight for spots such as rooftops, balconies, and courtyards. Built by Lazy Learners for [Winter Hacks 2026](https://www.wemakedevs.org/aws/winter).

- [Public AWS staging planner](https://staging.dqfbmvkz2zy41.amplifyapp.com)
- [Integrated source and release work](https://github.com/soumik2441139/DhoopDry/tree/integration/dhoopdry)

The hosted planner uses Open-Meteo forecasts and optionally a manual SkyScan profile. The integrated source also supports a separate terrain demo, tested locally with real Copernicus elevation data. That demo is not deployed on the public staging URL.

## How it works

Amplify hosts the React planner. API Gateway invokes a FastAPI Lambda container in Mumbai. DynamoDB caches forecasts and stores SkyScan profiles. The planner displays Amazon Location tiles, and CloudWatch records requests and runtime metrics. The infrastructure also defines private S3 buckets for artifacts and future data delivery. The small terrain demo catalog can ship inside the existing Lambda image through ECR without a new bucket or runtime S3 permission. See the [AWS architecture](docs/ARCHITECTURE.md).

The backend combines local solar position from pvlib with direct and diffuse radiation and an optional directional horizon. It ranks daylight windows using temperature, humidity, wind, radiation and rain on a fixed heuristic scale, `X / (X + 4)`. A spot with no horizon gets a clearly labeled estimate with unknown obstructions. The Copernicus surface model includes buildings and vegetation at its raster scale and cannot resolve individual balcony shadows. The score has no measured drying-time or textile moisture calibration. See the [scientific methodology](docs/SCIENTIFIC_MODEL.md).

The science release candidate exposes the solar trajectory and distinguishes locally adjusted irradiance from the open-sky estimate. A disabled-by-default Advisor API explains the existing comparison. Bedrock can order server-authored reasons when the account, model and routing have been approved and verified. The public demo uses the existing deterministic comparison. [Science rehearsal](docs/SCIENCE_RELEASE_REHEARSAL.md) · [Advisor implementation and release runbook](docs/AI_ADVISOR.md)

## Run locally

From `backend`, run `python -m pip install -e ".[dev]"` and `uvicorn app.main:app --reload`. From `frontend`, run `npm ci` and `npm run dev`. The development client defaults to the local API on port 8000. OpenAPI docs are at `/docs`.

For the real terrain demo, follow the [terrain image and smoke recipe](docs/DEPLOYMENT.md#local-terrain-release-rehearsal). It verifies fixed public GeoTIFFs for Delhi and Bhubaneswar, reads sample elevations and directional horizons, and compares received radiation with a spot whose horizon is unknown. Missing catalog coverage returns an explicit error. [Copernicus attribution and licence notice](fixtures/COPERNICUS_NOTICE.txt)

The [submission package](docs/HACKATHON_SUBMISSION.md) contains the write-up, demo outline, and official checklist. [Release gate](docs/RELEASE_GATE.md) · [API v1 contract](contracts/v1/openapi.yaml) · [Security review](docs/SECURITY_REVIEW.md)
