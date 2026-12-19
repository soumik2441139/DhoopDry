"""Freshness-aware process-local cache. Keys include the full relevant geometry."""
import hashlib
import json
import time
from dataclasses import dataclass
from typing import Any

import h3


def key_for(namespace: str, payload: Any) -> str:
    serialized = json.dumps(payload, sort_keys=True, separators=(",", ":"), default=str)
    return namespace + ":" + hashlib.sha256(serialized.encode()).hexdigest()


def regional_key(namespace: str, latitude: float, longitude: float, payload: Any) -> str:
    """H3 region groups lookups; exact coordinates remain in key to avoid cross-user geometry reuse."""
    return key_for(namespace, {"h3": h3.latlng_to_cell(latitude, longitude, 7),
                               "latitude": latitude, "longitude": longitude, "payload": payload})


@dataclass
class Entry:
    value: Any
    expires_at: float


class LocalCache:
    def __init__(self) -> None:
        self.entries: dict[str, Entry] = {}

    def get(self, key: str) -> Any | None:
        entry = self.entries.get(key)
        if entry is None or time.time() >= entry.expires_at:
            self.entries.pop(key, None)
            return None
        return entry.value

    def put(self, key: str, value: Any, ttl_seconds: int) -> None:
        self.entries[key] = Entry(value, time.time() + ttl_seconds)
