"""Exercise backup-db with stubbed host commands and check the systemd units."""
import configparser
import os
from pathlib import Path
import subprocess
import tempfile
import time
import unittest

ROOT = Path(__file__).resolve().parents[2]
AWS = ROOT / "infra/aws"

STUB = r'''#!/usr/bin/env bash
set -eu
record() {
  echo "$1" >> events
  if [[ ",$FAIL," == *",$1,"* ]]; then exit 1; fi
}
case "$(basename "$0") $*" in
  mountpoint*) record mount ;;
  "aws s3 cp"*) echo "$4" > uploaded; record upload ;;
  "docker compose "*"pg_restore --list") record verify; grep -q dump ;;
  "docker compose "*"exec psql "*)
    input=$(cat)
    case "$input" in
      *pg_dump*) record dump; echo dump ;;
      *) exit 2 ;;
    esac ;;
  *) echo "unexpected invocation: $*" >&2; exit 2 ;;
esac
'''


class BackupDbTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        for tool in ("aws", "docker", "mountpoint"):
            (self.root / tool).write_text(STUB)
            (self.root / tool).chmod(0o700)
        script = (AWS / "backup-db").read_text()
        script = script.replace("/opt/agriscan", str(self.root)).replace("/run/agriscan-release.lock", "lock")
        script = script.replace("/etc/agriscan/release.conf", "./release.conf")
        script = script.replace("/srv/agriscan-db", str(self.root)).replace("flock -w 600", "flock -w 1")
        (self.root / "backup-db").write_text(script)
        (self.root / "bin").mkdir()
        (self.root / "bin/backup-lib.sh").write_text((AWS / "backup-lib.sh").read_text())
        (self.root / "backup-requests").mkdir()
        self.marker = self.root / "backup-requests/request"
        self.marker.write_text("2026-01-01T00:00:00Z\n")
        (self.root / "release.conf").write_text("AWS_REGION=test\nBACKUP_BUCKET=backups\n")
        (self.root / ".env.ec2").write_text("BACKUP_PASSWORD=" + "a" * 32 + "\nAPI_IMAGE=ecr/repo@sha256:" + "a" * 64 + "\n")

    def run_backup(self, *args, failure=""):
        env = dict(os.environ, PATH=f"{self.root}:{os.environ['PATH']}", FAIL=failure)
        return subprocess.run(["bash", "backup-db", *args], cwd=self.root, env=env, capture_output=True, text=True)

    def events(self):
        path = self.root / "events"
        return path.read_text().splitlines() if path.exists() else []

    def test_each_kind_uploads_under_its_prefix(self):
        for kind in ("on-demand", "daily", "weekly"):
            with self.subTest(kind=kind):
                (self.root / "events").write_text("")
                result = self.run_backup(kind)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertEqual(self.events(), ["mount", "dump", "verify", "upload"])
                self.assertRegex((self.root / "uploaded").read_text().strip(),
                                 rf"^s3://backups/{kind}/\d{{8}}T\d{{6}}Z\.dump$")
        self.assertFalse(list(self.root.glob("tmp.*")))

    def test_rejects_unknown_kind(self):
        for args in ((), ("pre-migration",), ("daily/../x",)):
            with self.subTest(args=args):
                result = self.run_backup(*args)
                self.assertEqual(result.returncode, 2)
                self.assertIn("usage", result.stderr)
        self.assertEqual(self.events(), [])
        self.assertTrue(self.marker.exists())

    def test_marker_is_consumed_before_the_dump(self):
        self.assertEqual(self.run_backup("on-demand").returncode, 0)
        self.assertFalse(self.marker.exists())

    def test_lock_timeout_keeps_the_marker_for_retry(self):
        holder = subprocess.Popen(["flock", "lock", "sleep", "5"], cwd=self.root)
        self.addCleanup(holder.wait)
        self.addCleanup(holder.kill)
        for _ in range(50):
            if (self.root / "lock").exists():
                break
            time.sleep(0.1)
        time.sleep(0.3)
        result = self.run_backup("on-demand")
        self.assertNotEqual(result.returncode, 0)
        self.assertTrue(self.marker.exists())
        self.assertEqual(self.events(), [])

    def test_failure_stops_before_upload(self):
        for failure in ("mount", "dump", "verify", "upload"):
            with self.subTest(failure=failure):
                (self.root / "events").write_text("")
                result = self.run_backup("daily", failure=failure)
                self.assertNotEqual(result.returncode, 0)
                self.assertEqual(self.events()[-1], failure)
                if failure != "upload":
                    self.assertNotIn("upload", self.events())

    def test_requires_release_env(self):
        (self.root / ".env.ec2").write_text("")
        self.assertNotEqual(self.run_backup("daily").returncode, 0)
        self.assertNotIn("dump", self.events())

    def test_rejects_malformed_password(self):
        (self.root / ".env.ec2").write_text("BACKUP_PASSWORD=short\n")
        result = self.run_backup("daily")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("Invalid backup password format", result.stderr)


