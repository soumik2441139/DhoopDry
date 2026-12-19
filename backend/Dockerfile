FROM public.ecr.aws/lambda/python:3.12@sha256:ac81fb445707cc12a7779355c6665683dbe1b52df528b67d87965cce11726fc1
ENV LOCAL_PROFILE_DB=/tmp/dhoopdry/profiles.sqlite3 PYTHONDONTWRITEBYTECODE=1
COPY requirements.lock /var/task/requirements.lock
RUN pip install --no-cache-dir -r /var/task/requirements.lock
RUN microdnf --releasever=2023.12.20261219 upgrade -y \
    && microdnf --releasever=2023.12.20261219 install -y expat \
    && microdnf clean all
COPY app /var/task/app
CMD ["app.lambda_handler.handler"]
