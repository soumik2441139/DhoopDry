"""Read-only checks for the Mumbai approval package. Run with authorized AWS read access."""

import argparse
import json
from pathlib import Path

import boto3

ROOT = Path(__file__).resolve().parents[1]
ACCOUNT = "379795357351"
REGION = "ap-south-1"
STACK = f"arn:aws:cloudformation:{REGION}:{ACCOUNT}:stack/DhoopDryCore/e3d33880-fbe1-11f1-ba51-0affdb2eb3e3"
EXECUTION = f"arn:aws:iam::{ACCOUNT}:role/DhoopDryCoreCloudFormationExecution-{REGION}"
LEGACY = f"arn:aws:iam::{ACCOUNT}:role/cdk-hnb659fds-cfn-exec-role-{ACCOUNT}-{REGION}"
BUCKET = f"cdk-hnb659fds-assets-{ACCOUNT}-{REGION}"
RELEASE = f"arn:aws:s3:::{BUCKET}/dhoopdry/releases/example.json"
KEY = f"arn:aws:kms:{REGION}:{ACCOUNT}:key/72cb86e3-f2fa-476f-8a64-214ae33eddae"
RUNTIME = f"arn:aws:iam::{ACCOUNT}:role/DhoopDryCore-ApiFunctionServiceRole52B9747B-y590HvlbcJLJ"
FUNCTION = f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:DhoopDryCore-ApiFunctionCE271BD4-h9DGLUXYTeuF"
API = f"arn:aws:apigateway:{REGION}::/restapis/1lvgpjwoe9"
CHANGE = {"cloudformation:ChangeSetName": "dhoopdry-release-example"}
PREPARE = {
    **CHANGE,
    "cloudformation:RoleArn": EXECUTION,
    "cloudformation:TemplateUrl": f"https://{BUCKET}.s3.{REGION}.amazonaws.com/dhoopdry/releases/example.json",
}
DECRYPT = {"kms:ViaService": f"s3.{REGION}.amazonaws.com", "kms:EncryptionContext:aws:s3:arn": RELEASE}


def validate_policy(analyzer, name):
    path = ROOT / "docs" / "security" / f"{name}_ROLE_POLICY.json"
    policy = json.loads(path.read_text(encoding="utf-8"))
    body = json.dumps(policy, separators=(",", ":"))
    if len(body) > 6144:
        raise ValueError(f"{name} policy exceeds the customer managed policy size limit: {len(body)}")
    findings = [
        item
        for page in analyzer.get_paginator("validate_policy").paginate(
            policyDocument=body, policyType="IDENTITY_POLICY"
        )
        for item in page["findings"]
    ]
    for item in findings:
        print(f"{name}: {item['findingType']} {item['issueCode']}: {item['findingDetails']}")
    if any(item["findingType"] in ("ERROR", "SECURITY_WARNING") for item in findings):
        raise ValueError(f"{name} failed policy validation")
    print(f"{name}: validated ({len(body)} characters, {len(findings)} findings)")
    return body


