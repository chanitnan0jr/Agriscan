"""Offline checks for the production CloudFormation stack."""
import json
import unittest
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent
TEMPLATE = yaml.safe_load((ROOT / "production.yml").read_text())
RESOURCES = TEMPLATE["Resources"]


def properties(name):
    return RESOURCES[name]["Properties"]


class ProductionTests(unittest.TestCase):
    def test_inputs(self):
        example = json.loads((ROOT / "parameters.example.json").read_text())
        required = {k for k, v in TEMPLATE["Parameters"].items() if "Default" not in v}
        self.assertEqual(required, {x["ParameterKey"] for x in example})
        self.assertTrue(TEMPLATE["Parameters"]["OriginVerifySecret"]["NoEcho"])

    def test_database(self):
        self.assertEqual(properties("Host")["ImageId"], {"Ref": "AmiId"})
        self.assertEqual(TEMPLATE["Parameters"]["AmiId"]["Type"], "AWS::EC2::Image::Id")
        self.assertNotIn("Default", TEMPLATE["Parameters"]["AmiId"])
        volume = RESOURCES["DatabaseVolume"]
        for policy in ("UpdateReplacePolicy", "DeletionPolicy"):
            self.assertEqual(volume[policy], "Retain")
        self.assertTrue(properties("DatabaseVolume")["Encrypted"])
        self.assertEqual(properties("DatabaseAttachment")["VolumeId"], {"Ref": "DatabaseVolume"})
        self.assertEqual(properties("DatabaseAttachment")["InstanceId"], {"Ref": "Host"})
        targets = properties("DiskSnapshots")["PolicyDetails"]["TargetTags"]
        self.assertEqual(targets, properties("DatabaseVolume")["Tags"])
        self.assertTrue(targets)
        policy = json.loads((ROOT / "stack-policy.json").read_text())
        for name in ("Host", "DatabaseVolume", "DatabaseAttachment", "Address"):
            for action in ("Update:Replace", "Update:Delete"):
                self.assertTrue(any(s["Effect"] == "Deny" and action in s["Action"]
                                    and "LogicalResourceId/" + name in s["Resource"]
                                    for s in policy["Statement"]))

    def test_private_buckets(self):
        for name in ("FrontendBucket", "SnapshotBucket", "BackupBucket"):
            block = properties(name)["PublicAccessBlockConfiguration"]
            for key in ("BlockPublicAcls", "BlockPublicPolicy", "IgnorePublicAcls", "RestrictPublicBuckets"):
                self.assertTrue(block[key])
        for name in ("Frontend", "Snapshot"):
            statement, = properties(name + "Policy")["PolicyDocument"]["Statement"]
            self.assertEqual(statement["Principal"], {"Service": "cloudfront.amazonaws.com"})
            source = statement["Condition"]["StringEquals"]["AWS:SourceArn"]["Fn::Sub"]
            self.assertTrue(source.endswith("distribution/${" + name + "Cdn}"))

    def test_origin(self):
        rule, = properties("OriginSecurityGroup")["SecurityGroupIngress"]
        self.assertEqual(rule, {"IpProtocol": "tcp", "FromPort": 443, "ToPort": 443,
                                "SourcePrefixListId": {"Ref": "CloudFrontPrefixList"}})
        config = properties("FrontendCdn")["DistributionConfig"]
        origin = next(o for o in config["Origins"] if o["Id"] == "api")
        self.assertEqual(origin["CustomOriginConfig"]["OriginProtocolPolicy"], "https-only")
        self.assertIn({"HeaderName": "X-Origin-Verify", "HeaderValue": {"Ref": "OriginVerifySecret"}},
                      origin["OriginCustomHeaders"])
        behaviors = {b["PathPattern"]: b for b in config["CacheBehaviors"]}
        for path in ("/api/*", "/health"):
            self.assertEqual(behaviors[path]["TargetOriginId"], "api")
            self.assertEqual(behaviors[path]["CachePolicyId"], "4135ea2d-6df8-44a3-9df3-4b5a84be39ad")

    def test_ssm_scope(self):
        statements = properties("HostRole")["Policies"][0]["PolicyDocument"]["Statement"]
        for action in ("ssm:GetParameter", "ssm:GetParameters", "ssm:GetParameterHistory"):
            deny = next(s for s in statements if s["Effect"] == "Deny" and action in s["Action"])
            self.assertEqual(deny["NotResource"]["Fn::Sub"],
                             "arn:${AWS::Partition}:ssm:${AWS::Region}:${AWS::AccountId}:parameter/${AWS::StackName}/production-env")
        self.assertIn({"Effect": "Deny", "Action": "ssm:GetParametersByPath", "Resource": "*"}, statements)

    def test_backup_retention(self):
        bucket = properties("BackupBucket")
        self.assertEqual(bucket["VersioningConfiguration"]["Status"], "Enabled")
        rules = bucket["LifecycleConfiguration"]["Rules"]
        self.assertEqual({r["Prefix"]: r["ExpirationInDays"] for r in rules if r["Status"] == "Enabled"},
                         {"daily/": 30, "weekly/": 84, "on-demand/": 7, "pre-migration/": 30})
        for rule in rules:
            self.assertEqual(rule["NoncurrentVersionExpiration"]["NoncurrentDays"], 1)

    def test_cpu_alarm(self):
        alarm = properties("CpuAlarm")
        self.assertEqual((alarm["Period"], alarm["EvaluationPeriods"], alarm["Threshold"]), (300, 2, 85))


if __name__ == "__main__":
    unittest.main()
