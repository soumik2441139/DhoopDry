# Mumbai staging deployment

December 20 release check: AWS reports Amplify staging job `4` succeeded at 13:20 IST and Lambda is active on `sha256:b35546fa6df451d9acf609087533546244b8fcc33fb19c10f78097e9d4608451`, updated at 13:15 IST. Both public URLs returned HTTP 200. The deployed OpenAPI advertises `/api/v1/compare` and `/api/v1/horizon/evidence`. Direct Delhi probes returned `503 missing_geometry` for automatic terrain and buildings because neither catalog is configured. Amplify did not report a source commit for its manual job. ECR reports a completed scan with no findings for the active digest. The bundled native dependencies still need separate review. Historical rollout details follow.

The hosted Chromium smoke at 360 px obtained live 24-hour comparison results in Delhi and Bhubaneswar. The map panel showed its coordinate fallback and sent no tile requests. The served map module lacked the Amazon Location style URL. An authorized rebuild can restore the configured style and restricted browser key using the hosting steps below. Verify a real map tile on the hosted origin before including map picking in a recording.

Score fix `dfa8de2` is live on `DhoopDryCore` and Amplify app `dqfbmvkz2zy41`, branch `staging`, job `3`. The Lambda image digest is `sha256:1d4ede00e7bde52d54681e7ccac39541e0051b4b67ffc3af180492828477714b`. CloudFormation updated the Lambda code and ECR Basic reported zero OS findings. The live planner passed at 360 px in Delhi and Bhubaneswar with Open-Meteo data, a real Mumbai map tile, and a persisted SkyScan profile. Amplify origin CORS returned 200 and an unrelated origin returned 400. One CloudWatch report recorded a 4.09-second cold initialization. See [score assumptions and results](DRYING_SCORE.md).

