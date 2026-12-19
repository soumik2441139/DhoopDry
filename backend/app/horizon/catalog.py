"""Verify a bounded, local Copernicus catalog before handing files to GDAL."""

import hashlib
import json
import re
from pathlib import Path

MAX_CATALOG_BYTES = 128 * 1024 * 1024
TILE_STEM = re.compile(r"Copernicus_DSM_COG_10_[NS]\d{2}_00_[EW]\d{3}_00_DEM")
SHA256 = re.compile(r"[a-f0-9]{64}")


def verify_catalog(directory: Path, expected_revision: str) -> None:
    manifest = directory.parent / "manifest.json"
    if (not directory.is_absolute() or directory.is_symlink() or not directory.is_dir()
            or manifest.is_symlink() or not manifest.is_file() or manifest.stat().st_size > 16_384):
        raise ValueError("Terrain catalog is missing or invalid")
    metadata = json.loads(manifest.read_bytes())
    canonical = json.dumps(metadata, sort_keys=True, separators=(",", ":")).encode()
    if hashlib.sha256(canonical).hexdigest() != expected_revision:
        raise ValueError("Terrain manifest does not match the configured revision")

    files = {}
    total = 0
    for entry in metadata["tiles"]:
        stem, digest, size = entry["stem"], entry["sha256"], entry["bytes"]
        if (not TILE_STEM.fullmatch(stem) or not SHA256.fullmatch(digest)
                or type(size) is not int or size <= 0 or f"{stem}.tif" in files):
            raise ValueError("Invalid or repeated entry in terrain catalog")
        total += size
        files[f"{stem}.tif"] = (digest, size)
    if not files or total > MAX_CATALOG_BYTES:
        raise ValueError("Terrain catalog exceeds its size budget")
    if {path.name for path in directory.iterdir()} != set(files):
        raise ValueError("Terrain directory does not match the manifest")
    for name, (digest, size) in files.items():
        path = directory / name
        if path.is_symlink() or not path.is_file() or path.stat().st_size != size:
            raise ValueError("Terrain file type or size mismatch")
        with path.open("rb") as handle:
            if hashlib.file_digest(handle, "sha256").hexdigest() != digest:
                raise ValueError("Terrain file checksum mismatch")
