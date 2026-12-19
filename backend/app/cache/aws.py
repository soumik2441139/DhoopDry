"""Optional DynamoDB metadata and S3 object cache for deployed workloads."""
import json
import time
from typing import Any

import boto3


class DynamoS3Cache:
    def __init__(self, table_name: str, bucket_name: str):
        self.table = boto3.resource("dynamodb").Table(table_name)
        self.bucket = bucket_name
        self.s3 = boto3.client("s3")

    def get(self, key: str) -> Any | None:
        item = self.table.get_item(Key={"job_id": key}).get("Item")
        if not item or int(item["expires_at"]) <= time.time():
            return None
        response = self.s3.get_object(Bucket=self.bucket, Key=f"cache/{key}.json")
        return json.loads(response["Body"].read())

    def put(self, key: str, value: Any, ttl_seconds: int) -> None:
        self.s3.put_object(Bucket=self.bucket, Key=f"cache/{key}.json",
                           Body=json.dumps(value, default=lambda obj: obj.model_dump(mode="json")).encode(),
                           ContentType="application/json")
        self.table.put_item(Item={"job_id": key, "expires_at": int(time.time() + ttl_seconds)})
