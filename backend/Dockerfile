FROM public.ecr.aws/lambda/python:3.12@sha256:ac81fb445707cc12a7779355c6665683dbe1b52df528b67d87965cce11726fc1 AS runtime
ENV LOCAL_PROFILE_DB=/tmp/dhoopdry/profiles.sqlite3 PYTHONDONTWRITEBYTECODE=1
COPY requirements.lock /var/task/requirements.lock
RUN pip install --no-cache-dir -r /var/task/requirements.lock
RUN microdnf --releasever=2023.12.20261219 upgrade -y \
    && microdnf --releasever=2023.12.20261219 install -y expat \
    && microdnf clean all
COPY app /var/task/app
CMD ["app.lambda_handler.handler"]

FROM runtime AS terrain
ARG TERRAIN_MANIFEST_SHA256
ENV DHOOPDRY_TERRAIN_PROVIDER=copernicus-local \
    DHOOPDRY_TERRAIN_TILE_DIR=/opt/dhoopdry-terrain/tiles \
    DHOOPDRY_TERRAIN_HEIGHT_REFERENCE=surface \
    DHOOPDRY_TERRAIN_MANIFEST_SHA256=${TERRAIN_MANIFEST_SHA256}
COPY terrain-assets/ /opt/dhoopdry-terrain/
RUN test -s /opt/dhoopdry-terrain/COPERNICUS_NOTICE.txt \
    && python -c 'import os; from pathlib import Path; from app.horizon.catalog import verify_catalog; verify_catalog(Path(os.environ["DHOOPDRY_TERRAIN_TILE_DIR"]), os.environ["DHOOPDRY_TERRAIN_MANIFEST_SHA256"])'

FROM runtime AS standard
