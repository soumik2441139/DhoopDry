FROM public.ecr.aws/lambda/python:3.12
COPY pyproject.toml /var/task/pyproject.toml
COPY app /var/task/app
RUN pip install --no-cache-dir /var/task && pip install --no-cache-dir 'mangum>=0.19,<1'
CMD ["app.lambda_handler.handler"]