class UnitTest(unittest.TestCase):
    def unit(self, name):
        parser = configparser.ConfigParser(interpolation=None, strict=True)
        parser.optionxform = str
        parser.read_string((AWS / "systemd" / name).read_text())
        return parser

    def test_service_runs_backup_db_with_instance_name(self):
        unit = self.unit("agriscan-backup@.service")
        self.assertEqual(unit["Service"]["Type"], "oneshot")
        self.assertEqual(unit["Service"]["ExecStart"], "/opt/agriscan/bin/backup-db %i")
        self.assertEqual(unit["Service"]["ProtectHome"], "true")
        self.assertNotIn("ProtectSystem", unit["Service"])
        self.assertIn("network-online.target", unit["Unit"]["After"])
        self.assertEqual(unit["Unit"]["Wants"], "network-online.target")

    def test_daily_runs_at_0200_bangkok(self):
        # 02:00 Asia/Bangkok (UTC+7, no DST) is 19:00 UTC.
        unit = self.unit("agriscan-backup-daily.timer")
        self.assertEqual(unit["Timer"]["OnCalendar"], "*-*-* 19:00:00 UTC")
        self.assertEqual(unit["Timer"]["Unit"], "agriscan-backup@daily.service")
        self.assertEqual(unit["Timer"]["Persistent"], "true")

    def test_weekly_runs_after_daily(self):
        unit = self.unit("agriscan-backup-weekly.timer")
        self.assertEqual(unit["Timer"]["OnCalendar"], "Sat *-*-* 19:30:00 UTC")
        self.assertEqual(unit["Timer"]["Unit"], "agriscan-backup@weekly.service")

    def test_path_unit_watches_the_compose_drop_box(self):
        unit = self.unit("agriscan-backup-on-demand.path")
        self.assertEqual(unit["Path"]["Unit"], "agriscan-backup@on-demand.service")
        marker = unit["Path"]["PathExists"]
        compose = (ROOT / "docker-compose.ec2.yml").read_text()
        self.assertIn(f"source: {Path(marker).parent}\n", compose)
        self.assertIn(f"BACKUP_REQUEST_FILE: /backup-requests/{Path(marker).name}", compose)
        script = (AWS / "backup-db").read_text()
        self.assertIn(f"rm -f {marker}", script)

    def test_every_unit_is_installable(self):
        for name in ("agriscan-backup-daily.timer", "agriscan-backup-weekly.timer", "agriscan-backup-on-demand.path"):
            self.assertIn("WantedBy", self.unit(name)["Install"])

    def test_install_docs_list_every_file(self):
        readme = (AWS / "README.md").read_text()
        units = [p.name for p in (AWS / "systemd").iterdir()]
        self.assertEqual(len(units), 4)
        self.assertIn("agriscan-backup@.service", readme)
        for item in ("backup-db", "backup-lib.sh", "backup-requests", *[u for u in units if "@" not in u]):
            self.assertIn(item, readme)


if __name__ == "__main__":
    unittest.main()
