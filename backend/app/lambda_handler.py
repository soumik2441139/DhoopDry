import asyncio

from mangum import Mangum

from app.main import app
from app.schemas.generated import GeoLocation

api = Mangum(app, lifespan="off")
api_loop = asyncio.new_event_loop()


def handler(event, context):
    records = event.get("Records")
    if records and all(record.get("eventSource") == "aws:sqs" for record in records):
        for record in records:
            app.state.jobs.run(record["body"], app.state.weather)
        return {}
    if event.get("task") == "forecast_refresh":
        location = GeoLocation.model_validate(event["location"])
        asyncio.run(app.state.weather.forecast(location, 24))
        return {"refreshed": True}
    # asyncio.run() in a worker or refresh invocation clears the current loop.
    asyncio.set_event_loop(api_loop)
    return api(event, context)
