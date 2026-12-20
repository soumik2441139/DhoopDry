# DhoopDry execution role migration and rollback

This runbook is for an approved maintenance window, with a verified MFA migration operator and a separately available recovery session. It has not been executed. Use [the approval plan](CDK_REMEDIATION_PLAN.md) for policy scope and approvals.

## 1. Capture the baseline

1. Confirm AWS account `379795357351`, Mumbai and a stable `DhoopDryCore` stack. Pause all operators and CI release workflows for that stack. List outstanding change sets and verify that none in the routine release namespace can execute with the former role. Capture `DescribeStacks`, `GetTemplate` in its Original stage, current stack policy, parameters and CloudFormation resource inventory. Capture `CDKToolkit` inventory for comparison, with no updates to that stack.
2. Store the deployed template and SHA-256 in a restricted location outside Git. Capture resolved Lambda digest, image tag, stage deployment ID, stage method settings, the two bucket names, two DynamoDB table names, protection and retention settings. Verify both current and last known working image digests still exist in the existing ECR repository. If using a template S3 URL later, record the version ID and verify expected owner, encryption and content hash before creating the change set. Keep the Lambda image reference and its resolution unchanged in the migration.
3. Verify staging health, one real forecast analysis, stored SkyScan reference resolution and exact Amplify CORS. Confirm `CDKToolkit` is version 34, both stateful bucket/table pairs have retain policies and the review agrees on their logical IDs. Obtain a separate MFA recovery session and test account access independently. Inspect role use and current CloudFormation bindings across regions before any legacy restriction.

Read-only inspection for this package identified:

| Resource | Baseline |
|---|---|
| Stack ID | `arn:aws:cloudformation:ap-south-1:379795357351:stack/DhoopDryCore/e3d33880-fbe1-11f1-ba51-0affdb2eb3e3` |
| Current execution role | `arn:aws:iam::379795357351:role/cdk-hnb659fds-cfn-exec-role-379795357351-ap-south-1` |
| Retained S3 logical IDs | `CacheBucket41D9D0B0`, `TerrainBucket54B16CAF` |
| Retained DynamoDB logical IDs | `ProfilesTable3B48B4C6`, `WeatherCacheTable11732653` |
| Current Lambda digest | `sha256:1d4ede00e7bde52d54681e7ccac39541e0051b4b67ffc3af180492828477714b` |
| API/stage/deployment | `1lvgpjwoe9` / `staging` / `qq9dr3` |

## 2. Prepare and review the binding change

