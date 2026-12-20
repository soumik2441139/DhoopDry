# Drying Advisor release candidate

The Advisor is optional. The scientific comparison returns first. An opted-in call to `POST /api/v1/compare?include_advisor=true` can return an opaque 15-minute `advisor_reference`. The caller keeps this capability in memory and sends it in the JSON body of `POST /api/v1/advisor`. With the feature disabled or if writing the snapshot fails, the comparison remains available. The separate request returns the original comparison, reasons, recommendations, warnings, uncertainty and a generation-source label. See [OpenAPI v1](../contracts/v1/openapi.yaml).

```mermaid
flowchart LR
    A["Stitch web and Capacitor"] --> B["API Gateway"]
    B --> C["FastAPI on Lambda"]
    C --> D["Open-Meteo and pvlib suitability engine"]
    C --> E["DynamoDB evidence, leases and counters"]
    E --> F["Amazon Bedrock Converse, after approval"]
    F --> G["Validate reason IDs and render server facts"]
    E --> G
    G --> A
```

## Grounding and privacy

The server keeps the authoritative comparison and a small evidence snapshot. Each spot has a numeric ordinal, baseline score, geometry classification, horizon coverage, sky-view factor and at most one sample from the recommended window. The snapshot includes the forecast source, retrieval time and UTC validity range. User-supplied horizon profiles without server provenance are treated as user configuration. SkyScan saved profiles represent user-reviewed estimates. AWS receives only a compact structured prompt containing facts, a finite topic and optional fabric/load preferences. Raw questions, spot names and IDs, precise coordinates, camera data and personal identifiers stay out of the prompt. Free-form questions select a supported topic. A different deadline or analysis window requires recalculation in the existing planner.

The response from Converse is limited to JSON containing an ordered list of up to four known reason IDs. The backend renders all prose and numerical statements, preserves the same spot and window, and retains tie/no-window results. Unsupported references and unexpected response fields trigger the deterministic fallback. English is the initial language. Fabric suggestions are qualitative. There is no persistent conversation history.

## Limits and failure handling

The public API uses its existing API Gateway throttle. The weather DynamoDB table holds separate `advisor:` keys. Conditional writes deduplicate work. The key includes the analysis capability, compact prompt contents, provider scope and prompt version. Successes are reused inside that analysis only. Conditional counters reserve at most six paid attempts per reference, twelve per UTC minute and 300 per UTC day. Four conditional leases cap simultaneous admitted requests during their 30-second lifetime, which exceeds the 25-second Lambda timeout. Reservations are charged before inference, so a failed attempt can consume a slot in the quota. Bedrock uses a two-second connect timeout, seven-second read timeout, a single attempt and a 160-token output cap. The prompt payload is limited to 12 KiB. DynamoDB failure before admission cannot lead to inference. Snapshot reads that fail return a structured 503. CloudWatch logs request source, cache status, rejection, quotas, latency and usage. Cost estimates are logged when pricing is set. AWS budget alerts provide monitoring. The conditional counters enforce the application limit.

The capability is an anonymous bearer credential and should stay out of URLs, analytics and exports. DynamoDB reads enforce expiry immediately. Background TTL cleanup and point-in-time backups follow AWS retention behavior, so storage contains only the minimized snapshot. Bedrock model invocation logging with request bodies should remain off for this workflow.

## Model and estimated cost

The account catalog in Mumbai listed `apac.amazon.nova-micro-v1:0` as ACTIVE. Nova Micro fits the short text selection task and is cheaper than Nova Lite at the verified AWS Price List Mumbai rates. AWS lists Converse support and no native structured output for Nova Micro. Haiku 4.5 and 5.5 India-only profiles were also listed. Evaluate those only if India-only processing is required or Nova Micro fails the approved quality check. Account listing establishes availability, while actual invocation permission and quality require a live smoke. [Nova Micro model card](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-nova-micro.html) · [AWS Price List](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/price-changes.html)

Run on Mumbai's Bedrock API only after approval for geographic routing across Mumbai, Sydney, Tokyo, Seoul, Singapore and Osaka. The configured profile and its exact foundation-model destination ARNs are the only IAM resources granted `bedrock:InvokeModel`. Review the current destination list and applicable Region policies before enabling it. [Geographic cross-Region inference](https://docs.aws.amazon.com/bedrock/latest/userguide/geographic-cross-region-inference.html)

Mumbai on-demand Nova Micro rates from AWS Price List on December 20, 2026 were USD 0.041 per million input tokens and USD 0.164 per million output tokens. Nova Lite was USD 0.071 and USD 0.284. At 1,000 input tokens and the full 160-token output allowance per uncached Nova Micro call:

| Paid calls | Input tokens | Output tokens | Estimated Bedrock USD |
| ---: | ---: | ---: | ---: |
| 100 | 100,000 | 16,000 | 0.00672 |
| 1,000 | 1,000,000 | 160,000 | 0.06724 |
| 10,000 | 10,000,000 | 1,600,000 | 0.67240 |

Input tokens are a planning assumption prior to live token usage evidence. These rates exclude API Gateway, Lambda, DynamoDB and logs. The daily cap of 300 paid attempts gives roughly USD 0.0202/day at the assumed usage. Billing can differ with prompt sizes and provider rates.

## Enable and verify after approval

Keep the feature off by default. Run local tests using provider doubles. To enable deterministic mode after review, set `DHOOPDRY_ENABLE_ADVISOR=true` without a profile. To prepare Bedrock configuration and inspect the candidate CloudFormation without changing AWS:

```powershell
$env:CDK_DEFAULT_ACCOUNT = '379795357351'
$env:DHOOPDRY_AWS_REGION = 'ap-south-1'
$env:DHOOPDRY_ENABLE_ADVISOR = 'true'
$env:DHOOPDRY_ALLOWED_ORIGINS = 'https://staging.dqfbmvkz2zy41.amplifyapp.com'
$profile = aws bedrock get-inference-profile --region ap-south-1 --inference-profile-identifier apac.amazon.nova-micro-v1:0 --output json | ConvertFrom-Json
$env:DHOOPDRY_BEDROCK_PROFILE_ARN = $profile.inferenceProfileArn
$env:DHOOPDRY_BEDROCK_DESTINATION_ARNS = $profile.models.modelArn -join ','
$env:AI_INPUT_USD_PER_MILLION = '0.041'
$env:AI_OUTPUT_USD_PER_MILLION = '0.164'
Push-Location infrastructure
npm ci
npx cdk synth --strict --no-lookups
npx cdk diff --no-change-set DhoopDryCore
Pop-Location
```

Apply only the approved change through the [deployment and role migration runbook](DEPLOYMENT.md). Preserve the current resolved ECR digest and Lambda configuration, including permitted origins and table names, and retain the Amplify rollback archive. With the exact approved image, run one paid smoke from the repository root. It requires a successful live scientific comparison and a genuine `bedrock` response to pass.

```powershell
$env:BACKEND_URL = 'https://1lvgpjwoe9.execute-api.ap-south-1.amazonaws.com/staging'
$env:DHOOPDRY_APPROVED_BEDROCK_SMOKE = 'true'
python scripts/smoke_advisor.py
Remove-Item Env:DHOOPDRY_APPROVED_BEDROCK_SMOKE
```

Disable Advisor using the approved deployment configuration with `DHOOPDRY_ENABLE_ADVISOR=false`. Confirm the Advisor returns 503 and the planner still returns a scientific comparison. An image rollback alone does not revert IAM, Lambda environment or Amplify assets. Use the preserved configuration and reviewed stack update to revert those changes. Validate the public site and API before publishing Android.
