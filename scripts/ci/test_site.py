#!/usr/bin/env python3
"""Runs the steps of CI and "Deploy frontend" that keep a site with an old snapshot URL from being published."""

import os
import subprocess
import tempfile
import unittest
from pathlib import Path

import yaml

WORKFLOWS = Path(__file__).resolve().parents[2] / ".github/workflows"


def step(workflow, job, name):
    steps = yaml.safe_load((WORKFLOWS / workflow).read_text())["jobs"][job]["steps"]
    return next(s["run"] for s in steps if s.get("name") == name)


class SiteTest(unittest.TestCase):
    def deploy(self, built, now):
        with tempfile.TemporaryDirectory() as root:
            dist = Path(root) / "dist"
            dist.mkdir()

            def run(script, **env):
                return subprocess.run(["bash", "-e", "-c", script], cwd=root, env=dict(os.environ, **env),
                                      capture_output=True, text=True)

            if built is not None:
                recorded = run(step("ci.yml", "frontend", "Record the snapshot URL in the site"), VITE_SNAPSHOT_URL=built)
                self.assertEqual(recorded.returncode, 0, recorded.stderr)
            result = run(step("deploy-frontend.yml", "deploy", "Refuse a site built with another snapshot URL"), SNAPSHOT_URL=now)
            return result, list(dist.iterdir())

    def test_same_url_goes_on_and_leaves_no_file_to_publish(self):
        for url in ("https://cdn.example.test/v2.json", ""):  # without a URL the page says so itself
            with self.subTest(url=url):
                result, files = self.deploy(url, url)
                self.assertEqual((result.returncode, files), (0, []), result.stderr)

    def test_other_url_is_refused(self):
        for built, now in (("", "https://new.test/a"), ("https://old.test/a", ""), ("https://new.test/a", "https://new.test/a/b")):
            with self.subTest(built=built, now=now):
                result, _ = self.deploy(built, now)
                self.assertEqual(result.returncode, 1)
                self.assertIn(f"'{built}', now it is '{now}'. Run CI for this commit again", result.stderr)

    def test_artifact_without_a_record_is_refused(self):
        result, _ = self.deploy(None, "")
        self.assertEqual(result.returncode, 1)
        self.assertIn("'not recorded', now it is ''. Run CI for this commit again", result.stderr)

    def test_both_steps_read_the_same_variable(self):
        variable = "${{ vars.SNAPSHOT_URL }}"
        frontend = yaml.safe_load((WORKFLOWS / "ci.yml").read_text())["jobs"]["frontend"]
        self.assertEqual(frontend["env"]["VITE_SNAPSHOT_URL"], variable)
        self.assertFalse([s for s in frontend["steps"] if "VITE_SNAPSHOT_URL" in s.get("env", {})])
        deploy = yaml.safe_load((WORKFLOWS / "deploy-frontend.yml").read_text())["jobs"]["deploy"]["steps"]
        self.assertEqual([s["env"] for s in deploy if "snapshot-url.txt" in str(s)], [{"SNAPSHOT_URL": variable}])

    def test_order_of_the_steps(self):
        """The record is made after the build and before the upload, the check before the first call to AWS."""
        def index(steps, text):
            return next(i for i, s in enumerate(steps) if text in str(s))
        ci = yaml.safe_load((WORKFLOWS / "ci.yml").read_text())["jobs"]["frontend"]["steps"]
        self.assertLess(index(ci, "verify.sh frontend"), index(ci, "> dist/snapshot-url.txt"))
        self.assertLess(index(ci, "> dist/snapshot-url.txt"), index(ci, "upload-artifact"))
        deploy = yaml.safe_load((WORKFLOWS / "deploy-frontend.yml").read_text())["jobs"]["deploy"]["steps"]
        self.assertLess(index(deploy, "download-artifact"), index(deploy, "cat dist/snapshot-url.txt"))
        self.assertLess(index(deploy, "cat dist/snapshot-url.txt"), index(deploy, "configure-aws-credentials"))


if __name__ == "__main__":
    unittest.main()
