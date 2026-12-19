"""Publish a reviewed Vite build to the approved Amplify staging app."""
import argparse
import tempfile
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

import boto3
import httpx

ROOT = Path(__file__).resolve().parents[1]
REGION = "ap-south-1"
API = b"https://1lvgpjwoe9.execute-api.ap-south-1.amazonaws.com/staging"
FIXTURE_MARKERS = (b"synthetic development data", b"synthetic-fixture", b"analysis_success")
SPA_SOURCE = r"</^[^.]+$|\.(?!(css|gif|ico|jpg|js|png|svg|txt|webp|woff2|map|json)$)([^.]+$)/>"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--app-id", required=True)
    parser.add_argument("--account", required=True)
    args = parser.parse_args()
    session = boto3.Session(region_name=REGION)
    if session.client("sts").get_caller_identity()["Account"] != args.account:
        raise SystemExit("AWS account differs from the approved account")
    client = session.client("amplify")
    app = client.get_app(appId=args.app_id)["app"]
    if app["name"] != "dhoopdry-staging":
        raise SystemExit("Expected the dhoopdry-staging application")
    dist = ROOT / "frontend" / "dist"
    scripts = [path.read_bytes() for path in dist.rglob("*.js")]
    if not (dist / "index.html").is_file() or not any(API in item for item in scripts):
        raise SystemExit("Build the production frontend with the approved staging API first")
    if any(marker in item.lower() for marker in FIXTURE_MARKERS for item in scripts):
        raise SystemExit("Synthetic fixture marker found in production JavaScript")
    client.update_app(appId=args.app_id, customRules=[{"source": SPA_SOURCE, "target": "/index.html", "status": "200"}])
    with tempfile.TemporaryDirectory(prefix="dhoopdry-amplify-") as directory:
        archive = Path(directory) / "site.zip"
        with ZipFile(archive, "w", ZIP_DEFLATED) as bundle:
            for path in sorted(dist.rglob("*")):
                if path.is_file():
                    bundle.write(path, path.relative_to(dist))
        deployment = client.create_deployment(appId=args.app_id, branchName="staging")
        try:
            response = httpx.put(deployment["zipUploadUrl"], content=archive.read_bytes(), timeout=60)
        except httpx.HTTPError as exc:
            raise SystemExit(f"Amplify upload failed ({type(exc).__name__})") from None
        if not response.is_success:
            raise SystemExit(f"Amplify upload failed with HTTP {response.status_code}")
        client.start_deployment(appId=args.app_id, branchName="staging", jobId=deployment["jobId"])
    print(f"Amplify job {deployment['jobId']} started at https://staging.{app['defaultDomain']}")


if __name__ == "__main__":
    main()
