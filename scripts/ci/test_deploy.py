"""Exercise the release script with isolated files and stubbed host commands."""
import fcntl
import json
import os
from pathlib import Path
import shutil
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
  "install -d -o 10001 -g 10001 -m 0700 "*) record install; mkdir -p "${@: -1}" ;;
  "aws ssm get-parameter"*) cat secrets ;;
  "aws ecr get-login-password") echo token ;;
  "aws s3 cp"*) record upload ;;
  "aws ecr batch-get-image"*) echo '{}' ;;
  "aws ecr put-image"*) record protect ;;
  "docker pull"*) record pull ;;
  "docker login"*) cat >/dev/null ;;
  "docker compose "*"config --quiet") grep -q "^API_IMAGE=ecr/repo@sha256:" "$3"; record config ;;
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
        for tool in ("aws", "docker", "mountpoint", "curl", "install"):
            (self.root / tool).write_text(STUB)
            (self.root / tool).chmod(0o700)
        script = (ROOT / "infra/aws/deploy").read_text()
        self.assertIn("lock_file=/run/agriscan-release.lock\nlock_wait=120\n", script)
        script = script.replace("/opt/agriscan", str(self.root)).replace("/run/agriscan-release.lock", "lock")
        script = script.replace("/etc/agriscan/release.conf", "./release.conf")
        script = script.replace("lock_wait=120", "lock_wait=1")
        (self.root / "deploy").write_text(script)
        (self.root / "bin").mkdir()
        (self.root / "bin/backup-lib.sh").write_text((ROOT / "infra/aws/backup-lib.sh").read_text())
        (self.root / "release.conf").write_text(
            "REGISTRY_URL=ecr/repo\nSITE_URL=https://example.org\nAWS_REGION=test\n"
            "BACKUP_BUCKET=backups\nSNAPSHOT_BUCKET=snapshots\nSTACK_NAME=test\n")
        (self.root / "secrets").write_text("BACKUP_PASSWORD=" + "a"*32 + "\nMIGRATOR_PASSWORD=" + "b"*32 + "\n")
        (self.root / "db-grants.sql").write_text("GRANT")
        self.env = self.root / ".env.ec2"
        self.env.write_text(f"API_IMAGE=ecr/repo@{OLD}\nSCHEMA_VERSION=2\n")

    def deploy(self, failure="", restored=False):
        original = self.env.read_text() if self.env.exists() else None
        env = dict(os.environ, PATH=f"{self.root}:{os.environ['PATH']}", FAIL=failure)
        result = subprocess.run(["bash", "deploy", NEW], cwd=self.root, env=env, capture_output=True, text=True)
        self.assertEqual(result.returncode == 0, not failure, result.stderr)
        if failure and not restored:
            self.assertEqual(self.env.read_text() if self.env.exists() else None, original)
        self.assertFalse(list(self.root.glob(".release.*")))
        return (self.root / "events").read_text().splitlines()

    def test_success(self):
        events = self.deploy()
        self.assertEqual(events, ["mount", "install", "config", "pull", "protect", "protect", "db", "dump", "verify",
                                  "upload", "migrate", "grants", "switch", "health"])
        self.assertIn(NEW, self.env.read_text())

    def test_failure_stops_release(self):
        for failure in ("mount", "install", "dump", "verify", "upload", "migrate", "grants", "protect"):
            with self.subTest(failure=failure):
                (self.root / "events").write_text("")
                events = self.deploy(failure)
                self.assertEqual(events[-1], failure)
                self.assertNotIn("switch", events)
                if failure in ("protect", "dump", "verify", "upload"):
                    self.assertNotIn("migrate", events)

    def test_drop_box_is_created_before_any_compose_call(self):
        events = self.deploy()
        self.assertLess(events.index("install"), events.index("config"))
        self.assertTrue((self.root / "backup-requests").is_dir())

    def test_lock_timeout_keeps_the_current_release(self):
        original = self.env.read_text()
        env = dict(os.environ, PATH=f"{self.root}:{os.environ['PATH']}", FAIL="")
        with (self.root / "lock").open("w") as holder:
            fcntl.flock(holder, fcntl.LOCK_EX | fcntl.LOCK_NB)
            result = subprocess.run(["bash", "deploy", NEW], cwd=self.root, env=env,
                                    capture_output=True, text=True, timeout=5)
        self.assertEqual(result.returncode, 1)
        self.assertFalse((self.root / "events").exists())
        self.assertFalse(list(self.root.glob(".release.*")))
        self.assertEqual(self.env.read_text(), original)
        self.assertIn("Could not acquire lock within 1 seconds", result.stderr)

    def test_missing_backup_lib_stops_before_any_change(self):
        (self.root / "bin/backup-lib.sh").unlink()
        original = self.env.read_text()
        env = dict(os.environ, PATH=f"{self.root}:{os.environ['PATH']}", FAIL="")
        result = subprocess.run(["bash", "deploy", NEW], cwd=self.root, env=env, capture_output=True, text=True)
        self.assertEqual(result.returncode, 1)
        self.assertIn("backup-lib.sh", result.stderr)
        self.assertFalse((self.root / "events").exists())
        self.assertEqual(self.env.read_text(), original)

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
        self.assertEqual(self.deploy("health", restored=True)[-3:], ["rollback", "restored", "protect"])

    def test_rollback_uses_current_secrets_and_old_image(self):
        (self.root / "secrets").write_text("BACKUP_PASSWORD=" + "a"*32 + "\nMIGRATOR_PASSWORD=" + "b"*32 + "\nJWT_SECRET=rotated\n")
        self.env.write_text(f"JWT_SECRET=stale\nAPI_IMAGE=ecr/repo@{OLD}\nSCHEMA_VERSION=2\n")
        self.deploy("health", restored=True)
        seen = (self.root / "rollback-seen").read_text().splitlines()
        self.assertIn("JWT_SECRET=rotated", seen)
        self.assertNotIn("JWT_SECRET=stale", seen)
        self.assertEqual([line for line in seen if line.startswith("API_IMAGE=")], [f"API_IMAGE=ecr/repo@{OLD}"])
        self.assertIn("SCHEMA_VERSION=2", seen)

    def test_healthy_rollback_persists_rotated_backup_password(self):
        self.env.write_text(self.env.read_text() + "BACKUP_PASSWORD=" + "c"*32 + "\n")
        self.env.chmod(0o600)
        self.deploy("health", restored=True)
        self.assertEqual(self.env.read_text(), (self.root / "rollback-seen").read_text())
        self.assertIn("BACKUP_PASSWORD=" + "a"*32, self.env.read_text().splitlines())
        self.assertEqual(self.env.stat().st_mode & 0o777, 0o600)

    def test_rollback_failure(self):
        self.assertEqual(self.deploy("switch,rollback")[-1], "rollback")

    def test_schema_change(self):
        self.env.write_text(self.env.read_text().replace("VERSION=2", "VERSION=1"))
        self.assertNotIn("rollback", self.deploy("health"))

    def test_first_deploy(self):
        self.env.unlink()
        self.assertEqual(self.deploy()[-2:], ["switch", "health"])
        self.assertIn(f"API_IMAGE=ecr/repo@{NEW}", self.env.read_text().splitlines())
        self.assertIn("SCHEMA_VERSION=2", self.env.read_text().splitlines())

    def test_failed_first_deploy_has_nothing_to_roll_back_to(self):
        self.env.unlink()
        self.assertNotIn("rollback", self.deploy("switch"))

    def refuse(self, secret_lines):
        """Deploys with these lines in production-env and returns the message, which must come before any pull."""
        (self.root / "secrets").write_text("".join(f"{name}={'a' * 32}\n" for name in (
            "POSTGRES_PASSWORD", "APP_PASSWORD", "MIGRATOR_PASSWORD", "BACKUP_PASSWORD", "ORIGIN_VERIFY_SECRET"))
            + secret_lines + "\n")
        (self.root / "events").unlink(missing_ok=True)
        original = self.env.read_text()
        env = dict(os.environ, PATH=f"{self.root}:{os.environ['PATH']}", FAIL="")
        result = subprocess.run(["bash", "deploy", NEW], cwd=self.root, env=env, capture_output=True, text=True)
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertEqual((self.root / "events").read_text().split(), ["mount", "install"])
        self.assertEqual(self.env.read_text(), original)
        self.assertFalse(list(self.root.glob(".release.*")))
        self.assertEqual(result.stdout, "")
        return result.stderr

    def test_a_dollar_outside_single_quotes_stops_the_deploy(self):
        for line in ("SMTP_PASSWORD=ab$leak", 'SMTP_PASSWORD="ab$leak"', "SMTP_PASSWORD=ab${leak", "SMTP_PASSWORD=ab$HOME",
                     " export SMTP_PASSWORD = ab$leak", "SMTP_PASSWORD='ab'$leak", "SMTP_PASSWORD=leak$", "SMTP_PASSWORD=ab #leak"):
            with self.subTest(line):
                self.assertEqual(self.refuse(line), "Put the value in single quotes in production-env, "
                                 "Compose changes a $ or a # in it: SMTP_PASSWORD\n")
        self.assertIn(": JWT_SECRET SMTP_PASSWORD\n", self.refuse("JWT_SECRET=a$b\nMAIL_FROM=a\nSMTP_PASSWORD=$c"))

    def test_values_that_compose_keeps_are_deployed(self):
        lines = ["SMTP_PASSWORD='ab$cd #e'", "JWT_SECRET='a$b' # from $vault", "# costs $5", "",
                 "MAIL_FROM=a@b.example", "GOOGLE_CLIENT_SECRET=a#b"]
        with (self.root / "secrets").open("a") as secrets:
            secrets.write("\n".join(["", *lines, ""]))
        self.assertIn("switch", self.deploy())
        self.assertLessEqual(set(lines), set(self.env.read_text().splitlines()))

    def test_messages_of_compose_stay_out_of_the_log(self):
        docker = shutil.which("docker")
        if not docker or subprocess.run([docker, "compose", "version"], capture_output=True).returncode:
            self.skipTest("docker compose is not installed")
        (self.root / "docker").unlink()
        (self.root / "docker").symlink_to(docker)
        shutil.copyfile(ROOT / "docker-compose.ec2.yml", self.root / "docker-compose.ec2.yml")
        self.assertEqual(self.refuse("JWT_SECRET='it'leak's'"), "Compose rejected production-env; check the parameter\n")
        self.assertEqual(self.refuse("SMTP_PASSWORD=ab"),
                         "Compose rejected production-env; missing: JWT_SECRET; check the parameter\n")
        # What the script lets through reaches the program whole.
        with (self.root / "secrets").open("a") as secrets:
            secrets.write("API_IMAGE=x\nJWT_SECRET='a$b #c' # from $vault\nGOOGLE_CLIENT_SECRET=a#b\n")
        config = subprocess.run([docker, "compose", "--env-file", "secrets", "-f", "docker-compose.ec2.yml", "config",
                                 "--format", "json"], cwd=self.root, capture_output=True, text=True, check=True)
        api = json.loads(config.stdout)["services"]["api"]["environment"]
        self.assertEqual((api["JWT_SECRET"], api["GOOGLE_CLIENT_SECRET"]), ("a$$b #c", "a#b"))  # config writes $ as $$


if __name__ == "__main__":
    unittest.main()