1. After Phase A approval, create the proposed roles and policies with the security operator. Give the temporary migration session permission on the exact stack for `CreateChangeSet`, `DescribeChangeSet`, `GetTemplate`, `ExecuteChangeSet`, `DeleteChangeSet` and stack/event reads. Restrict its PassRole to the new service role and `cloudformation.amazonaws.com`. Use a reserved migration change-set name distinct from `dhoopdry-release-*`.
2. As a separate recovery control, retain the old role during the window. The recovery session needs exact-stack reads, named recovery change-set creation/execution/deletion, `ContinueUpdateRollback` for `UPDATE_ROLLBACK_FAILED`, and service-conditioned PassRole for the new role and explicitly approved recovery role. In a first migration, the temporary recovery role can be the old service role. Condition the exceptional CloudFormation writes on the recovery role ARN where CloudFormation supports it. Never give this policy to the routine deployment role. Confirm by policy review and simulation that the existing role can still perform recovery during the window. The ordinary rollback path under the new role requires code/configuration restore, ECR reads and Lambda runtime PassRole, plus the existing API integration, deployment and stage operations if changed. S3, DynamoDB and IAM writes must be absent from the candidate diff.
3. Create an existing-stack `UPDATE` change set with explicit `RoleARN` and the previous template. On a role-only difference CloudFormation may return an empty or failed change set. Treat that as no migration. If that happens, use a separately reviewed copy of the deployed template with only a small in-place dashboard title change as an anchor. Retain the same Lambda image, resource IDs, parameter values and capabilities, and inspect the entire candidate versus the deployed template. Do not rely on a CDK template edit, a no-op waiter, or an unreviewed direct `UpdateStack` call to change the binding. [CreateChangeSet RoleARN](https://docs.aws.amazon.com/AWSCloudFormation/latest/APIReference/API_CreateChangeSet.html) · [AWS guidance on empty change sets](https://repost.aws/knowledge-center/cloudformation-change-set-errors)

After approval, preparation with an appropriately scoped MFA profile would use the following commands. Use `--profile` on every command when the migration and recovery sessions are both present:

```bash
REGION=ap-south-1
STACK='arn:aws:cloudformation:ap-south-1:379795357351:stack/DhoopDryCore/e3d33880-fbe1-11f1-ba51-0affdb2eb3e3'
NEXT_ROLE='arn:aws:iam::379795357351:role/DhoopDryCoreCloudFormationExecution-ap-south-1'
CHANGE='dhoopdry-security-role-migration'

aws cloudformation create-change-set --profile dhoopdry-migration --region "$REGION" \
  --stack-name "$STACK" --change-set-name "$CHANGE" --change-set-type UPDATE \
  --role-arn "$NEXT_ROLE" --use-previous-template --capabilities CAPABILITY_IAM \
  --parameters ParameterKey=BootstrapVersion,UsePreviousValue=true
aws cloudformation wait change-set-create-complete --profile dhoopdry-migration --region "$REGION" \
  --stack-name "$STACK" --change-set-name "$CHANGE"
aws cloudformation describe-change-set --profile dhoopdry-migration --region "$REGION" \
  --stack-name "$STACK" --change-set-name "$CHANGE" --include-property-values
```

For the dashboard anchor, replace `--use-previous-template` with `--template-body file://candidate.json` if within the inline API limit, or a separately approved template URL. Keep existing parameters. Record the submitted role ARN in the change record and check the matching CloudTrail creation event. Review every resource change and its property details. Abort if there is a resource add, removal, conditional replacement or replacement, or if anything except the approved dashboard anchor appears. An allowed rollback role in policy cannot compensate for a destructive change set. CloudFormation change-set review cannot predict all service authorization failures. [CloudFormation change sets](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/using-cfn-updating-stacks-changesets.html)

## 3. Execute only after explicit change-set approval

Use `execute-change-set --change-set-name <approved-change-set-arn>` with the migration profile, followed by `wait stack-update-complete`. Allow automatic rollback. Check `DescribeStacks.RoleARN` against the proposed ARN and verify Lambda digest, API stage, table and bucket IDs, stack status and health unchanged. Repeat real analysis, SkyScan and CORS smoke calls. Review CloudFormation events and CloudTrail for service assumptions and unexpected writes. Test the runtime through the public staging URL.

**Replacement risk** is expected to be zero for the approved resource diff, subject to change-set review. The existing Lambda, API and stateful services are outside the change. Rejected changes should leave the stack running. **Estimated user-visible downtime** is zero on the intended path, with a 30-minute observation window for monitoring and recovery. No downtime estimate has been measured. A failure that affects an actual resource update could still interrupt requests.

## 4. Recovery procedure

| Situation | Action |
|---|---|
| Change-set creation fails, it is empty, or the diff is unsafe | Stop. Record reason and current stack role, verify backend health and discard the prepared change set only if authorized. The stack should still have its former binding |
| Automatic rollback in progress | Wait and inspect stack events and CloudTrail. Do not race the rollback with a new update. Confirm service health and role binding afterward |
| `UPDATE_ROLLBACK_FAILED` | Identify the failing operation and reason. With the approved recovery session, call `continue-update-rollback --stack-name <stack-id> --role-arn <approved-recovery-role-arn>`. This can change the persistent role binding. Prefer fixing permissions and retrying before using `ResourcesToSkip`. A skip can leave drift and requires additional approval and reconciliation |
| Stack is stable but binding or application checks fail | Under separate recovery approval, create a new exact-stack change set with the captured template and approved recovery role. Review it and execute only the intended rebind and any restoration required. Verify the active role, image digest, API integration and stateful identities afterward. If a role-only rebind yields an empty set, use the same reviewed in-place anchor mechanism |

CloudFormation cannot remove a service role once attached. Recovery changes the binding to an authorized role. Confirm the returned ARN after every recovery operation. Avoid direct Lambda or API edits except during separately authorized emergency recovery, and reconcile any such change with CloudFormation. [ContinueUpdateRollback RoleARN](https://docs.aws.amazon.com/AWSCloudFormation/latest/APIReference/API_ContinueUpdateRollback.html)

## 5. Close the migration

After verifying staging and the independent recovery access, review a routine deploy identity session and a named change set under the scoped role. Confirm prohibited operations by policy simulation or analysis. Do not test destructive authorization by issuing live destructive requests. In Phase B, restrict the former administrator path only after other role consumers are accounted for. Enable termination protection under a separately authorized administrative session and consider a stack policy guarding the retained buckets and tables from delete/replace and IAM/API account resources from routine updates. Verify a fresh MFA sign-in before restricting an existing IAM user. Revoke or rotate legacy keys only through a separate approved change after known dependents have moved.

Phase B must address both sides of the path. Restrict who can assume the legacy CDK deployment role and which stacks it can operate, and replace or remove administrator access from the old CloudFormation execution role after resolving all its live stack bindings. If a bootstrap-owned role requires a policy or trust change, prepare an in-place `CDKToolkit` change set using its existing template and parameters as the baseline. Review every change, preserve the bootstrap contract and asset resources, and require separate approval for that change set. A shared consumer that still needs the old role blocks its global restriction until that consumer has migrated.
