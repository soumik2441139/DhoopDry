"""Stage and verify two public Copernicus demo tiles in the ignored local cache."""

import hashlib
import json
import re
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = ROOT / "fixtures" / "terrain_demo_manifest.json"
DIRECTORY = ROOT / ".cache" / "dhoopdry-terrain" / "tiles"
SOURCE = "https://copernicus-dem-30m.s3.amazonaws.com/"


def verify(path, tile):
    with path.open("rb") as handle:
        digest = hashlib.file_digest(handle, "sha256").hexdigest()
    if path.stat().st_size != tile["bytes"] or digest != tile["sha256"]:
        raise ValueError(f"Size or checksum mismatch for {tile['stem']}")


def main():
    manifest = json.loads(MANIFEST.read_bytes())
    DIRECTORY.mkdir(parents=True, exist_ok=True)
    for tile in manifest["tiles"]:
        stem = tile["stem"]
        if not re.fullmatch(r"Copernicus_DSM_COG_10_[NS]\d{2}_00_[EW]\d{3}_00_DEM", stem):
            raise ValueError("Invalid Copernicus tile name")
        path = DIRECTORY / f"{stem}.tif"
        if not path.exists():
            with NamedTemporaryFile(dir=DIRECTORY, delete=False) as temp:
                staged = Path(temp.name)
                try:
                    with urlopen(f"{SOURCE}{stem}/{path.name}", timeout=30) as response:
                        remaining = tile["bytes"]
                        while remaining and (chunk := response.read(min(remaining, 1024 * 1024))):
                            temp.write(chunk)
                            remaining -= len(chunk)
                        if remaining or response.read(1):
                            raise ValueError(f"Unexpected download size for {stem}")
                    temp.close()
                    verify(staged, tile)
                    staged.replace(path)
                finally:
                    temp.close()
                    staged.unlink(missing_ok=True)
        verify(path, tile)
        print(f"Verified {path.name}")
    canonical = json.dumps(manifest, sort_keys=True, separators=(",", ":")).encode()
    print(f"DHOOPDRY_TERRAIN_MANIFEST_SHA256={hashlib.sha256(canonical).hexdigest()}")


if __name__ == "__main__":
    main()