The public frontend is [Amplify staging](https://staging.dqfbmvkz2zy41.amplifyapp.com). Amplify job 2 published integration commit `253a755` with Sagnik's `913014f` head. The [backend health endpoint](https://1lvgpjwoe9.execute-api.ap-south-1.amazonaws.com/staging/health) belongs to the API base `https://1lvgpjwoe9.execute-api.ap-south-1.amazonaws.com/staging`. Preserve `/staging` in the frontend build. Prior backend source was integration commit `a2f05c9` and its Lambda resolved digest was `sha256:093478a2edfd7036c9568b8258144688812b1a5a72cdbdc00d9a7d0f400cb663`. The regional shared quota remains 10 Lambda executions. API Gateway keeps its rate and burst settings of 2 and 4. [AWS concurrency rules](https://docs.aws.amazon.com/lambda/latest/dg/configuration-concurrency.html)

Use Python 3.12 on Linux amd64 with the pinned Lambda base image and `backend/requirements.lock`. Rasterio supplies its bundled GDAL runtime. The container uses `/tmp` for local SQLite and DynamoDB in deployed mode. The CDK bootstrap repository publishes the image asset. Check its scan configuration and lifecycle policy in the approved account before release. Do not delete or reconfigure a shared bootstrap repository without reviewing other workloads that use it. [AWS container assets](https://docs.aws.amazon.com/cdk/v2/guide/build-containers.html)

Run local checks from the repository root:

```powershell
docker build --platform linux/amd64 --provenance=false -t dhoopdry-lambda:staging backend
docker run --rm -d --name dhoopdry-rie --read-only --tmpfs /tmp -p 127.0.0.1:9000:8080 dhoopdry-lambda:staging
$env:SMOKE_LIVE_WEATHER = 'true'
python scripts/smoke_lambda.py
docker stop dhoopdry-rie
```

The local `default` AWS CLI profile reported account `379795357351`. Confirm that account before creating resources. Use the profile with authorized access. For an IAM Identity Center profile, configure and authenticate it with `aws configure sso --profile dhoopdry-staging` and `aws sso login --profile dhoopdry-staging`. The CI route uses the staging environment, an approved OIDC role, `DHOOPDRY_AWS_ACCOUNT` and `DHOOPDRY_ALLOWED_ORIGINS`.

```powershell
$env:AWS_PROFILE = 'default'
$env:DHOOPDRY_AWS_REGION = 'ap-south-1'
$env:BUILDX_NO_DEFAULT_ATTESTATIONS = '1'
$expectedAccount = '379795357351'
$actualAccount = aws sts get-caller-identity --profile $env:AWS_PROFILE --query Account --output text
if ($LASTEXITCODE -or $actualAccount -ne $expectedAccount) { throw 'AWS account verification failed' }
Set-Location infrastructure
npm ci
npm run typecheck
npx cdk synth --strict --profile $env:AWS_PROFILE
npx cdk diff DhoopDryCore --profile $env:AWS_PROFILE
```

For a new approved target, run `npx cdk bootstrap "aws://$expectedAccount/ap-south-1" --profile $env:AWS_PROFILE` if the region is uninitialized. Deploy with `npx cdk deploy DhoopDryCore --profile $env:AWS_PROFILE --require-approval broadening`. Run `python scripts/smoke_backend.py` from the root with `BACKEND_URL` set to the `ApiUrl` output. Set `SMOKE_LIVE_ANALYSIS=true` to verify live forecast, cache reuse and a disposable SkyScan profile. Queue and forecast refresh are opt-in using `DHOOPDRY_ENABLE_JOBS=true` and `DHOOPDRY_ENABLE_FORECAST_REFRESH=true` at synthesis. The schedule refreshes one 24-hour forecast for the Bhubaneswar demo point every 15 minutes.

For a reviewed update to Amplify staging, set `VITE_BACKEND_URL` to the API base and `VITE_DEV_FIXTURE_MODE=false`. Set `VITE_MAP_STYLE_URL=https://maps.geo.ap-south-1.amazonaws.com/v2/styles/Standard/descriptor` and supply `VITE_AMAZON_LOCATION_API_KEY` from the restricted browser key at build time. Run `npm ci` and `npm run build:staging` in `frontend`. From the root, run `python scripts/publish_amplify.py --app-id dqfbmvkz2zy41 --account 379795357351` with approved credentials. The script checks the production bundle, sets the SPA rewrite, and uploads the contents of `dist`. When publishing, keep the backend origin allowlist on the exact staging hostname.

The Maps key permits only `geo-maps:GetTile` on the Mumbai default provider and referrers from the exact staging site. Its current expiry is December 26, 2026 at 19:36 UTC. Rotate it and rebuild before expiry if the demo remains online. The approved additional monthly planning allowance for static hosting and map requests is USD 5. [Amplify manual deployments](https://docs.aws.amazon.com/amplify/hosting/userguide/manual-deploys.html) · [Amazon Location pricing](https://aws.amazon.com/location/pricing/)

For a planned stack removal, review the diff and the retained S3 data, profile and weather tables, and bootstrap ECR assets. `npx cdk destroy DhoopDryCore --profile $env:AWS_PROFILE` requires separate cleanup authorization. [Cost estimate](AWS_COST_ESTIMATE.md)

## Next approved hosting release

1. Verify account `379795357351`, region `ap-south-1`, stack `DhoopDryCore` and existing Amplify app `dqfbmvkz2zy41`. The existing app is a manual deployment without a Git repository attached. Connecting Git or changing automatic deployment settings needs approval before it can publish a pushed commit.
2. Use the reviewed integration revision. For an approved Git build, [`amplify.yml`](../amplify.yml) uses Node 22, a root build path, frontend dependencies and `frontend/dist` as the output. Configure `AMPLIFY_MONOREPO_APP_ROOT=frontend`. The manual staging build can run the same npm and artifact validation commands without connecting Git. [Amplify monorepo settings](https://docs.aws.amazon.com/amplify/hosting/userguide/monorepo-configuration.html)
3. Set `VITE_BACKEND_URL=https://1lvgpjwoe9.execute-api.ap-south-1.amazonaws.com/staging` and `VITE_DEV_FIXTURE_MODE=false`. If map access is included, provide the Mumbai style descriptor and an unexpired referrer-restricted Maps key in the build environment. Vite embeds its exposed variables in the static bundle. Keep IAM credentials out of those variables and preserve the SPA rewrite.
4. Set `DHOOPDRY_ALLOWED_ORIGINS=https://staging.dqfbmvkz2zy41.amplifyapp.com` in the backend deployment environment. If every required origin is already allowed, a frontend release alone needs no backend CORS update. For a different host, verify its actual HTTPS origin before authorizing the reviewed backend change. Keep optional jobs and refresh disabled.
5. Run `npm --prefix frontend run build:staging` and `python scripts/publish_amplify.py --check-only`. Verify the production URL and fixture-free output before approving publication. After an authorized deployment, verify both city flows, Maps tiles, SkyScan, mobile layout, HTTPS deep links, and CORS for the approved and an unlisted origin. Record the frontend job and commit in the tracker.

## Local terrain release rehearsal

The science candidate reuses the verified terrain catalog. Exercise AutoShadow locally with an operator-staged read-only building catalog and `DHOOPDRY_BUILDING_CATALOG` pointing to its absolute path. The default image and stack provision no runtime building-data loader. Before an approved release, review the bounded source snapshot, license and proposed asset placement. The candidate frontend calls `/api/v1/compare`. Approve and smoke-test that backend response before publishing the matching frontend. The [science rehearsal](handoff/AUTOSHADOW_BACKEND_HANDOFF.md#local-science-rehearsal) describes a local demo that needs no AWS changes.

The standard Lambda target contains the provider code and leaves terrain disabled. The optional `terrain` target validates and includes the two public tiles, totaling 89,393,291 bytes, in a read-only image layer. It validates the manifest revision, checks all tile sizes and SHA-256 hashes at build and first use, and opens local files only. Catalog size is capped at 128 MiB. No runtime S3 access or new IAM grant is required. The image uses Rasterio 1.5.2, GDAL 3.12.2 and PROJ 9.8.1. The existing Lambda has 1024 MB RAM, 512 MB temporary storage and a 25-second invocation timeout. The packaged catalog does not use temporary storage. GDAL initializes lazily, with at most one active terrain read per process and a bounded ray count. Measure cold Lambda initialization and sustained work before enabling terrain remotely. [Lambda image requirements](https://docs.aws.amazon.com/lambda/latest/dg/images-create.html)

From the repository root, run the following in PowerShell. The verified catalog is staged in the ignored `backend/terrain-assets` directory.

```powershell
$lines = python scripts/stage_terrain_demo.py --for-image
if ($LASTEXITCODE -ne 0) { throw 'Terrain catalog validation failed' }
$manifest = ($lines | Select-String '^DHOOPDRY_TERRAIN_MANIFEST_SHA256=').Line.Split('=')[1]
docker build --platform linux/amd64 --provenance=false --target terrain `
  --build-arg "TERRAIN_MANIFEST_SHA256=$manifest" -t dhoopdry-lambda:terrain-phase4 backend
if ($LASTEXITCODE -ne 0) { throw 'Terrain image build failed' }
$root = (Get-Location).Path
docker run --rm --read-only --tmpfs /tmp:size=64m --memory=1g --entrypoint python `
  -e PYTHONPATH=/var/task -e SMOKE_TERRAIN_REAL_WEATHER=true `
  --mount "type=bind,source=$root,target=/repo,readonly" `
  dhoopdry-lambda:terrain-phase4 /repo/scripts/smoke_terrain.py
```

This demo fetches 48 hours of current Open-Meteo weather at the two manifest locations. Each request uses the provider's 900 m DSM horizon, a 30° azimuth step and a hypothetical 2 m offset above the sampled surface. No historical or field score is promised. An uncovered point returns `503 missing_geometry`. See the [dataset licence](https://registry.opendata.aws/copernicus-dem/) and [provider integration instructions](GEOSPATIAL_PROVIDER_CONTRACT.md).

The default CDK asset is the standard image. To prepare the terrain image locally, keep the staged catalog and set `DHOOPDRY_ENABLE_TERRAIN=true` and `DHOOPDRY_TERRAIN_MANIFEST_SHA256=$manifest` before running `npx cdk synth --strict --no-lookups` in `infrastructure`. The existing Lambda runtime role, storage, and concurrency configuration are the same. After Soumik confirms the deployment identity and target, use the existing CDK app to prepare a change set, or the scoped CloudFormation path in the [security migration plan](security/CDK_REMEDIATION_PLAN.md) once that migration is approved. Keep the exact staging origin and optional jobs disabled:

```powershell
$env:DHOOPDRY_ALLOWED_ORIGINS = 'https://staging.dqfbmvkz2zy41.amplifyapp.com'
$env:DHOOPDRY_ENABLE_JOBS = 'false'
$env:DHOOPDRY_ENABLE_FORECAST_REFRESH = 'false'
$env:BUILDX_NO_DEFAULT_ATTESTATIONS = '1'
Push-Location infrastructure
npx cdk deploy DhoopDryCore --method prepare-change-set --change-set-name dhoopdry-reviewed-release --require-approval broadening
Pop-Location
aws cloudformation describe-change-set --region ap-south-1 --stack-name DhoopDryCore --change-set-name dhoopdry-reviewed-release
```

That preparation publishes a candidate asset, so it also requires approval. Scan the ECR digest and review the change set before a separately approved `aws cloudformation execute-change-set --region ap-south-1 --stack-name DhoopDryCore --change-set-name <approved-change-set-arn>`. Wait for completion, verify the digest, and run the backend, hosted and terrain smoke checks. To disable terrain, use the verified previous digest or release the standard target through the same review. This delivery path needs no S3 loader. Expanding beyond the small packaged catalog would require separate design and approval.
