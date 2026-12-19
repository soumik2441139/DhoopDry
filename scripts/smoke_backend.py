"""Read-only smoke check for a running backend URL."""
import os

import httpx

base = os.getenv("BACKEND_URL", "http://localhost:8000").rstrip("/")
with httpx.Client(timeout=10) as client:
    health = client.get(f"{base}/health")
    health.raise_for_status()
    assert health.json()["status"] == "live"
    readiness = client.get(f"{base}/ready")
    assert readiness.status_code in (200, 503)
    print(f"health=live readiness={readiness.status_code}")
