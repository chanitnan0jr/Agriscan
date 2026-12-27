"""Offline checks for the production CloudFormation stack."""
import json
import re
import unittest
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent
REPO = ROOT.parents[1]
TEMPLATE = yaml.safe_load((ROOT / "production.yml").read_text())
RESOURCES = TEMPLATE["Resources"]

# Settings that the program reads and that nobody can set through a compose file, on purpose.
NOT_PASSED_ON = {
    "docker-compose.ec2.yml": {
        "DATABASE_URL": "built from APP_PASSWORD",
        "COOKIE_SECURE": "production always has HTTPS",
        "PORT": "the container listens on the default 8080",
        "SNAPSHOT_PREFIX": "publish-snapshot writes the manifest to the fixed folder v2",
        "BACKUP_REQUEST_FILE": "the path of the mounted folder",
        "LEGACY_DATABASE_URL": "only for one run of import-legacy, given with docker compose run -e",
    },
    "docker-compose.yml": {
        "DATABASE_URL": "fixed host, port and sslmode, with PGUSER, PGPASSWORD and PGDATABASE passed separately",
        "PORT": "API_PORT chooses the port on the computer",
        "ORIGIN_VERIFY_SECRET": "no CloudFront on a local computer to add the header",
        "SNAPSHOT_PREFIX": "publish-snapshot writes the manifest to the fixed folder v2",
        "BACKUP_REQUEST_FILE": "no backups on a local computer",
        "BACKUP_DEBOUNCE": "no backups on a local computer",
        "LEGACY_DATABASE_URL": "only for one run of import-legacy, given with docker compose run -e",
        "BACKUP_MAX_WAIT": "no backups on a local computer",
    },
}


