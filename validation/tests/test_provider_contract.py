from app.geo.providers.interface import (
    ElevationSample,
    GeoFailure,
    GeoPoint,
    SourceMetadata,
)


def test_synthetic_nodata_is_explicit():
    metadata = SourceMetadata("synthetic", "synthetic fixture", 30, "EGM96", "2026-01-01T00:00:00Z", None)
    sample = ElevationSample(GeoPoint(20, 85), None, metadata, GeoFailure("nodata", "Synthetic gap", False))
    assert sample.elevation_m_asl is None
    assert sample.failure.code == "nodata"
