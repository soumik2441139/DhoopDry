"""Publish a reviewed Vite build to the approved Amplify staging app."""
import argparse
import tempfile
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parents[1]
REGION = "ap-south-1"
API = b"https://1lvgpjwoe9.execute-api.ap-south-1.amazonaws.com/staging"
FIXTURE_MARKERS = (b"synthetic development data", b"synthetic-fixture")
FIXTURE_FILES = ("analysis_success", "skyscan_profile", "validation_summary")
SPA_SOURCE = r"</^[^.]+$|\.(?!(css|gif|ico|jpg|js|png|svg|txt|webp|woff2|map|json)$)([^.]+$)/>"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--app-id")
    parser.add_argument("--account")
    parser.add_argument("--check-only", action="store_true", help="Validate the build without AWS access")
    args = parser.parse_args()
    dist = ROOT / "frontend" / "dist"
    scripts = list(dist.rglob("*.js"))
    if not (dist / "index.html").is_file():
        raise SystemExit("Build the staging frontend first")
    contents = [path.read_bytes() for path in scripts]
    if not any(b'"' + API + b'"' in item for item in contents):
        raise SystemExit("Expected the exact staging API base, including /staging, in the frontend bundle")
    if any(prefix in path.name.lower() for path in scripts for prefix in FIXTURE_FILES) or any(
        marker in item.lower() for marker in FIXTURE_MARKERS for item in contents
    ):
        raise SystemExit("Synthetic fixture artifact found in the production bundle")
    if args.check_only:
        print("Verified staging API base and fixture-free production bundle")
        return
    if not args.app_id or not args.account:
        parser.error("--app-id and --account are required to publish")

    import boto3
    import httpx

    session = boto3.Session(region_name=REGION)
    if session.client("sts").get_caller_identity()["Account"] != args.account:
        raise SystemExit("AWS account differs from the approved account")
    client = session.client("amplify")
    app = client.get_app(appId=args.app_id)["app"]
    if app["name"] != "dhoopdry-staging":
        raise SystemExit("Expected the dhoopdry-staging application")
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