def settings_read_by_program():
    """{name: file} for every environment variable that the Go program asks for."""
    found = {}
    for folder in ("cmd", "internal"):
        for path in (REPO / "backend" / folder).rglob("*.go"):
            if not path.name.endswith("_test.go"):
                for argument in re.findall(r"os\.(?:Getenv|LookupEnv)\(([^)]*)\)", path.read_text()):
                    found[argument.strip('"')] = str(path.relative_to(REPO))
    return found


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

    def test_host_creates_backup_drop_box(self):
        script = properties("Host")["UserData"]["Fn::Base64"]
        self.assertIn("install -d -o 10001 -g 10001 -m 0700 /opt/agriscan/backup-requests", script)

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

    def test_frontend_headers(self):
        """The page gets the headers of the local web server, may read the public data file and stays on HTTPS."""
        behavior = properties("FrontendCdn")["DistributionConfig"]["DefaultCacheBehavior"]
        self.assertEqual(behavior["ResponseHeadersPolicyId"], {"Ref": "FrontendHeaders"})
        config = properties("FrontendHeaders")["ResponseHeadersPolicyConfig"]
        security, custom = config["SecurityHeadersConfig"], config["CustomHeadersConfig"]["Items"]
        for header in (*security.values(), *custom):
            self.assertTrue(header["Override"])
        sent = {
            "X-Frame-Options": security["FrameOptions"]["FrameOption"],
            "Referrer-Policy": security["ReferrerPolicy"]["ReferrerPolicy"],
            "Content-Security-Policy": security["ContentSecurityPolicy"]["ContentSecurityPolicy"]["Fn::Sub"],
            **{header["Header"]: header["Value"] for header in custom},
        }
        self.assertEqual(len(custom), len({header["Header"].lower() for header in custom}))
        if "ContentTypeOptions" in security:
            sent["X-Content-Type-Options"] = "nosniff"
        caddyfile = (REPO / "frontend" / "Caddyfile").read_text()
        block = re.search(r"\(security_headers\) \{\s*header \{(.*?)\n\t\}", caddyfile, re.S).group(1)
        lines = [line.strip() for line in block.splitlines() if line.strip()]
        expected = dict(re.fullmatch(r'([A-Za-z-]+) "(.*)"', line).groups() for line in lines)
        self.assertEqual(len(lines), len(expected))
        self.assertNotIn("connect-src", expected["Content-Security-Policy"])
        expected["Content-Security-Policy"] += "; connect-src 'self' https://${SnapshotCdn.DomainName}"
        self.assertEqual(sent, expected)
        self.assertGreaterEqual(security["StrictTransportSecurity"]["AccessControlMaxAgeSec"], 31536000)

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
        rules = [r for r in bucket["LifecycleConfiguration"]["Rules"] if "AbortIncompleteMultipartUpload" not in r]
        self.assertEqual({r["Prefix"]: r["ExpirationInDays"] for r in rules if r["Status"] == "Enabled"},
                         {"daily/": 30, "weekly/": 84, "on-demand/": 7, "pre-migration/": 30})
        for rule in rules:
            self.assertEqual(rule["NoncurrentVersionExpiration"]["NoncurrentDays"], 1)

    def test_multipart_cleanup_covers_each_upload_bucket(self):
        for name in ("BackupBucket", "FrontendBucket", "SnapshotBucket"):
            with self.subTest(bucket=name):
                rules = properties(name).get("LifecycleConfiguration", {}).get("Rules", [])
                cleanup = [r for r in rules if "AbortIncompleteMultipartUpload" in r]
                self.assertEqual(cleanup, [] if name == "SnapshotBucket" else [{
                    "Id": "abort-incomplete-multipart-uploads",
                    "Prefix": "",  # as the other rules: S3 refuses a mix of Prefix and Filter
                    "Status": "Enabled",
                    "AbortIncompleteMultipartUpload": {"DaysAfterInitiation": 1},
                }])

    def test_host_can_abort_only_where_it_can_write(self):
        policy, = properties("HostRole")["Policies"]
        statements = policy["PolicyDocument"]["Statement"]
        write, = [s for s in statements if s["Effect"] == "Allow" and "s3:PutObject" in s["Action"]]
        self.assertEqual(write["Resource"], [
            {"Fn::Sub": "${SnapshotBucket.Arn}/*"}, {"Fn::Sub": "${BackupBucket.Arn}/*"},
        ])
        self.assertEqual(write["Action"], ["s3:PutObject", "s3:GetObject", "s3:AbortMultipartUpload"])
        self.assertEqual([s for s in statements if s["Effect"] == "Allow" and "s3:" in str(s["Action"])], [write])

    def test_environments(self):
        for kind, services in (("Frontend", {"s3","cloudfront"}), ("Backend", {"ssm","ecr"}), ("Snapshot", {"ssm"})):
            role = properties(kind+"DeployRole")
            trust, = role["AssumeRolePolicyDocument"]["Statement"]
            subject = trust["Condition"]["StringEquals"]["token.actions.githubusercontent.com:sub"]
            self.assertEqual(subject, {"Fn::Sub": "${GitHubSubject}-" + kind.lower()})
            policy, = role["Policies"]
            statements = policy["PolicyDocument"]["Statement"]
            actions = set()
            for statement in statements:
                names = statement["Action"]
                actions.update(names if isinstance(names, list) else [names])
                if names == "ssm:SendCommand":
                    doc, host = statement["Resource"]
                    expected = "DeployCommand" if kind == "Backend" else "PublishSnapshotCommand"
                    self.assertTrue(doc["Fn::Sub"].endswith("document/${" + expected + "}"))
                    self.assertTrue(host["Fn::Sub"].endswith("instance/${Host}"))
            self.assertEqual({a.split(":")[0] for a in actions}, services)
            self.assertNotIn("s3:DeleteObject", actions)
        self.assertEqual(properties("Host")["MetadataOptions"]["HttpPutResponseHopLimit"], 1)

    def test_workflow_artifacts(self):
        workflows = ROOT.parents[1] / ".github/workflows"
        for path in workflows.glob("*.yml"):
            for action in re.findall(r"uses: (\S+)", path.read_text()):
                self.assertRegex(action, r"@[a-f0-9]{40}$")
        ci = yaml.safe_load((workflows / "ci.yml").read_text())
        for kind in ("frontend", "backend"):
            steps = ci["jobs"][kind]["steps"]
            upload, = [s for s in steps if s.get("uses", "").startswith("actions/upload-artifact@")]
            self.assertEqual(upload["with"]["retention-days"], 7)
            self.assertIn("github.event_name == 'push'", upload["if"])
            deploy = yaml.safe_load((workflows / f"deploy-{kind}.yml").read_text())["jobs"]["deploy"]
            self.assertEqual(deploy["environment"], "production-" + kind)
            download, = [s for s in deploy["steps"] if s.get("uses", "").startswith("actions/download-artifact@")]
            self.assertEqual(download["with"]["run-id"], "${{ steps.ci.outputs.run }}")
            self.assertEqual(download["with"]["name"], upload["with"]["name"])

    def test_retained_images(self):
        ecr = properties("Registry")
        self.assertEqual(ecr["ImageTagMutability"], "IMMUTABLE_WITH_EXCLUSION")
        tags = {e["ImageTagMutabilityExclusionFilterValue"] for e in ecr["ImageTagMutabilityExclusionFilters"]}
        self.assertEqual(tags, {"keep-live", "keep-previous"})
        rules = json.loads(ecr["LifecyclePolicy"]["LifecyclePolicyText"])["rules"]
        self.assertEqual({r["selection"]["tagPatternList"][0] for r in rules[:2]}, tags)
        self.assertEqual(rules[2]["selection"]["countNumber"], 30)
        self.assertEqual(rules[3]["selection"]["tagStatus"], "untagged")

    def test_deploy_document(self):
        document = properties("DeployCommand")["Content"]
        digest = document["parameters"]["Digest"]
        self.assertEqual(digest["interpolationType"], "ENV_VAR")
        self.assertRegex("sha256:" + "a" * 64, digest["allowedPattern"])
        self.assertNotRegex("sha256:" + "a" * 64 + "; id", digest["allowedPattern"])
        step, = document["mainSteps"]
        self.assertEqual(step["inputs"]["runCommand"], ['exec /opt/agriscan/bin/deploy "$SSM_Digest"'])

    def test_cpu_alarm(self):
        alarm = properties("CpuAlarm")
        self.assertEqual((alarm["Period"], alarm["EvaluationPeriods"], alarm["Threshold"]), (300, 2, 85))

    def test_settings_reach_the_container(self):
        read = settings_read_by_program()
        self.assertIn("DATABASE_URL", read)
        for compose, left_out in NOT_PASSED_ON.items():
            passed = yaml.safe_load((REPO / compose).read_text())["services"]["api"]["environment"]
            for name, source in read.items():
                with self.subTest(compose=compose, setting=name):
                    settable = re.match(r"\$\{" + name + r"\b", str(passed.get(name))) is not None
                    self.assertNotEqual(settable, name in left_out,
                                        f"{source} reads {name}: pass it on in {compose} or give the reason in NOT_PASSED_ON, not both")
            self.assertEqual(left_out.keys() - read.keys(), set(), f"{compose}: in NOT_PASSED_ON, but the program does not read it")

    def test_local_database_settings(self):
        services = yaml.safe_load((REPO / "docker-compose.yml").read_text())["services"]
        api = services["api"]["environment"]
        db = services["db"]["environment"]
        self.assertNotIn("${POSTGRES_", api["DATABASE_URL"])
        self.assertEqual(api["DATABASE_URL"], "postgres://db:5432?sslmode=disable")
        self.assertEqual(api["PGUSER"], db["POSTGRES_USER"])
        self.assertEqual(api["PGPASSWORD"], db["POSTGRES_PASSWORD"])
        self.assertEqual(api["PGDATABASE"], db["POSTGRES_DB"])


if __name__ == "__main__":
    unittest.main()
