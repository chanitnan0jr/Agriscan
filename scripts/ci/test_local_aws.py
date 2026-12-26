"""Exercise the production AWS scripts against a local emulator and PostgreSQL 16."""
from contextlib import ExitStack
import hashlib
from http.client import HTTPSConnection
import json
import os
from pathlib import Path
import re
import shlex
import shutil
import signal
import ssl
import subprocess
import tempfile
import time
import unittest
from urllib.parse import quote, urlsplit

import yaml

ROOT = Path(__file__).resolve().parents[2]
AWS = ROOT / "infra/aws"
MIGRATIONS = ROOT / "backend/db/migrations"
REGION = "ap-southeast-1"
ACCOUNT = "000000000000"
STACK = "agriscan-local"
BACKUP_PASSWORD = "a" * 32
MIGRATOR_PASSWORD = "b" * 32
EXPECTED_ROWS = "LAB-001|ข้าว|Central|นนทบุรี|AFB1|0.00001|f\nLAB-001|ข้าว|Central|นนทบุรี|AFB2|0|t"
RESULTS = """
SELECT s.sample_id, s.sub_type, s.region, s.province, r.toxin_code, r.value, r.is_below_lod
FROM samples s JOIN mycotoxin_results r ON r.sample_id = s.id
ORDER BY s.sample_id, r.toxin_code;
"""
VERSION = "SELECT max(version_id) FROM goose_db_version WHERE is_applied"

DOCKER = r'''#!/usr/bin/env bash
set -euo pipefail
case "$*" in
  "login --username AWS --password-stdin "*) test -n "$(cat)"; exit ;;
  "pull "*) exit 0 ;;
esac
if [[ "$1" == compose && "$2" == --env-file && "$4 $5" == "-f docker-compose.ec2.yml" ]]; then
  shift 5
  case "$*" in
    "config --quiet"|"up -d --no-recreate --wait --wait-timeout 120 db"|"up -d --no-deps --wait --wait-timeout 120 api") exit 0 ;;
    "exec -T api agriscan snapshot publish --stdout") exec python3 snapshot-payload.py ;;
  esac
  if [[ "$#" == 11 && "${*:1:10}" == "run --rm --no-deps -T -e DATABASE_URL --entrypoint sh api -ec" ]]; then
    [[ "$DATABASE_URL" == postgres://agriscan_*"@db:5432/agriscan?sslmode=disable" ]]
    export DATABASE_URL="${DATABASE_URL/@db:5432\//@/}" PGHOST="$TEST_PG_SOCKET"
    if [[ "${11}" == *" goose -dir "* ]]; then
      printf '%s\n' migrate >> migrations-run
      if ! command -v goose >/dev/null; then
        exec psql -d "$DATABASE_URL" -Xq -v ON_ERROR_STOP=1 -f pending.sql
      fi
    fi
    exec sh -ec "${11}"
  fi
fi
echo "unexpected docker invocation: $*" >&2
exit 2
'''

SNAPSHOT_PAYLOAD = '''import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

payload = json.loads(Path("snapshot-input.json").read_text())
now = datetime.now(timezone.utc)
payload.update(generated_at=now.isoformat(), expires_at=(now + timedelta(hours=1)).isoformat())
print(json.dumps(payload))
'''