def simulate(iam, body, cases):
    for action, resource, expected, context in cases:
        params = [
            {
                "ContextKeyName": key,
                "ContextKeyValues": value if isinstance(value, list) else [value],
                "ContextKeyType": (
                    "stringList" if isinstance(value, list)
                    else "boolean" if key == "cloudformation:DisableValidation" else "string"
                ),
            }
            for key, value in context.items()
        ]
        decision = iam.simulate_custom_policy(
            PolicyInputList=[body], ActionNames=[action], ResourceArns=[resource], ContextEntries=params
        )["EvaluationResults"][0]["EvalDecision"]
        if decision != expected:
            raise ValueError(f"{action} on {resource}: expected {expected}, got {decision}, context={context}")
    return len(cases)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--template", type=Path, default=ROOT / "infrastructure/cdk.out/DhoopDryCore.template.json")
    args = parser.parse_args()
    session = boto3.Session(region_name=REGION)
    if session.client("sts").get_caller_identity()["Account"] != ACCOUNT:
        raise SystemExit("AWS account mismatch")
    analyzer = session.client("accessanalyzer")
    deploy = validate_policy(analyzer, "DEPLOYMENT")
    execution = validate_policy(analyzer, "EXECUTION")
    iam = session.client("iam")
    allowed, denied = "allowed", "implicitDeny"
    deploy_count = simulate(iam, deploy, [
        ("cloudformation:CreateChangeSet", STACK, allowed, PREPARE),
        ("cloudformation:ExecuteChangeSet", STACK, allowed, CHANGE),
        ("cloudformation:CreateChangeSet", STACK, denied, CHANGE),
        ("cloudformation:CreateChangeSet", STACK, denied, {**PREPARE, "cloudformation:RoleArn": LEGACY}),
        ("cloudformation:CreateChangeSet", STACK, denied, {**PREPARE, "cloudformation:TemplateUrl": "https://example.org/release.json"}),
        ("cloudformation:CreateChangeSet", STACK, denied, {**PREPARE, "cloudformation:ImportResourceTypes": ["AWS::S3::Bucket"]}),
        ("cloudformation:CreateChangeSet", STACK, denied, {**PREPARE, "cloudformation:DisableValidation": "true"}),
        ("cloudformation:ExecuteChangeSet", STACK, denied, {"cloudformation:ChangeSetName": "security-migration"}),
        ("cloudformation:CreateChangeSet", STACK.replace("DhoopDryCore", "CDKToolkit"), denied, PREPARE),
        ("cloudformation:DeleteStack", STACK, denied, {}),
        ("cloudformation:UpdateStack", STACK, denied, {}),
        ("cloudformation:ContinueUpdateRollback", STACK, denied, {}),
        ("cloudformation:SetStackPolicy", STACK, denied, {}),
        ("iam:PassRole", EXECUTION, allowed, {"iam:PassedToService": "cloudformation.amazonaws.com"}),
        ("iam:PassRole", EXECUTION, denied, {"iam:PassedToService": "lambda.amazonaws.com"}),
        ("iam:PassRole", LEGACY, denied, {"iam:PassedToService": "cloudformation.amazonaws.com"}),
        ("sts:AssumeRole", f"arn:aws:iam::{ACCOUNT}:role/cdk-hnb659fds-deploy-role-{ACCOUNT}-{REGION}", denied, {}),
        ("s3:PutObject", RELEASE, denied, {}),
        ("kms:Decrypt", KEY, allowed, DECRYPT),
    ])
    execution_count = simulate(iam, execution, [
        ("lambda:UpdateFunctionCode", FUNCTION, allowed, {}),
        ("lambda:UpdateFunctionConfiguration", FUNCTION, allowed, {}),
        ("lambda:UpdateFunctionCode", FUNCTION + "-other", denied, {}),
        ("lambda:DeleteFunction", FUNCTION, denied, {}),
        ("lambda:AddPermission", FUNCTION, allowed, {"lambda:Principal": "apigateway.amazonaws.com"}),
        ("lambda:AddPermission", FUNCTION, denied, {"lambda:Principal": "*"}),
        ("iam:PassRole", RUNTIME, allowed, {"iam:PassedToService": "lambda.amazonaws.com"}),
        ("iam:PassRole", RUNTIME, denied, {"iam:PassedToService": "apigateway.amazonaws.com"}),
        ("iam:PutRolePolicy", RUNTIME, denied, {}),
        ("iam:CreateRole", EXECUTION, denied, {}),
        ("apigateway:PATCH", API + "/stages/staging", allowed, {}),
        ("apigateway:POST", API + "/deployments", allowed, {}),
        ("apigateway:DELETE", API + "/deployments/example", allowed, {}),
        ("apigateway:PATCH", f"arn:aws:apigateway:{REGION}::/account", denied, {}),
        ("apigateway:DELETE", API + "/stages/staging", denied, {}),
        ("s3:DeleteBucket", "arn:aws:s3:::dhoopdrycore-terrainbucket54b16caf-8tevj1qzx8st", denied, {}),
        ("dynamodb:DeleteTable", f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/DhoopDryCore-ProfilesTable3B48B4C6-17Y988TW5I55L", denied, {}),
        ("kms:Decrypt", KEY, allowed, DECRYPT),
        ("kms:Decrypt", KEY, denied, {**DECRYPT, "kms:EncryptionContext:aws:s3:arn": f"arn:aws:s3:::{BUCKET}/other.json"}),
        ("kms:Decrypt", KEY, denied, {}),
        ("lambda:GetAccountSettings", "*", allowed, {"aws:RequestedRegion": REGION}),
        ("lambda:GetAccountSettings", "*", denied, {"aws:RequestedRegion": "us-east-1"}),
    ])
    print(f"IAM simulation passed {deploy_count} deployment and {execution_count} execution cases")

    cloudformation = session.client("cloudformation")
    template = args.template.read_text(encoding="utf-8")
    summary = cloudformation.validate_template(TemplateBody=template)
    print(f"ValidateTemplate succeeded. Capabilities: {summary.get('Capabilities', [])}")
    deployed = cloudformation.get_template(StackName=STACK, TemplateStage="Original")["TemplateBody"]
    live = json.loads(deployed) if isinstance(deployed, str) else deployed
    candidate = json.loads(template)
    before, after = live["Resources"], candidate["Resources"]
    if set(before) != set(after):
        raise ValueError(f"Resource IDs differ: {sorted(set(before) ^ set(after))}")
    changes = [logical_id for logical_id in before if before[logical_id] != after[logical_id]]
    if changes:
        raise ValueError(f"Synthesis differs from deployed resource definitions: {changes}")
    print(f"All {len(before)} synthesized resource definitions match the deployed template")


if __name__ == "__main__":
    main()
