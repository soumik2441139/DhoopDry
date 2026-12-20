"""Small weather forecasts in a dedicated DynamoDB table."""
import json
import time
from typing import Any

import boto3
from botocore.exceptions import ClientError

MAX_VALUE_BYTES = 300 * 1024


class CacheStorageError(Exception):
    pass


class DynamoWeatherCache:
    """Table PK: cache_key (string); TTL: expires_at (number)."""

    def __init__(self, table_name: str):
        self.table = boto3.resource("dynamodb").Table(table_name)

    def get(self, key: str) -> Any | None:
        try:
            item = self.table.get_item(Key={"cache_key": key}, ConsistentRead=True).get("Item")
        except ClientError as exc:
            raise CacheStorageError("Weather cache read failed") from exc
        if item is None or int(item["expires_at"]) <= time.time():
            return None
        return json.loads(item["payload"])

    def put(self, key: str, value: Any, ttl_seconds: int) -> None:
        payload = json.dumps(value, default=lambda obj: obj.model_dump(mode="json"), separators=(",", ":"))
        if len(payload.encode()) > MAX_VALUE_BYTES:
            raise CacheStorageError("Weather cache entry is too large")
        now = int(time.time())
        try:
            self.table.put_item(Item={"cache_key": key, "payload": payload, "created_at": now,
                                      "expires_at": now + ttl_seconds, "schema_version": "weather-v1"},
                                ConditionExpression="attribute_not_exists(cache_key) OR expires_at <= :now",
                                ExpressionAttributeValues={":now": now})
        except ClientError as exc:
            if exc.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
                return  # Another invocation populated the fresh key.
            raise CacheStorageError("Weather cache write failed") from exc


class DynamoAdvisorStore:
    """Use a distinct key namespace in the existing TTL cache table."""

    def __init__(self, table_name: str):
        from botocore.config import Config

        self.table = boto3.resource(
            "dynamodb", config=Config(connect_timeout=1, read_timeout=1,
                                      retries={"total_max_attempts": 1, "mode": "standard"})
        ).Table(table_name)

    def get(self, key: str) -> dict | None:
        item = self.table.get_item(Key={"cache_key": key}, ConsistentRead=True).get("Item")
        if item and int(item["expires_at"]) > time.time():
            return json.loads(item["payload"])
        return None

    def put(self, key: str, value: dict, ttl_seconds: int) -> bool:
        now = int(time.time())
        payload = json.dumps(value, allow_nan=False, separators=(",", ":"))
        if len(payload.encode()) > MAX_VALUE_BYTES:
            raise ValueError("Advisor entry exceeds storage limit")
        try:
            self.table.put_item(Item={"cache_key": key, "expires_at": now + ttl_seconds, "payload": payload},
                                ConditionExpression="attribute_not_exists(cache_key) OR expires_at <= :now",
                                ExpressionAttributeValues={":now": now})
        except ClientError as exc:
            if exc.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
                return False
            raise
        return True

    def increment(self, key: str, limit: int, ttl_seconds: int) -> bool:
        # Reference IDs and time bucket keys are never reused. TTL only cleans them up.
        try:
            self.table.update_item(Key={"cache_key": key},
                                   UpdateExpression="SET expires_at = if_not_exists(expires_at, :expires) ADD #used :one",
                                   ConditionExpression="attribute_not_exists(#used) OR #used < :limit",
                                   ExpressionAttributeNames={"#used": "used"},
                                   ExpressionAttributeValues={":one": 1, ":limit": limit,
                                                              ":expires": int(time.time()) + ttl_seconds})
        except ClientError as exc:
            if exc.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
                return False
            raise
        return True

    def release(self, key: str, owner: str) -> None:
        try:
            self.table.delete_item(Key={"cache_key": key}, ConditionExpression="payload = :owner",
                                   ExpressionAttributeValues={":owner": json.dumps({"owner": owner},
                                                                                   separators=(",", ":"))})
        except ClientError as exc:
            if exc.response.get("Error", {}).get("Code") != "ConditionalCheckFailedException":
                raise
