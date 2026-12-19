import uuid

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

app = FastAPI(title="DhoopDry", version="1.0.0")


def unavailable(request: Request, code: str = "not_implemented", status: int = 501):
    return JSONResponse(status_code=status, content={"code": code, "message": "Scientific service is unavailable", "request_id": request.headers.get("x-request-id", str(uuid.uuid4())), "retryable": False})


@app.get("/health")
def health():
    return {"status": "live"}


@app.get("/ready")
def ready(request: Request):
    # Real providers must be checked before this endpoint can signal readiness.
    return unavailable(request, "infrastructure_failure", 503)


@app.get("/api/v1/weather")
def weather(request: Request, latitude: float, longitude: float, forecast_hours: int):
    return unavailable(request)


@app.post("/api/v1/horizon")
def horizon(request: Request, body: dict):
    return unavailable(request)


@app.post("/api/v1/skyscan/profile")
def skyscan(request: Request, body: dict):
    return unavailable(request)


@app.post("/api/v1/analyze")
def analyze(request: Request, body: dict):
    return unavailable(request)


@app.get("/api/v1/jobs/{job_id}")
def job(request: Request, job_id: str):
    return unavailable(request, "unknown_job", 404)


@app.get("/api/v1/validation/summary")
def validation_summary():
    return {"evidence": []}
