# Mumbai staging deployment

Use Python 3.12 on Linux amd64 with the pinned Lambda base image and `backend/requirements.lock`. Rasterio supplies its bundled GDAL runtime. The container uses `/tmp` for local SQLite and DynamoDB in deployed mode. The CDK bootstrap repository publishes the image asset. Check its scan configuration and lifecycle policy in the approved account before release. Do not delete or reconfigure a shared bootstrap repository without reviewing other workloads that use it. [AWS container assets](https://docs.aws.amazon.com/cdk/v2/guide/build-containers.html)

Run local checks from the repository root:

```powershell
docker build --platform linux/amd64 --provenance=false -t dhoopdry-lambda:staging backend
docker run --rm -d --name dhoopdry-rie --read-only --tmpfs /tmp -p 127.0.0.1:9000:8080 dhoopdry-lambda:staging
$env:SMOKE_LIVE_WEATHER = 'true'
python scripts/smoke_lambda.py
docker stop dhoopdry-rie
```

Soumik needs to restore an authorized AWS CLI profile. For IAM Identity Center, use the organization's start URL and approved account/role with `aws configure sso --profile dhoopdry-staging` then `aws sso login --profile dhoopdry-staging`. Confirm the resulting account ID before setting it below. The CI alternative uses a GitHub staging environment with an approved OIDC role, `DHOOPDRY_AWS_ACCOUNT`, and any browser origins in `DHOOPDRY_ALLOWED_ORIGINS`.

```powershell
$env:AWS_PROFILE = 'dhoopdry-staging'
$env:DHOOPDRY_AWS_REGION = 'ap-south-1'
$env:BUILDX_NO_DEFAULT_ATTESTATIONS = '1'
$expectedAccount = '<approved-account-id>'
$actualAccount = aws sts get-caller-identity --profile $env:AWS_PROFILE --query Account --output text
if ($LASTEXITCODE -or $actualAccount -ne $expectedAccount) { throw 'AWS account verification failed' }
Set-Location infrastructure
npm ci
npm run typecheck
npx cdk synth --strict --profile $env:AWS_PROFILE
npx cdk diff DhoopDryCore --profile $env:AWS_PROFILE
```

After explicit staging and budget approval, bootstrap if the account and region are uninitialized using `npx cdk bootstrap "aws://$expectedAccount/ap-south-1" --profile $env:AWS_PROFILE`. Deploy with `npx cdk deploy DhoopDryCore --profile $env:AWS_PROFILE --require-approval broadening`. Run `scripts/smoke_backend.py` from the root with `BACKEND_URL` set to the `ApiUrl` output. Queue and forecast refresh are opt-in using `DHOOPDRY_ENABLE_JOBS=true` and `DHOOPDRY_ENABLE_FORECAST_REFRESH=true` at synthesis. The latter refreshes only a 24-hour forecast for the Bhubaneswar demo point every 15 minutes.

For Amplify staging, use a manual static deployment of a reviewed integration build. Set `VITE_BACKEND_URL` to the API URL and `VITE_DEV_FIXTURE_MODE=false`, run `npm ci` and `npm run build` in `frontend`, and zip the **contents** of `dist`. Publish the zip to the approved Amplify staging app, use its HTTPS URL as the exact API origin, and configure the SPA rewrite to `/index.html`. Keep Sagnik's code on his branch until a reviewed integration and acceptance run.

For a planned stack removal, review the diff and the retained S3 data, profile and weather tables, and bootstrap ECR assets. `npx cdk destroy DhoopDryCore --profile $env:AWS_PROFILE` requires separate cleanup authorization. [Cost estimate](AWS_COST_ESTIMATE.md)
