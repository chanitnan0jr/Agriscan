"""Exercise the release script with isolated files and stubbed host commands."""
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[2]
OLD = "sha256:" + "a" * 64
NEW = "sha256:" + "b" * 64

STUB = r'''#!/usr/bin/env bash
set -eu
record() {
  echo "$1" >> events
  if [[ ",$FAIL," == *",$1,"* ]]; then exit 1; fi
}
case "$(basename "$0") $*" in
  mountpoint*) record mount ;;
  "aws ssm get-parameter"*) cat secrets ;;
  "aws ecr get-login-password") echo token ;;
  "aws s3 cp"*) record upload ;;
  "aws ecr batch-get-image"*) echo '{}' ;;
  "aws ecr put-image"*) record protect ;;
  "docker pull"*) record pull ;;
  "docker login"*) cat >/dev/null ;;
  "docker compose "*"config --quiet") record config ;;
  "docker compose "*"120 db") record db ;;
  "docker compose "*"120 api")
    if [[ "$(basename "$3")" == "rollback.env" ]]; then cp "$3" rollback-seen; record rollback; else record switch; fi ;;
  "docker compose "*"pg_restore --list") record verify; grep -q dump ;;
  "docker compose "*"goose -dir"*) record migrate ;;
  "docker compose "*"exec psql "*)
    input=$(cat)
    case "$input" in
      *pg_dump*) record dump; echo dump ;;
      *MAX*) echo 2 ;;
      *GRANT*) record grants ;;
      *) exit 2 ;;
    esac ;;
  curl*)
    if grep -q rollback events; then record restored; else record health; fi
    echo '{"status":"ok"}' ;;
  *) echo "unexpected invocation: $*" >&2; exit 2 ;;
esac
'''


class DeployTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        for tool in ("aws", "docker", "mountpoint", "curl"):
            (self.root / tool).write_text(STUB)
            (self.root / tool).chmod(0o700)
        script = (ROOT / "infra/aws/deploy").read_text()
        script = script.replace("/opt/agriscan", str(self.root)).replace("/run/agriscan-release.lock", "lock")
        script = script.replace("/etc/agriscan/release.conf", "./release.conf")
        (self.root / "deploy").write_text(script)
        (self.root / "release.conf").write_text(
            "REGISTRY_URL=ecr/repo\nSITE_URL=https://example.org\nAWS_REGION=test\n"
            "BACKUP_BUCKET=backups\nSNAPSHOT_BUCKET=snapshots\nSTACK_NAME=test\n")
        (self.root / "secrets").write_text("BACKUP_PASSWORD=" + "a"*32 + "\nMIGRATOR_PASSWORD=" + "b"*32 + "\n")
        (self.root / "db-grants.sql").write_text("GRANT")
        self.env = self.root / ".env.ec2"
        self.env.write_text(f"API_IMAGE=ecr/repo@{OLD}\nSCHEMA_VERSION=2\n")

    def deploy(self, failure=""):
        original = self.env.read_text() if self.env.exists() else None
        env = dict(os.environ, PATH=f"{self.root}:{os.environ['PATH']}", FAIL=failure)
        result = subprocess.run(["bash", "deploy", NEW], cwd=self.root, env=env, capture_output=True, text=True)
        self.assertEqual(result.returncode == 0, not failure, result.stderr)
        if failure:
            self.assertEqual(self.env.read_text() if self.env.exists() else None, original)
        self.assertFalse(list(self.root.glob(".release.*")))
        return (self.root / "events").read_text().splitlines()

    def test_success(self):
        events = self.deploy()
        self.assertEqual(events, ["mount", "config", "pull", "protect", "protect", "db", "dump", "verify",
                                  "upload", "migrate", "grants", "switch", "health"])
        self.assertIn(NEW, self.env.read_text())

    def test_failure_stops_release(self):
        for failure in ("mount", "dump", "verify", "upload", "migrate", "grants", "protect"):
            with self.subTest(failure=failure):
                (self.root / "events").write_text("")
                events = self.deploy(failure)
                self.assertEqual(events[-1], failure)
                self.assertNotIn("switch", events)
                if failure in ("protect", "dump", "verify", "upload"):
                    self.assertNotIn("migrate", events)

    def test_missing_digest_stops_before_migration(self):
        for content in ("SCHEMA_VERSION=2\n", "API_IMAGE=ecr/repo@sha256:short\nSCHEMA_VERSION=2\n"):
            with self.subTest(content=content):
                (self.root / "events").write_text("")
                self.env.write_text(content)
                env = dict(os.environ, PATH=f"{self.root}:{os.environ['PATH']}", FAIL="")
                result = subprocess.run(["bash", "deploy", NEW], cwd=self.root, env=env, capture_output=True, text=True)
                events = (self.root / "events").read_text().splitlines()
                self.assertEqual(result.returncode, 1)
                self.assertIn("nothing changed", result.stderr)
                for step in ("protect", "db", "dump", "migrate", "switch"):
                    self.assertNotIn(step, events)
                self.assertEqual(self.env.read_text(), content)

    def test_health_failure(self):
        self.assertEqual(self.deploy("health")[-3:], ["rollback", "restored", "protect"])

    def test_rollback_uses_current_secrets_and_old_image(self):
        (self.root / "secrets").write_text("BACKUP_PASSWORD=" + "a"*32 + "\nMIGRATOR_PASSWORD=" + "b"*32 + "\nJWT_SECRET=rotated\n")
        self.env.write_text(f"JWT_SECRET=stale\nAPI_IMAGE=ecr/repo@{OLD}\nSCHEMA_VERSION=2\n")
        self.deploy("health")
        seen = (self.root / "rollback-seen").read_text().splitlines()
        self.assertIn("JWT_SECRET=rotated", seen)
        self.assertNotIn("JWT_SECRET=stale", seen)
        self.assertEqual([line for line in seen if line.startswith("API_IMAGE=")], [f"API_IMAGE=ecr/repo@{OLD}"])
        self.assertIn("SCHEMA_VERSION=2", seen)

    def test_rollback_failure(self):
        self.assertEqual(self.deploy("switch,rollback")[-1], "rollback")

    def test_schema_change(self):
        self.env.write_text(self.env.read_text().replace("VERSION=2", "VERSION=1"))
        self.assertNotIn("rollback", self.deploy("health"))

    def test_first_deploy(self):
        self.env.unlink()
        self.assertNotIn("rollback", self.deploy("switch"))


if __name__ == "__main__":
    unittest.main()
