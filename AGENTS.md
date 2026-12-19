# Repository rules

Soumik owns `backend/app/api`, `schemas`, `weather`, `solar`, `horizon`, `drying`, `cache`, `workers`, `core`, `infrastructure`, `contracts`, and CI. Sagnik owns `frontend`, its docs and integration tests. Atanu owns `backend/app/geo/providers`, `validation`, geospatial provider tests and scientific validation docs. Soumik owns shared backend interfaces and public contracts; Atanu must coordinate signature changes. Sagnik consumes generated API types. Preserve all other team work.

`contracts/v1/openapi.yaml` is canonical; edit it, regenerate artifacts, and review with Soumik. Breaking changes require his approval, a version bump, updated schemas, types, fixtures, docs and passing tests. Do not claim scientific validity without evidence. Do not deploy or commit credentials.

