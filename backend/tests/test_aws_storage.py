import json
from datetime import UTC, datetime
from unittest.mock import patch

from app.cache.aws import DynamoWeatherCache
from app.core.profiles import DynamoProfileRepository
from app.schemas.generated import DataProvenance, HorizonProfile, ObstructionSample


class FakeTable:
    def __init__(self, key_name):
        self.key_name = key_name
        self.items = {}

    def put_item(self, **kwargs):
        item = kwargs["Item"]
        self.items[item[self.key_name]] = item

    def get_item(self, **kwargs):
        key = kwargs["Key"][self.key_name]
        return {"Item": self.items[key]} if key in self.items else {}

    def delete_item(self, **kwargs):
        self.items.pop(kwargs["Key"][self.key_name], None)


def test_dynamo_weather_cache_freshness():
    table = FakeTable("cache_key")
    with patch("app.cache.aws.boto3.resource") as resource:
        resource.return_value.Table.return_value = table
        cache = DynamoWeatherCache("synthetic-table")
        cache.put("abc", {"weather": 1}, 60)
        assert cache.get("abc") == {"weather": 1}
        table.items["abc"]["expires_at"] = 0
        assert cache.get("abc") is None


def test_dynamo_profile_capability():
    table = FakeTable("profile_id")
    with patch("app.core.profiles.boto3.resource") as resource:
        resource.return_value.Table.return_value = table
        repository = DynamoProfileRepository("synthetic-table")
        profile = HorizonProfile(samples=[ObstructionSample(azimuth_deg=0, elevation_deg=10)],
                                 geometry_provenance=DataProvenance(classification="manually_configured", source="test",
                                                                     retrieved_at=datetime.now(UTC)), model_version="test")
        reference = repository.create(profile)
        assert repository.get(reference).model_version == "test"
        assert repository.get(reference[:-1] + "X") is None
        item = next(iter(table.items.values()))
        assert "latitude" not in json.dumps(item)
