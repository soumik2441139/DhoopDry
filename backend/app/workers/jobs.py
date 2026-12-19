"""Opt-in queued analysis with persisted state and fenced worker writes."""
import asyncio
import hashlib
import os
import time
from uuid import UUID, uuid4

import boto3
from botocore.exceptions import ClientError

from app.cache.aws import CacheStorageError
from app.schemas.generated import AnalysisRequest, JobAccepted, JobStatus, StructuredError
from app.weather.open_meteo import WeatherFailure

TTL = 3600


def conditional_failure(exc: ClientError) -> bool:
    return exc.response["Error"]["Code"] == "ConditionalCheckFailedException"


class JobConflict(Exception):
    pass


class AnalysisJobs:
    def __init__(self):
        self.table = boto3.resource("dynamodb").Table(os.environ["DYNAMODB_JOBS_TABLE"])
        self.sqs = boto3.client("sqs")
        self.s3 = boto3.client("s3")
        self.queue = os.environ["QUEUE_URL"]
        self.bucket = os.environ["S3_CACHE_BUCKET"]

    def read(self, job_id):
        return self.table.get_item(Key={"job_id": job_id}, ConsistentRead=True).get("Item")

    def status(self, item):
        if "artifact" in item:
            response = self.s3.get_object(Bucket=self.bucket, Key=item["artifact"])
            with response["Body"] as stream:
                return JobStatus.model_validate_json(stream.read(2_000_001))
        if "output" in item:
            return JobStatus.model_validate_json(item["output"])
        return JobStatus(job_id=item["job_id"], status=item["status"])

    def submit(self, body: AnalysisRequest, request_key: str) -> JobAccepted:
        key = UUID(request_key)
        if key.version != 4:
            raise ValueError("An opaque UUIDv4 idempotency key is required")
        job_id = hashlib.sha256(key.bytes).hexdigest()
        payload = body.model_dump_json()
        now = int(time.time())
        item = {"job_id": job_id, "status": "queued", "request": payload, "expires_at": now + TTL}
        try:
            self.table.put_item(Item=item, ConditionExpression="attribute_not_exists(job_id)")
        except ClientError as exc:
            if not conditional_failure(exc):
                raise
            item = self.read(job_id)
            if not item or item.get("request") != payload or item["expires_at"] <= now:
                raise JobConflict from exc
        if item["status"] == "queued":
            self.sqs.send_message(QueueUrl=self.queue, MessageBody=job_id, MessageGroupId=job_id,
                                  MessageDeduplicationId=job_id)
        return JobAccepted(job_id=job_id, poll_url=f"/api/v1/jobs/{job_id}", status="queued")

    def run(self, job_id, weather):
        now = int(time.time())
        token = str(uuid4())
        try:
            claimed = self.table.update_item(
                Key={"job_id": job_id}, UpdateExpression="SET #s=:running, lease=:lease, worker=:worker",
                ConditionExpression="expires_at > :now AND (#s=:queued OR (#s=:running AND lease <= :now))",
                ExpressionAttributeNames={"#s": "status"},
                ExpressionAttributeValues={":running": "running", ":queued": "queued", ":now": now,
                                           ":lease": now + 45, ":worker": token}, ReturnValues="ALL_NEW")
        except ClientError as exc:
            if not conditional_failure(exc):
                raise
            return
        item = claimed["Attributes"]
        body = AnalysisRequest.model_validate_json(item["request"])

        async def compute():
            from app.drying.engine import analyze
            forecast, cache_status = await weather.forecast(body.location, body.forecast_hours)
            return analyze(body, forecast, cache_status)

        try:
            result = asyncio.run(compute())
            terminal = JobStatus(job_id=job_id, status="completed", result=result)
        except (WeatherFailure, CacheStorageError, ValueError) as exc:
            terminal = JobStatus(job_id=job_id, status="failed", error=StructuredError(
                code=getattr(exc, "code", "scientific_failure"), message="Analysis could not complete",
                request_id=job_id, retryable=getattr(exc, "retryable", isinstance(exc, CacheStorageError))))
        output = terminal.model_dump_json()
        names = {"#s": "status", "#data": "output"}
        if len(output.encode()) > 240_000:
            if len(output.encode()) > 2_000_000:
                raise ValueError("Job result exceeds artifact limit")
            artifact = f"jobs/v1/{job_id}/{token}.json"
            self.s3.put_object(Bucket=self.bucket, Key=artifact, Body=output.encode(), ContentType="application/json")
            names["#data"] = "artifact"
            output = artifact
        self.table.update_item(
            Key={"job_id": job_id}, UpdateExpression="SET #s=:state, #data=:output REMOVE lease, worker",
            ConditionExpression="worker=:worker AND #s=:running", ExpressionAttributeNames=names,
            ExpressionAttributeValues={":worker": token, ":running": "running", ":state": terminal.status.value,
                                       ":output": output})
