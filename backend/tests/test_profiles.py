from datetime import UTC, datetime

from app.core.profiles import SQLiteProfileRepository
from app.schemas.generated import DataProvenance, HorizonProfile, ObstructionSample


def sample_profile() -> HorizonProfile:
    return HorizonProfile(samples=[ObstructionSample(azimuth_deg=0, elevation_deg=15)],
                          geometry_provenance=DataProvenance(classification="manually_configured", source="unit test",
                                                              retrieved_at=datetime.now(UTC)), model_version="test-v1")


def test_profile_survives_independent_repository_instances(tmp_path):
    path = tmp_path / "profiles.sqlite3"
    reference = SQLiteProfileRepository(path).create(sample_profile())
    second = SQLiteProfileRepository(path)
    assert second.get(reference).samples[0].elevation_deg == 15
    assert second.get(reference.split(".", 1)[0] + ".invalid") is None
    assert second.delete(reference) is True
    assert SQLiteProfileRepository(path).get(reference) is None