class LocalAwsTest(unittest.TestCase):
    def test_production_release(self):
        emulator = shutil.which(os.environ.get("AWS_EMULATOR") or "aws-emulator")
        if not emulator:
            self.fail("Install AWS Emulator as described in the Local AWS Emulator section of infra/aws/README.md.")
        with ExitStack() as cleanup:
            self.root = Path(cleanup.enter_context(tempfile.TemporaryDirectory(prefix="agriscan-local-aws-")))
            self.env = {
                "PATH": os.environ.get("PATH", os.defpath),
                "HOME": str(self.root),
                "TMPDIR": str(self.root),
                "LC_ALL": "C.UTF-8",
            }
            self.start_emulator(Path(emulator).resolve(), cleanup)
            self.create_stack()
            self.start_postgres(cleanup)
            self.prepare_release()
            self.check_daily_backup()
            self.check_deploy()
            self.check_snapshot()
            self.check_missing_bucket()

    def run_command(self, *args, env=None, input=None, check=True):
        with subprocess.Popen(
            args, cwd=self.root, env=self.env if env is None else env,
            stdin=subprocess.PIPE if input is not None else subprocess.DEVNULL,
            stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, start_new_session=True,
        ) as command:
            try:
                stdout, stderr = command.communicate(input, timeout=45)
            except BaseException:
                try:
                    os.killpg(command.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
                raise
        if check:
            self.assertEqual(command.returncode, 0, f"{shlex.join(map(str, args))}\n{stdout}{stderr}")
        return subprocess.CompletedProcess(args, command.returncode, stdout, stderr)

    def aws(self, *args, check=True):
        return self.run_command("aws", *args, check=check)

    def aws_json(self, *args):
        return json.loads(self.aws(*args).stdout)

    def start_process(self, cleanup, log, *args):
        output = cleanup.enter_context((self.root / log).open("wb"))
        process = subprocess.Popen(
            args, cwd=self.root, env=self.env, stdin=subprocess.DEVNULL,
            stdout=output, stderr=subprocess.STDOUT, start_new_session=True,
        )
        cleanup.callback(self.stop_process, process)
        return process

    @staticmethod
    def stop_process(process):
        process.terminate()
        try:
            process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()

    def start_emulator(self, emulator, cleanup):
        process = self.start_process(cleanup, "emulator.log", emulator, "--telemetry", "off", "-p", "0")
        log = self.root / "emulator.log"
        deadline = time.monotonic() + 15
        while time.monotonic() < deadline and process.poll() is None:
            for line in log.read_text().splitlines():
                if line.startswith("{") and '"endpoint_url"' in line:
                    try:
                        startup = json.loads(line)
                    except json.JSONDecodeError:
                        continue
                    self.connect_emulator(startup.get("fields", startup))
                    return
            time.sleep(0.05)
        self.fail(f"AWS Emulator did not start:\n{log.read_text()}")

    def connect_emulator(self, startup):
        endpoint = startup["endpoint_url"]
        parsed = urlsplit(endpoint)
        self.assertEqual(parsed.scheme, "https")
        self.assertIn(parsed.netloc, (f"127.0.0.1:{parsed.port}", f"[::1]:{parsed.port}"))
        self.assertTrue(parsed.port)
        self.assertEqual(endpoint, f"https://{parsed.netloc}")
        config = Path(startup["config_file"]).resolve()
        ca = Path(startup["ca_file"]).resolve()
        credentials = config.with_name("emulator_credentials").resolve()
        for path in (config, ca, credentials):
            self.assertTrue(path.is_relative_to(self.root.resolve()) and path.is_file(), path)
        context = ssl.create_default_context(cafile=ca)
        deadline = time.monotonic() + 5
        while True:
            health = HTTPSConnection(parsed.hostname, parsed.port, timeout=1, context=context)
            try:
                health.request("GET", "/__admin/health")
                if health.getresponse().status == 200:
                    break
            except (ConnectionError, TimeoutError):
                if time.monotonic() >= deadline:
                    raise
            finally:
                health.close()
            self.assertLess(time.monotonic(), deadline, "AWS Emulator health check did not return 200")
            time.sleep(0.05)
        self.env.update(
            AWS_ENDPOINT_URL=endpoint, AWS_SHARED_CREDENTIALS_FILE=str(credentials),
            AWS_CONFIG_FILE=str(config), AWS_CA_BUNDLE=str(ca), AWS_EC2_METADATA_DISABLED="true",
            AWS_DISABLE_HOST_PREFIX_INJECTION="true", AWS_REGION=REGION, AWS_DEFAULT_REGION=REGION,
            AWS_PAGER="", AWS_CLI_AUTO_PROMPT="off", AWS_MAX_ATTEMPTS="1",
        )
        self.assertEqual(self.aws_json("sts", "get-caller-identity")["Account"], ACCOUNT)

    def stack_parameters(self):
        ami = self.aws_json("ec2", "describe-images", "--owners", "amazon", "--query", "Images[0].ImageId")
        zone = self.aws_json("route53", "create-hosted-zone", "--name", "example.org",
                             "--caller-reference", STACK, "--query", "HostedZone.Id")
        prefix = self.aws_json(
            "ec2", "describe-managed-prefix-lists",
            "--filters", "Name=prefix-list-name,Values=com.amazonaws.global.cloudfront.origin-facing",
            "--query", "PrefixLists[0].PrefixListId",
        )
        oidc = self.aws_json(
            "iam", "create-open-id-connect-provider", "--url", "https://token.actions.githubusercontent.com",
            "--client-id-list", "sts.amazonaws.com", "--thumbprint-list", "a" * 40,
            "--query", "OpenIDConnectProviderArn",
        )
        params = {
            "AmiId": ami, "HostedZoneId": zone.rsplit("/", 1)[-1], "CloudFrontPrefixList": prefix,
            "GitHubOidcProviderArn": oidc, "OriginVerifySecret": "c" * 32, "OriginDomain": "origin.example.org",
            "AlarmEmail": "alarms@example.org", "GitHubSubject": "repo:example/agriscan:environment:production",
            "MonthlyBudgetUsd": "10",
        }
        return [f"ParameterKey={key},ParameterValue={value}" for key, value in params.items()]

    def stack_template(self):
        original = (AWS / "production.yml").read_text()
        expected = yaml.safe_load(original)
        registry = expected["Resources"]["Registry"]["Properties"]
        mutability = registry["ImageTagMutability"]
        filters = registry.pop("ImageTagMutabilityExclusionFilters")
        registry["ImageTagMutability"] = "MUTABLE"
        # The emulator's CloudFormation drops ECR exclusion filters. Apply them through ECR after stack creation.
        template, changes = re.subn(
            r"(?m)^      ImageTagMutability: [^\n]+\n"
            r"      ImageTagMutabilityExclusionFilters:\n(?:      (?:- |  )ImageTagMutabilityExclusionFilter[^\n]+\n)+",
            "      ImageTagMutability: MUTABLE\n", original,
        )
        self.assertEqual(changes, 1)
        self.assertEqual(yaml.safe_load(template), expected)
        (self.root / "production.yml").write_text(template)
        return mutability, filters

    def create_stack(self):
        mutability, filters = self.stack_template()
        stack_id = self.aws_json(
            "cloudformation", "create-stack", "--stack-name", STACK,
            "--template-body", "file://production.yml", "--capabilities", "CAPABILITY_NAMED_IAM",
            "--parameters", *self.stack_parameters(), "--query", "StackId",
        )
        deadline = time.monotonic() + 20
        while True:
            stack = self.aws_json("cloudformation", "describe-stacks", "--stack-name", stack_id, "--query", "Stacks[0]")
            if stack["StackStatus"] == "CREATE_COMPLETE":
                break
            if stack["StackStatus"] != "CREATE_IN_PROGRESS" or time.monotonic() >= deadline:
                events = self.aws_json(
                    "cloudformation", "describe-stack-events", "--stack-name", stack_id,
                    "--query", "StackEvents[?ResourceStatus=='CREATE_FAILED'].[LogicalResourceId, ResourceStatusReason]",
                )
                self.fail(f"Stack status {stack['StackStatus']}: {events}")
            time.sleep(0.2)
        outputs = {item["OutputKey"]: item["OutputValue"] for item in stack["Outputs"]}
        self.backup_bucket = outputs["BackupBucket"]
        self.snapshot_bucket = outputs["SnapshotBucket"]
        self.registry_url = outputs["RegistryUrl"]
        self.repository = self.registry_url.split("/", 1)[1]
        self.stack_name = stack["StackName"]
        self.parameter = f"/{self.stack_name}/production-env"
        self.site_url = outputs["SiteUrl"]
        self.aws("ecr", "put-image-tag-mutability", "--repository-name", self.repository,
                 "--image-tag-mutability", mutability, "--image-tag-mutability-exclusion-filters",
                 json.dumps([{
                     "filterType": item["ImageTagMutabilityExclusionFilterType"],
                     "filter": item["ImageTagMutabilityExclusionFilterValue"],
                 } for item in filters]))

    def start_postgres(self, cleanup):
        for tool in ("initdb", "pg_ctl", "psql", "pg_dump", "pg_restore"):
            self.assertRegex(self.run_command(tool, "--version").stdout, r"\b16\.\d+", tool)
        self.socket = self.root / "pg"
        self.socket.mkdir()
        self.env["TEST_PG_SOCKET"] = str(self.socket)
        self.env["PGCLIENTENCODING"] = "UTF8"
        password = self.root / "pg-password"
        password.write_text("local-test-admin\n")
        self.run_command("initdb", "-D", "pgdata", "--no-locale", "--encoding=UTF8",
                         "--username=local_admin", "--auth-local=scram-sha-256", "--auth-host=reject",
                         "--pwfile", password)
        process = self.start_process(cleanup, "postgres.log", "postgres", "-D", "pgdata",
                                     "-c", "listen_addresses=", "-k", self.socket)
        cleanup.callback(self.stop_postgres, process)
        deadline = time.monotonic() + 10
        while time.monotonic() < deadline and process.poll() is None:
            if self.run_command("pg_isready", "-h", self.socket, "-U", "local_admin", "-d", "postgres",
                                check=False).returncode == 0:
                break
            time.sleep(0.1)
        else:
            self.fail((self.root / "postgres.log").read_text())
        self.sql("CREATE DATABASE agriscan;", db="postgres")
        self.run_command(*self.psql("agriscan"), "-f", AWS / "db-roles.sql", env=self.pg_env())
        self.sql(f"ALTER ROLE agriscan_backup PASSWORD '{BACKUP_PASSWORD}';"
                 f"ALTER ROLE agriscan_migrator PASSWORD '{MIGRATOR_PASSWORD}';")
        self.seed_database()

    def stop_postgres(self, process):
        if process.poll() is None and (self.root / "pgdata/postmaster.pid").exists():
            self.run_command("pg_ctl", "-D", "pgdata", "-m", "fast", "-t", "5", "-w", "stop")

    def pg_env(self):
        return dict(self.env, PGHOST=str(self.socket), PGUSER="local_admin", PGPASSWORD="local-test-admin")

    def psql(self, db):
        return ("psql", "-XqAt", "-v", "ON_ERROR_STOP=1", "-d", db)

    def sql(self, statement, db="agriscan"):
        return self.run_command(*self.psql(db), input=statement, env=self.pg_env()).stdout.strip()

    def seed_database(self):
        migrations = sorted(MIGRATIONS.glob("*.sql"))
        self.before_version, self.after_version = [int(path.name.split("_", 1)[0]) for path in migrations[-2:]]
        migrator = dict(self.pg_env(), PGUSER="agriscan_migrator", PGPASSWORD=MIGRATOR_PASSWORD, PGDATABASE="agriscan")
        if shutil.which("goose", path=self.env["PATH"]):
            self.run_command("goose", "-dir", MIGRATIONS, "postgres",
                             f"postgres:///agriscan?host={quote(str(self.socket), safe='')}&sslmode=disable",
                             "up-to", str(self.before_version), env=migrator)
        else:
            print("goose is missing; the Docker stand-in applies the pending migration SQL with psql.", flush=True)
            self.seed_without_goose(migrations, migrator)
        self.assertEqual(self.sql(VERSION), str(self.before_version))
        self.sql("""
INSERT INTO samples (sample_id, sub_type, region, province) VALUES ('LAB-001', 'ข้าว', 'Central', 'นนทบุรี');
INSERT INTO mycotoxin_results (sample_id, toxin_code, value, is_below_lod)
SELECT id, 'AFB1', 0.00001, false FROM samples
UNION ALL
SELECT id, 'AFB2', 0, true FROM samples;
""")
        self.assertEqual(self.sql(RESULTS), EXPECTED_ROWS)

    def seed_without_goose(self, migrations, migrator):
        self.run_command(*self.psql("agriscan"), env=migrator, input="""
CREATE TABLE goose_db_version (id serial PRIMARY KEY, version_id bigint NOT NULL, is_applied boolean NOT NULL);
INSERT INTO goose_db_version (version_id, is_applied) VALUES (0, true);
""")
        for migration in migrations:
            version = int(migration.name.split("_", 1)[0])
            up = migration.read_text().split("-- +goose Up\n", 1)[1].split("-- +goose Down", 1)[0]
            sql = (f"BEGIN;\n{up}\n"
                   f"INSERT INTO goose_db_version (version_id, is_applied) VALUES ({version}, true);\nCOMMIT;\n")
            if version == self.after_version:
                (self.root / "pending.sql").write_text(
                    f"SELECT max(version_id) < {version} AS pending FROM goose_db_version WHERE is_applied \\gset\n"
                    f"\\if :pending\n{sql}\\endif\n"
                )
                break
            self.run_command(*self.psql("agriscan"), env=migrator, input=sql)

    def prepare_release(self):
        tools = self.root / "bin"
        tools.mkdir()
        for tool, script in {
            "docker": DOCKER,
            "mountpoint": '#!/bin/sh\ntest "$1" = -q && test -d "$2"\n',
            "curl": '#!/bin/sh\nprintf \'%s\\n\' \'{"status":"ok"}\'\n',
            "install": '#!/bin/bash\nmkdir -p "${@: -1}"\n',
        }.items():
            path = tools / tool
            path.write_text(script)
            path.chmod(0o700)
        self.env["PATH"] = f"{tools}:{self.env['PATH']}"
        (self.root / "data-mount").mkdir()
        for name in ("backup-db", "deploy", "publish-snapshot"):
            script = (AWS / name).read_text()
            for source, target in {
                "/opt/agriscan": ".",
                "/run/agriscan-release.lock": "release.lock",
                "/etc/agriscan/release.conf": "./release.conf",
                "/srv/agriscan-db": "./data-mount",
                "/app/db/migrations": "./migrations",
            }.items():
                script = script.replace(source, target)
            (self.root / name).write_text(script)
        shutil.copyfile(AWS / "backup-lib.sh", tools / "backup-lib.sh")
        shutil.copyfile(AWS / "db-grants.sql", self.root / "db-grants.sql")
        shutil.copyfile(ROOT / "scripts/ci/snapshot.py", tools / "snapshot.py")
        (self.root / "migrations").symlink_to(MIGRATIONS, target_is_directory=True)
        (self.root / "snapshot-payload.py").write_text(SNAPSHOT_PAYLOAD)
        (self.root / "release.conf").write_text(
            f"STACK_NAME={self.stack_name}\nAWS_REGION={REGION}\nSITE_URL={self.site_url}\n"
            f"REGISTRY_URL={self.registry_url}\nBACKUP_BUCKET={self.backup_bucket}\nSNAPSHOT_BUCKET={self.snapshot_bucket}\n"
        )
        self.secrets = f"BACKUP_PASSWORD={BACKUP_PASSWORD}\nMIGRATOR_PASSWORD={MIGRATOR_PASSWORD}\nJWT_SECRET={'d' * 32}\n"
        (self.root / "production-env").write_text(self.secrets)
        self.aws("ssm", "put-parameter", "--name", self.parameter, "--type", "SecureString", "--value",
                 "file://production-env")
        self.old = self.push_image("ci-old")
        self.new = self.push_image("ci-new")
        self.tag_image(self.old, "keep-live")
        self.tag_image(self.new, "keep-previous")
        self.env_file = self.root / ".env.ec2"
        self.env_file.write_text(f"BACKUP_PASSWORD={BACKUP_PASSWORD}\nAPI_IMAGE={self.registry_url}@{self.old}\n"
                                 f"SCHEMA_VERSION={self.before_version}\n")

    def push_image(self, tag):
        config = self.root / "layer.json"
        config.write_text("{}" if tag == "ci-old" else '{"architecture":"amd64"}')
        digest = "sha256:" + hashlib.sha256(config.read_bytes()).hexdigest()
        upload = self.aws_json("ecr", "initiate-layer-upload", "--repository-name", self.repository)["uploadId"]
        self.aws("ecr", "upload-layer-part", "--repository-name", self.repository, "--upload-id", upload,
                 "--part-first-byte", "0", "--part-last-byte", str(config.stat().st_size - 1),
                 "--layer-part-blob", f"fileb://{config}")
        self.aws("ecr", "complete-layer-upload", "--repository-name", self.repository,
                 "--upload-id", upload, "--layer-digests", digest)
        manifest = json.dumps({
            "schemaVersion": 2, "mediaType": "application/vnd.oci.image.manifest.v1+json",
            "config": {"mediaType": "application/vnd.oci.image.config.v1+json", "size": config.stat().st_size, "digest": digest},
            "layers": [],
        })
        return self.aws_json("ecr", "put-image", "--repository-name", self.repository,
                             "--image-tag", tag, "--image-manifest", manifest)["image"]["imageId"]["imageDigest"]

    def tag_image(self, digest, tag, check=True):
        manifest = self.aws_json("ecr", "batch-get-image", "--repository-name", self.repository,
                                 "--image-ids", f"imageDigest={digest}")["images"][0]["imageManifest"]
        return self.aws("ecr", "put-image", "--repository-name", self.repository, "--image-tag", tag,
                        "--image-manifest", manifest, "--image-digest", digest, check=check)

    def keys(self, prefix):
        reply = self.aws_json("s3api", "list-objects-v2", "--bucket", self.backup_bucket, "--prefix", prefix)
        return [item["Key"] for item in reply.get("Contents", [])]

    def restore_backup(self, key, db):
        self.sql(f"CREATE DATABASE {db};", db="postgres")
        self.aws("s3api", "get-object", "--bucket", self.backup_bucket, "--key", key, "restore.dump")
        self.run_command("pg_restore", "--exit-on-error", "--no-owner", "-d", db, "restore.dump", env=self.pg_env())
        self.assertEqual(self.sql(RESULTS, db=db), EXPECTED_ROWS)
        self.assertEqual(self.sql(VERSION, db=db), str(self.before_version), "backup must precede migration")

    def check_daily_backup(self):
        self.run_command("bash", "backup-db", "daily")
        keys = self.keys("daily/")
        self.assertEqual(len(keys), 1, keys)
        self.assertRegex(keys[0], r"^daily/\d{8}T\d{6}Z\.dump$")
        self.restore_backup(keys[0], "daily_restore")

    def check_deploy(self):
        result = self.tag_image(self.new, "ci-old", check=False)
        self.assertNotEqual(result.returncode, 0, "CI tags must remain immutable")
        self.assertIn("ImageTagAlreadyExistsException", result.stderr)
        self.run_command("bash", "deploy", self.new)
        keys = self.keys("pre-migration/")
        self.assertEqual(len(keys), 1, keys)
        self.assertRegex(keys[0], rf"^pre-migration/\d{{8}}T\d{{6}}Z-{self.new}\.dump$")
        self.restore_backup(keys[0], "release_restore")
        self.assertEqual(self.sql(VERSION), str(self.after_version))
        self.check_release()
        self.run_command("bash", "deploy", self.new)
        self.check_release()

    def check_release(self):
        release = self.env_file.read_text()
        self.assertTrue(release.startswith(self.secrets), "deploy must read the decrypted SSM parameter")
        self.assertIn(f"API_IMAGE={self.registry_url}@{self.new}\n", release)
        self.assertIn(f"SCHEMA_VERSION={self.after_version}\n", release)
        images = self.aws_json("ecr", "batch-get-image", "--repository-name", self.repository,
                               "--image-ids", "imageTag=keep-live", "imageTag=keep-previous")["images"]
        self.assertEqual({item["imageId"]["imageTag"]: item["imageId"]["imageDigest"] for item in images},
                         {"keep-live": self.new, "keep-previous": self.old})

    def snapshot_object(self, key, name):
        metadata = self.aws_json("s3api", "get-object", "--bucket", self.snapshot_bucket, "--key", key, name)
        return (self.root / name).read_bytes(), metadata

    def check_snapshot(self):
        payload = dict(
            schema_version=2, snapshot_id="local-snapshot", weather=None, data_through=None,
            sections=dict(kpis=dict(total_samples=0, positive_samples=0, positive_pct=0,
                                    provinces_covered=0, active_toxins_detected=0),
                          filter_options=dict(commodities=[], regions=[], provinces=[], date_range=None),
                          regional=dict(provinces=[], regions=[], suppressed_count=0),
                          commodities=dict(distribution=[], suppressed_count=0),
                          toxins=dict(distribution=[]), heatmap=dict(cells=[], regions=[], commodities=[]),
                          co_contamination=dict(
                              summary=dict(avg_toxins_per_sample=0, pct_two_plus=0, pct_three_plus=0, most_common_pair="None"),
                              intersections=[], toxins_per_sample={"1": 0, "2": 0, "3": 0, "4+": 0},
                              network=dict(nodes=[], links=[]),
                          )),
        )
        fixture = self.root / "snapshot-input.json"
        fixture.write_text(json.dumps(payload))
        self.run_command("bash", "publish-snapshot")
        manifest_key = "v2/manifest.json"
        version_key = "v2/versions/local-snapshot.json"
        manifest, metadata = self.snapshot_object(manifest_key, "manifest")
        version, version_metadata = self.snapshot_object(version_key, "version")
        self.assertEqual(metadata.get("CacheControl"), "no-store")
        self.assertEqual(metadata["ContentType"], "application/json")
        self.assertEqual(version_metadata["ContentType"], "application/json")
        self.assertEqual(json.loads(manifest)["snapshot_url"], "/" + version_key)
        self.assertEqual(json.loads(manifest)["checksum_sha256"], hashlib.sha256(version).hexdigest())
        self.assertEqual(json.loads(version)["sections"], payload["sections"])
        payload["data_through"] = "2026-01-01T00:00:00Z"
        fixture.write_text(json.dumps(payload))
        conflict = self.run_command("bash", "publish-snapshot", check=False)
        self.assertNotEqual(conflict.returncode, 0, "an existing snapshot version must reject overwrite")
        self.assertIn("PreconditionFailed", conflict.stderr)
        self.assertEqual(self.snapshot_object(version_key, "version")[0], version)
        self.assertEqual(self.snapshot_object(manifest_key, "manifest")[0], manifest)

    def check_missing_bucket(self):
        versions = self.aws_json("s3api", "list-object-versions", "--bucket", self.backup_bucket)
        objects = [{"Key": row["Key"], "VersionId": row["VersionId"]}
                   for kind in ("Versions", "DeleteMarkers") for row in versions.get(kind, [])]
        self.assertTrue(objects)
        deleted = self.aws_json("s3api", "delete-objects", "--bucket", self.backup_bucket,
                                "--delete", json.dumps({"Objects": objects}))
        self.assertFalse(deleted.get("Errors"), deleted)
        self.aws("s3api", "delete-bucket", "--bucket", self.backup_bucket)
        release = self.env_file.read_bytes()
        migrations = (self.root / "migrations-run").read_bytes()
        for args in (("backup-db", "daily"), ("deploy", self.new)):
            result = self.run_command("bash", *args, check=False)
            self.assertNotEqual(result.returncode, 0, f"{args[0]} must fail if the backup bucket is missing")
            self.assertIn("NoSuchBucket", result.stderr)
        self.assertEqual((self.root / "migrations-run").read_bytes(), migrations,
                         "deploy must stop before calling the migrator if the upload fails")
        self.assertEqual(self.env_file.read_bytes(), release)


if __name__ == "__main__":
    # Clean up after `kill` as after Ctrl+C.
    signal.signal(signal.SIGTERM, signal.default_int_handler)
    unittest.main()
