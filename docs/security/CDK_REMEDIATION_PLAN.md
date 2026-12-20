# DhoopDry CDK security remediation

Status: local approval package. Account `379795357351`, region `ap-south-1`. The running `DhoopDryCore` stack uses the original CDK CloudFormation service role with `AdministratorAccess`. Its deployment role can pass that role and mutate CloudFormation stacks outside DhoopDry. While the administrator service role is bound to DhoopDry, permission to operate the stack can convey use of that role even without a new PassRole check. [CloudFormation service roles](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/using-iam-servicerole.html)

December 20 read-only recheck: the stack was `UPDATE_COMPLETE` and still bound to the original bootstrap execution role. IAM listed `AdministratorAccess` on that role and directly attached to both existing users named below. The candidate science branch makes no infrastructure source changes. Strict local CDK synthesis succeeded. The reviewed policy documents and rollback procedure remain the approval package.

## Proposed roles and responsibilities

| Role | Exact ARN | Access |
|---|---|---|
| Routine deployment | `arn:aws:iam::379795357351:role/DhoopDryCoreDeployment-ap-south-1` | MFA session for Soumik. Reviews and uses change sets on the existing stack. Accepts reviewed templates published separately |
| CloudFormation execution | `arn:aws:iam::379795357351:role/DhoopDryCoreCloudFormationExecution-ap-south-1` | CloudFormation service principal only. Updates existing resources within the limits below |

