"""Persistent, anonymous horizon profiles with a separate access capability."""
import hashlib
import hmac
import os
import secrets
import sqlite3
import time
from pathlib import Path
from typing import Protocol
from uuid import uuid4

import boto3
from botocore.exceptions import ClientError

from app.schemas.generated import HorizonProfile

MAX_PROFILE_BYTES = 64 * 1024
PROFILE_TTL_SECONDS = 7 * 24 * 3600


class ProfileStorageError(Exception):
    pass


def _new_identity() -> tuple[str, str, str]:
    identifier = str(uuid4())
    capability = secrets.token_urlsafe(32)
    return identifier, capability, f"{identifier}.{capability}"


def _split_reference(reference: str) -> tuple[str, str] | None:
    identifier, separator, capability = reference.partition(".")
    if not separator or len(identifier) != 36 or len(capability) < 32:
        return None
    return identifier, capability


def _digest(capability: str) -> str:
    return hashlib.sha256(capability.encode()).hexdigest()


def _payload(profile: HorizonProfile) -> str:
    value = profile.model_dump_json()
    if len(value.encode()) > MAX_PROFILE_BYTES:
        raise ProfileStorageError("Profile exceeds storage limit")
    return value


class ProfileRepository(Protocol):
    def create(self, profile: HorizonProfile) -> str: ...
    def get(self, reference: str) -> HorizonProfile | None: ...
    def delete(self, reference: str) -> bool: ...


class SQLiteProfileRepository:
    """Development adapter; SQLite persists across independent processes."""

    def __init__(self, path: str | Path):
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self._connect() as connection:
            connection.execute("CREATE TABLE IF NOT EXISTS profiles (id TEXT PRIMARY KEY, capability_hash TEXT NOT NULL, "
                               "payload TEXT NOT NULL, version TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL)")

    def _connect(self):
        return sqlite3.connect(self.path, timeout=5)

    def create(self, profile: HorizonProfile) -> str:
        identifier, capability, reference = _new_identity()
        now = int(time.time())
        with self._connect() as connection:
            connection.execute("INSERT INTO profiles VALUES (?, ?, ?, ?, ?, ?)",
                               (identifier, _digest(capability), _payload(profile), profile.model_version,
                                now, now + PROFILE_TTL_SECONDS))
        return reference

    def get(self, reference: str) -> HorizonProfile | None:
        identity = _split_reference(reference)
        if identity is None:
            return None
        identifier, capability = identity
        with self._connect() as connection:
            row = connection.execute("SELECT capability_hash, payload, expires_at FROM profiles WHERE id = ?",
                                     (identifier,)).fetchone()
        if not row or row[2] <= time.time() or not hmac.compare_digest(row[0], _digest(capability)):
            return None
        return HorizonProfile.model_validate_json(row[1])

    def delete(self, reference: str) -> bool:
        identity = _split_reference(reference)
        if identity is None or self.get(reference) is None:
            return False
        with self._connect() as connection:
            return connection.execute("DELETE FROM profiles WHERE id = ?", (identity[0],)).rowcount == 1


class DynamoProfileRepository:
    """Production adapter. Table PK: profile_id (string), TTL: expires_at."""

    def __init__(self, table_name: str):
        self.table = boto3.resource("dynamodb").Table(table_name)

    def create(self, profile: HorizonProfile) -> str:
        identifier, capability, reference = _new_identity()
        now = int(time.time())
        item = {"profile_id": identifier, "capability_hash": _digest(capability), "payload": _payload(profile),
                "version": profile.model_version, "created_at": now, "expires_at": now + PROFILE_TTL_SECONDS,
                "access_scope": "anonymous_capability"}
        try:
            self.table.put_item(Item=item, ConditionExpression="attribute_not_exists(profile_id)")
        except ClientError as exc:
            raise ProfileStorageError("Profile storage write failed") from exc
        return reference

    def get(self, reference: str) -> HorizonProfile | None:
        identity = _split_reference(reference)
        if identity is None:
            return None
        identifier, capability = identity
        try:
            item = self.table.get_item(Key={"profile_id": identifier}, ConsistentRead=True).get("Item")
        except ClientError as exc:
            raise ProfileStorageError("Profile storage read failed") from exc
        if not item or int(item["expires_at"]) <= time.time() or not hmac.compare_digest(item["capability_hash"], _digest(capability)):
            return None
        return HorizonProfile.model_validate_json(item["payload"])

    def delete(self, reference: str) -> bool:
        identity = _split_reference(reference)
        if identity is None or self.get(reference) is None:
            return False
        try:
            self.table.delete_item(Key={"profile_id": identity[0]},
                                   ConditionExpression="capability_hash = :hash",
                                   ExpressionAttributeValues={":hash": _digest(identity[1])})
        except ClientError as exc:
            raise ProfileStorageError("Profile storage deletion failed") from exc
        return True


def repository_from_environment() -> ProfileRepository:
    if os.getenv("APP_ENV") == "production":
        table = os.getenv("DYNAMODB_PROFILES_TABLE")
        if not table:
            raise RuntimeError("DYNAMODB_PROFILES_TABLE is required in production")
        return DynamoProfileRepository(table)
    return SQLiteProfileRepository(os.getenv("LOCAL_PROFILE_DB") or ".dhoopdry/profiles.sqlite3")
