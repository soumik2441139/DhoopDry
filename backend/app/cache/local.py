"""Freshness-aware process-local cache. Keys include the full relevant geometry."""
import hashlib
import json
import time
from collections import OrderedDict
from dataclasses import dataclass
from threading import Lock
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
    def __init__(self, max_entries: int = 128) -> None:
        self.entries: OrderedDict[str, Entry] = OrderedDict()
        self.max_entries = max_entries
        self.lock = Lock()

    def get(self, key: str) -> Any | None:
        with self.lock:
            entry = self.entries.get(key)
            if entry is None or time.monotonic() >= entry.expires_at:
                self.entries.pop(key, None)
                return None
            self.entries.move_to_end(key)
            return entry.value

    def put(self, key: str, value: Any, ttl_seconds: int) -> None:
        with self.lock:
            self.entries[key] = Entry(value, time.monotonic() + ttl_seconds)
            self.entries.move_to_end(key)
            if len(self.entries) > self.max_entries:
                self.entries.popitem(last=False)