Keep the routine role's maximum session duration at one hour. Proposed trust policies are below, in deployment and execution order. The deployment role trust requires MFA at session establishment. The subsequent role session carries temporary credentials and can be used until it expires. Use the documented CloudFormation service-only trust for the execution role. Restrict access through PassRole, stack bindings, and the role's permissions. A service trust alone does not limit use to a particular stack. Verify any additional trust condition against actual CloudFormation request context before applying it. [AWS MFA trust](https://docs.aws.amazon.com/IAM/latest/UserGuide/id_credentials_mfa_configure-api-require.html) · [CloudFormation service trust](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/using-iam-servicerole.html)

```json
{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"AWS":"arn:aws:iam::379795357351:user/soumikaws"},"Action":"sts:AssumeRole","Condition":{"Bool":{"aws:MultiFactorAuthPresent":"true"}}}]}
```

```json
{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"cloudformation.amazonaws.com"},"Action":"sts:AssumeRole"}]}
```

| Operation | Operator and controls |
|---|---|
| Routine staging update | Soumik assumes the deployment role with MFA. The role can create and execute change sets on the exact existing stack ARN, using the dedicated service role and the approved regional S3 template prefix. It cannot publish release artifacts |
| Asset publication | Separate approved operator checks the source commit, template SHA-256, unique S3 object key, ECR digest and scan. This grants no routine access to bootstrap deploy or publisher roles. Reuse existing assets during cutover |
| IAM edits and service role migration | Soumik's separately verified recovery administrator for work approved in the security change. Review new role trust and policy versions, and remove any temporary permissions after cutover |
| Stack deletion and protection changes | Separate approval and operator session. Enable termination protection after verification. Stack deletion is outside the migration |
| Bootstrap maintenance | Separate approval. Inventory the consumers of the shared S3 and ECR assets before any change, including other regions and projects. ECR currently has both Lambda and EMR Serverless retrieval statements |
| Emergency rollback | Separate MFA operator session. Scope temporary rollback permissions to the exact stack and selected service role. Recovery approval may name the previous role only for the migration window |

### Existing IAM users

`soumikaws` has a console login, one registered MFA device and no CLI access keys at inspection. Verify a fresh MFA console login, role switch and read-only signed request in that role. If the selected console-backed CLI session cannot satisfy MFA trust, stop and verify an approved temporary credential flow before removing existing access. Grant scoped `sts:AssumeRole` for the new deployment role and remove administrative and unrelated grants from this daily identity only after an independent recovery login works. Inventory the existing billing and other grants before separately approving their removal.

`awscli` keeps its current key and permissions during preparation and migration. Inventory active dependencies and last use before deciding how to restrict it. After the cutover and recovery check, get separate approval to replace its standing administrator policy, or retire the identity if unused. Key disablement and deletion are separately approved actions. Confirm the account owner has an independently tested MFA recovery path before any legacy privilege change.

## Permissions grounded in the deployed stack

[Deployment policy](DEPLOYMENT_ROLE_POLICY.json) and [execution policy](EXECUTION_ROLE_POLICY.json) are the candidate identity policies. The deployment policy binds change-set creation to the existing stack ID, the new execution-role ARN, the exact regional artifact prefix and the `dhoopdry-release-*` namespace. Only use that namespace for reviewed releases. The routine role can execute any authorized change set in that namespace, even one created by a different principal. Quarantine old change sets and verify creator, template, role, name and change set ARN before execution. The import-type condition is defense in depth. Also verify `ChangeSetType=UPDATE`, and omit automatic imports, macros and nested stacks in review. CloudFormation applies the role condition at creation. Execution has no `cloudformation:RoleArn` condition key. [CloudFormation authorization reference](https://docs.aws.amazon.com/service-authorization/latest/reference/list_cloudformation.html)

| Existing resource | Proposed permissions and boundary |
|---|---|
| Lambda `DhoopDryCore-ApiFunctionCE271BD4-h9DGLUXYTeuF` | Read, update code and configuration, manage invocation statements on this function. New statements require the API Gateway service principal. Review the exact stage and source ARN in the template, since Lambda's condition key limits the principal and does not enforce that API Gateway source |
| API Gateway `1lvgpjwoe9` | Read this API and the regional account configuration. Update the existing two integrations and staging stage, create deployments and remove deployment snapshots. Regional logging-account writes, new routes, API creation and stage deletion require separate review. Review stage patches for rate 2 and burst 4 |
| The two DhoopDry S3 buckets and DynamoDB tables | Read resource configuration on exact ARNs. Object and item reads/writes remain with the appropriate runtime principal. Creation, replacement, deletion, table settings and bucket policies remain outside routine scope |
| CloudWatch | Read log group metadata and manage the existing dashboard. No log stream or event contents are needed by the execution role |
| Bootstrap version and assets | Read version parameter `/cdk-bootstrap/hnb659fds/version`, retrieve reviewed templates under `dhoopdry/releases/`, and read the one current ECR repository. The S3 KMS key permission is decrypt-only, through regional S3 and the exact object prefix. The role cannot publish, change repository policy, or change KMS policy |
| Stack-owned IAM roles | Read the two existing roles. Pass only the existing Lambda runtime role to Lambda. The stack currently needs zero IAM creation or policy writes for this migration or routine release. Changes to either runtime role, including passing the regional API logging role for an account update, require an independently reviewed security change |

Where inspected API actions have no resource-level authorization, the execution policy uses `Resource: "*"` and `aws:RequestedRegion=ap-south-1` for `lambda:GetAccountSettings`, `logs:DescribeLogGroups` and `logs:DescribeResourcePolicies`. API Gateway management ARNs omit the account field by AWS definition. Permissions that registered the original stack resources appear in historical CloudTrail, including role creation, S3 policy writes and DynamoDB creation. These are initial provisioning permissions and are intentionally excluded here. If provisioning is later required, precreate and review exact roles separately or require a reviewed boundary on any stack-created role, scope the name/path and managed attachments, and keep boundary edits and arbitrary inline policy administration outside release permissions. [API Gateway IAM resources](https://docs.aws.amazon.com/service-authorization/latest/reference/list_apigateway.html) · [CloudWatch Logs IAM resources](https://docs.aws.amazon.com/service-authorization/latest/reference/list_logs.html)

Code and configuration updates still confer control over what runs with the function's runtime permissions. Treat artifact approval and digest verification as part of IAM security. The same repository contains images for other consumers, and the ECR read policy is repository-level. Shared assets, AWS-managed KMS authorization through S3, CloudFormation provider/pre-deployment check behavior, and the full rollback path still require controlled AWS verification.

## CDK and verification

Keep bootstrap qualifier `hnb659fds`, version parameter, stack names, logical IDs, and asset locations. The existing `cdk deploy` and GitHub deploy workflow use the default bootstrap identities. Keep that deployment path paused during migration. The controlled routine path is offline CDK synthesis, reviewed publication, and a named CloudFormation change set with explicit `--role-arn`. A future CDK deployment can use `DefaultStackSynthesizer` role overrides for the deployment and CloudFormation roles, but publisher trust, client API calls and fallback credentials need separate review and smoke validation. Do not ship the existing workflow with the assumption that a stack template edit changed its roles. [CDK synthesizer role settings](https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.DefaultStackSynthesizerProps.html)

From the repository root, use PowerShell with authorized AWS read permissions:

```powershell
$env:CDK_DEFAULT_ACCOUNT = '379795357351'
$env:DHOOPDRY_AWS_REGION = 'ap-south-1'
$env:DHOOPDRY_ALLOWED_ORIGINS = 'https://staging.dqfbmvkz2zy41.amplifyapp.com'
$env:DHOOPDRY_ENABLE_JOBS = 'false'
$env:DHOOPDRY_ENABLE_FORECAST_REFRESH = 'false'
Push-Location infrastructure
npm run typecheck
npx cdk synth --strict --no-lookups --output cdk.out
Pop-Location
python scripts/verify_cdk_remediation.py
```

The verifier uses IAM Access Analyzer policy validation, IAM custom simulation for allowed and denied cases, CloudFormation `ValidateTemplate` and a deployed-resource comparison. It neither assumes the proposed roles nor creates a change set. Simulation does not exercise trust, service-linked behavior, KMS key policy, service dependencies, or real rollback.

Preparation results: infrastructure typecheck and strict no-lookup synthesis passed. Access Analyzer reported zero findings for both policies. IAM custom simulation passed 19 deployment and 22 execution cases. The denied cases included the legacy role, other stack, off-prefix template, bypassed validation, destructive operations, wrong PassRole recipient and out-of-scope KMS context. CloudFormation template validation returned `CAPABILITY_IAM`. All 24 synthesized resource definitions matched the deployed template, including the same Lambda image reference. The current execution binding and the running image digest were read directly from AWS.

## Approval

Soumik must explicitly approve **Phase A** for account `379795357351` and region `ap-south-1`: create the two named roles with reviewed policies and trusts, authorize a temporary MFA migration operator, and prepare a single restricted change set for the existing stack. Review the resulting change set before authorizing its exact ARN for execution. Phase A excludes access-key changes, old administrator role restriction, bootstrap asset or stack changes, and removal of user grants. After live verification and recovery validation, approve **Phase B** separately with the exact legacy IAM restrictions and affected identities. See the [migration and rollback runbook](MIGRATION_ROLLBACK.md).
