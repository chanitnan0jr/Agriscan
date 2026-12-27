import fcntl
import hashlib
import json
import subprocess
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from snapshot import prepare, verify


class PublishSnapshotTest(unittest.TestCase):
    def test_lock_timeout_stops_publication(self):
        aws = Path(__file__).resolve().parents[2] / "infra/aws"
        with TemporaryDirectory() as tmp:
            script = (aws / "publish-snapshot").read_text()
            self.assertIn("lock_file=/run/agriscan-release.lock\nlock_wait=120\n", script)
            script = script.replace("/opt/agriscan", tmp).replace("/run/agriscan-release.lock", "lock")
            script = script.replace("/etc/agriscan/release.conf", "./release.conf")
            script = script.replace("lock_wait=120", "lock_wait=1")
            with (Path(tmp) / "lock").open("w") as holder:
                fcntl.flock(holder, fcntl.LOCK_EX | fcntl.LOCK_NB)
                result = subprocess.run(["bash", "-c", script], cwd=tmp, capture_output=True, text=True, timeout=5)
        self.assertEqual(result.returncode, 1)
        self.assertEqual(result.stderr.strip(), "Could not acquire lock within 1 seconds")


class SnapshotTest(unittest.TestCase):
    base = "https://cdn.example.org/public/v2"

    def setUp(self):
        counts = dict(sample_count=3, positive_count=2, positive_pct=66.7)
        self.payload = dict(
            schema_version=2, snapshot_id="abc", generated_at="2026-01-01T00:00:00Z",
            expires_at="2100-01-01T00:00:00Z", weather=None, data_through="2025-12-31T00:00:00Z",
            sections=dict(
                kpis=dict(total_samples=3, positive_samples=2, positive_pct=66.7,
                          provinces_covered=1, active_toxins_detected=2),
                filter_options=dict(commodities=["Rice"], regions=["Central"], provinces=["Bangkok"],
                                    date_range={"from": "2025-12-03", "to": "2025-12-21"}),
                regional=dict(provinces=[dict(province="Bangkok", region="Central", dominant_toxin="a",
                                              dominant_commodity="Rice", **counts)],
                              regions=[dict(region="Central", **counts)], suppressed_count=0),
                commodities=dict(distribution=[dict(commodity="Rice", **counts)], suppressed_count=0),
                toxins=dict(distribution=[
                    dict(toxin_code="a", label="A", tested_count=3, positive_count=2, positive_pct=66.7),
                    dict(toxin_code="b", label="B", tested_count=2, positive_count=1, positive_pct=50),
                ]),
                heatmap=dict(cells=[dict(region="Central", commodity="Rice", **counts)],
                             regions=["Central"], commodities=["Rice"]),
                co_contamination=dict(
                    summary=dict(avg_toxins_per_sample=1.5, pct_two_plus=50, pct_three_plus=0, most_common_pair="a + b"),
                    intersections=[dict(toxins=["a"], sample_count=1, pct=50),
                                   dict(toxins=["a", "b"], sample_count=1, pct=50)],
                    toxins_per_sample={"1": 1, "2": 1, "3": 0, "4+": 0},
                    network=dict(nodes=[dict(id="a", label="A", frequency=2), dict(id="b", label="B", frequency=1)],
                                 links=[dict(source="a", target="b", value=1)]),
                ),
            ),
        )
        self.sections = self.payload["sections"]
        self.manifest = {key: self.payload[key] for key in ("schema_version", "snapshot_id", "generated_at", "expires_at")}
        self.manifest["snapshot_url"] = "/public/v2/versions/abc.json"

    def check(self, started=0, base=None):
        raw = json.dumps(self.payload).encode()
        self.manifest.setdefault("checksum_sha256", hashlib.sha256(raw).hexdigest())
        files = {self.base + "/manifest.json": json.dumps(self.manifest), self.base + "/versions/abc.json": raw}
        with patch("snapshot.time.time", return_value=1800000000):
            verify(base or self.base, started, files.__getitem__)

    def set_field(self, path, value):
        target = self.payload
        for key in path[:-1]:
            target = target[key]
        target[path[-1]] = value

    def test_valid(self):
        self.check()

    def test_empty_and_without_positives(self):
        for total in (0, 3):
            with self.subTest(total=total):
                self.setUp()
                self.payload["data_through"] = None
                self.sections["filter_options"]["date_range"] = None
                self.sections["kpis"].update(total_samples=total, positive_samples=0, positive_pct=0,
                                             active_toxins_detected=0, provinces_covered=0)
                for field in ("provinces", "regions", "commodities"):
                    self.sections["filter_options"][field] = []
                self.sections["regional"].update(provinces=[], regions=[])
                self.sections["commodities"]["distribution"] = []
                self.sections["heatmap"].update(cells=[], regions=[], commodities=[])
                self.sections["toxins"]["distribution"] = ([
                    dict(toxin_code="a", label="A", tested_count=3, positive_count=0, positive_pct=0)
                ] if total else [])
                self.sections["co_contamination"].update(
                    summary=dict(avg_toxins_per_sample=0, pct_two_plus=0, pct_three_plus=0, most_common_pair="None"),
                    intersections=[], toxins_per_sample={"1": 0, "2": 0, "3": 0, "4+": 0},
                    network=dict(nodes=[], links=[]),
                )
                self.check()

    def test_partition_with_missing_classifications(self):
        # A sample with missing labels appears in the KPI but has no group.
        self.sections["kpis"].update(total_samples=4, positive_samples=2, positive_pct=50)
        self.check()
        self.setUp()
        self.sections["regional"]["regions"] = []
        self.sections["regional"]["provinces"][0]["region"] = ""
        self.sections["filter_options"]["regions"] = []
        self.sections["heatmap"].update(cells=[], regions=[], commodities=[])
        self.check()

    def test_prepare(self):
        with TemporaryDirectory() as tmp:
            directory = Path(tmp)
            raw = json.dumps(self.payload).encode()
            (directory / "payload.json").write_bytes(raw)
            with patch("snapshot.time.time", return_value=1800000000):
                self.assertEqual(prepare(directory, 0), "v2/versions/abc.json")
            manifest = json.loads((directory / "manifest.json").read_text())
            self.assertEqual(manifest["snapshot_id"], "abc")
            self.assertEqual(manifest["checksum_sha256"], hashlib.sha256(raw).hexdigest())

    def test_before_publication(self):
        for row in ({"positive_count": 2, "positive_pct": 66.7},
                    {"sample_count": 3, "positive_count": 2, "positive_pct": 0}):
            self.sections["regional"]["regions"] = [dict(region="Central", **row)]
            with TemporaryDirectory() as tmp:
                directory = Path(tmp)
                (directory / "payload.json").write_text(json.dumps(self.payload))
                with self.assertRaises(ValueError):
                    prepare(directory, 0)
                self.assertFalse((directory / "manifest.json").exists())

    def test_invalid_endpoint_or_path(self):
        for base in ("http://cdn.example.org/public/v2", "https:///public/v2", "https://cdn.example.org/v1",
                     self.base + "?suffix=/v2", self.base + "#/v2"):
            with self.subTest(base=base), self.assertRaisesRegex(ValueError, "HTTPS v2 endpoint"):
                self.check(base=base)
        for url in ("//example.com", "/public/v2/versions/def.json", "/public/v2/versions/abc.json?x=1"):
            with self.subTest(url=url), self.assertRaisesRegex(ValueError, "version path"):
                self.manifest["snapshot_url"] = url
                self.check()

    def test_checksum(self):
        self.manifest["checksum_sha256"] = "0" * 64
        with self.assertRaisesRegex(ValueError, "checksum"):
            self.check()

    def test_schema_versions(self):
        for side in ("manifest", "payload"):
            for version in (1, "2", 2.0):
                with self.subTest(side=side, version=version), self.assertRaisesRegex(ValueError, "version or ID"):
                    self.setUp()
                    getattr(self, side)["schema_version"] = version
                    self.check()

    def test_invalid_manifest_id(self):
        for value in ("", "abc/def", "../abc", 7):
            with self.subTest(value=value), self.assertRaisesRegex(ValueError, "snapshot ID"):
                self.manifest["snapshot_id"] = value
                self.check()

    def test_payload_id(self):
        self.payload["snapshot_id"] = "different"
        with self.assertRaisesRegex(ValueError, "version or ID"):
            self.check()

    def test_stale(self):
        with self.assertRaisesRegex(ValueError, "stale"):
            self.check(2000000000)

    def test_times(self):
        for key, bad in (("expires_at", "2000-01-01T00:00:00Z"),
                         ("generated_at", "2099-01-01T00:00:00Z"),
                         ("generated_at", "2026-01-01T00:00:00"),
                         ("data_through", "2025-12-31")):
            with self.subTest(key=key, bad=bad), self.assertRaises(ValueError):
                self.setUp()
                self.payload[key] = bad
                self.check()
        self.setUp()
        self.payload["generated_at"] = "2026-01-02T00:00:00Z"
        with self.assertRaisesRegex(ValueError, "timestamps disagree"):
            self.check()

    def test_timestamp_format(self):
        for value, message in (("2025-12-31 00:00:00Z", "invalid snapshot timestamp"),
                               ("2025-12-31T00:00:00", "invalid snapshot timestamp offset")):
            with self.subTest(value=value), self.assertRaisesRegex(ValueError, f"^{message}$"):
                self.setUp()
                self.payload["data_through"] = value
                self.check()

    def test_exact_fields(self):
        paths = [
            (), ("sections",), ("sections", "kpis"), ("sections", "filter_options"),
            ("sections", "filter_options", "date_range"), ("sections", "regional"),
            ("sections", "regional", "regions", 0), ("sections", "regional", "provinces", 0),
            ("sections", "commodities"), ("sections", "commodities", "distribution", 0),
            ("sections", "toxins"), ("sections", "toxins", "distribution", 0),
            ("sections", "heatmap"), ("sections", "heatmap", "cells", 0),
            ("sections", "co_contamination"), ("sections", "co_contamination", "summary"),
            ("sections", "co_contamination", "toxins_per_sample"), ("sections", "co_contamination", "intersections", 0),
            ("sections", "co_contamination", "network"), ("sections", "co_contamination", "network", "nodes", 0),
            ("sections", "co_contamination", "network", "links", 0),
        ]
        for path in paths:
            with self.subTest(path=path), self.assertRaisesRegex(ValueError, "public fields"):
                self.setUp()
                self.set_field((*path, "extra"), 0)
                self.check()
        self.setUp()
        self.manifest["extra"] = 0
        with self.assertRaisesRegex(ValueError, "public fields"):
            self.check()

    def test_invalid_section_values(self):
        for path, value, message in (
            (("filter_options", "regions"), {}, "expected a list for regions"),
            (("filter_options", "commodities"), [None], "expected strings in commodities"),
            (("filter_options", "regions"), [None], "expected strings in regions"),
            (("filter_options", "provinces"), [None], "expected strings in provinces"),
            (("filter_options", "date_range", "from"), "2025-12-22", "invalid date_range"),
            (("filter_options", "date_range", "from"), "20251203", "invalid date_range"),
            (("filter_options", "date_range", "to"), "20251221", "invalid date_range"),
            (("toxins", "distribution", 1, "toxin_code"), "", "invalid toxin_code"),
            (("toxins", "distribution", 1, "label"), None, "invalid label"),
            (("regional", "provinces", 0, "province"), "", "invalid province"),
            (("regional", "provinces", 0, "region"), 0, "invalid region"),
            (("regional", "provinces", 0, "dominant_toxin"), "", "invalid dominant_toxin"),
            (("regional", "provinces", 0, "dominant_commodity"), None, "invalid dominant_commodity"),
            (("heatmap", "regions"), [None], "expected strings in regions"),
            (("heatmap", "commodities"), [None], "expected strings in commodities"),
            (("heatmap", "cells", 0, "region"), "", "invalid region"),
            (("heatmap", "cells", 0, "commodity"), None, "invalid commodity"),
            (("co_contamination", "summary", "most_common_pair"), "", "invalid most_common_pair"),
            (("co_contamination", "summary", "pct_three_plus"), 50, "percentage disagrees with counts"),
            (("co_contamination", "network", "nodes", 0, "id"), "", "invalid id"),
            (("co_contamination", "network", "nodes", 0, "label"), None, "invalid label"),
            (("co_contamination", "network", "links", 0, "source"), "", "invalid source"),
            (("co_contamination", "network", "links", 0, "target"), None, "invalid target"),
        ):
            with self.subTest(path=path, value=value), self.assertRaisesRegex(ValueError, f"^{message}$"):
                self.setUp()
                self.set_field(("sections", *path), value)
                self.check()

    def test_invalid_counts(self):
        for path in (("kpis", "total_samples"), ("kpis", "positive_samples"), ("kpis", "provinces_covered"),
                     ("kpis", "active_toxins_detected"), ("regional", "regions", 0, "sample_count"),
                     ("regional", "provinces", 0, "positive_count"), ("commodities", "suppressed_count"),
                     ("toxins", "distribution", 0, "tested_count"), ("heatmap", "cells", 0, "positive_count"),
                     ("co_contamination", "intersections", 0, "sample_count"), ("co_contamination", "toxins_per_sample", "1"),
                     ("co_contamination", "network", "nodes", 0, "frequency"),
                     ("co_contamination", "network", "links", 0, "value")):
            for bad in (None, -1, 1.5, True):
                with self.subTest(path=path, bad=bad), self.assertRaisesRegex(ValueError, "count"):
                    self.setUp()
                    self.set_field(("sections", *path), bad)
                    self.check()

    def test_invalid_percentages(self):
        for path in (("kpis", "positive_pct"), ("regional", "regions", 0, "positive_pct"),
                     ("toxins", "distribution", 0, "positive_pct"), ("heatmap", "cells", 0, "positive_pct"),
                     ("co_contamination", "intersections", 0, "pct"), ("co_contamination", "summary", "pct_two_plus")):
            for bad in (None, -1, 101, "50", 1):
                with self.subTest(path=path, bad=bad), self.assertRaisesRegex(ValueError, "percentage"):
                    self.setUp()
                    self.set_field(("sections", *path), bad)
                    self.check()

    def test_heatmap_requires_positive_count(self):
        del self.sections["heatmap"]["cells"][0]["positive_count"]
        with self.assertRaisesRegex(ValueError, "public fields"):
            self.check()

    def test_co_contamination_requires_numeric_average(self):
        self.sections["co_contamination"]["summary"]["avg_toxins_per_sample"] = None
        with self.assertRaisesRegex(ValueError, "avg_toxins_per_sample"):
            self.check()

    def test_hidden_groups_are_refused(self):
        for path in (("kpis",), ("co_contamination", "summary"), ("co_contamination", "toxins_per_sample")):
            with self.subTest(path=path), self.assertRaisesRegex(ValueError, "public fields"):
                self.setUp()
                self.set_field(("sections", *path), None)
                self.check()
        for field in ("regional", "commodities"):
            with self.subTest(field=field), self.assertRaisesRegex(ValueError, "suppressed_count"):
                self.setUp()
                self.sections[field]["suppressed_count"] = 2
                self.check()

    def test_positives_do_not_exceed_samples(self):
        for path, key in ((("kpis",), "positive_samples"), (("regional", "regions", 0), "positive_count"),
                          (("toxins", "distribution", 0), "positive_count"), (("heatmap", "cells", 0), "positive_count")):
            with self.subTest(path=path), self.assertRaisesRegex(ValueError, "positive count"):
                self.setUp()
                self.set_field(("sections", *path, key), 4)
                self.check()

    def test_toxin_counts_do_not_exceed_lab_totals(self):
        for tested, positive, pct in ((4, 1, 25), (3, 3, 100)):
            with self.subTest(tested=tested, positive=positive), self.assertRaisesRegex(ValueError, "^toxin count exceeds lab total$"):
                self.setUp()
                self.sections["toxins"]["distribution"][1].update(tested_count=tested, positive_count=positive, positive_pct=pct)
                self.check()

    def test_partition_totals(self):
        for path in (("regional", "regions"), ("regional", "provinces"),
                     ("commodities", "distribution"), ("heatmap", "cells")):
            for samples, positive, pct in ((4, 2, 50), (3, 1, 33.3), (2, 0, 0)):
                with self.subTest(path=path, samples=samples, positive=positive), self.assertRaisesRegex(ValueError, "partition totals"):
                    self.setUp()
                    self.sections[path[0]][path[1]][0].update(sample_count=samples, positive_count=positive, positive_pct=pct)
                    self.check()

    def test_geographic_breakdown(self):
        for path, value, message in (
            (("regional", "provinces", 0, "region"), "Unknown", "province refers to an unknown region"),
            (("regional", "provinces", 1, "region"), "Central", "inconsistent partition totals"),
            (("heatmap", "cells", 0, "region"), "Unknown", "heatmap refers to an unknown region"),
            (("heatmap", "cells", 0, "commodity"), "Unknown", "heatmap refers to an unknown commodity"),
        ):
            self.setUp()
            north = dict(region="Northern", sample_count=1, positive_count=0, positive_pct=0)
            self.sections["kpis"].update(total_samples=4, positive_pct=50, provinces_covered=2)
            self.sections["filter_options"]["regions"].append("Northern")
            self.sections["filter_options"]["provinces"].append("Chiang Mai")
            self.sections["regional"]["regions"].append(north)
            self.sections["regional"]["provinces"].append(
                dict(province="Chiang Mai", dominant_toxin="None", dominant_commodity="Rice", **north))
            self.sections["commodities"]["distribution"][0].update(sample_count=4, positive_pct=50)
            self.sections["heatmap"]["regions"].append("Northern")
            self.sections["heatmap"]["cells"].append(dict(commodity="Rice", **north))
            with self.subTest(path=path, value=value), self.assertRaisesRegex(ValueError, f"^{message}$"):
                self.set_field(("sections", *path), value)
                self.check()

    def test_kpi_and_bucket_totals(self):
        for path in (("kpis", "active_toxins_detected"), ("kpis", "provinces_covered"),
                     ("co_contamination", "toxins_per_sample", "1")):
            with self.subTest(path=path), self.assertRaisesRegex(ValueError, "KPI|bucket totals"):
                self.setUp()
                self.set_field(("sections", *path), 0)
                self.check()

    def test_intersections_cannot_exceed_bucket_or_toxin_totals(self):
        for field, value, message in (("sample_count", 2, "toxin bucket"), ("toxins", ["b"], "toxin positives")):
            with self.subTest(field=field), self.assertRaisesRegex(ValueError, message):
                self.setUp()
                single = self.sections["co_contamination"]["intersections"][0]
                single[field] = value
                single["pct"] = single["sample_count"] * 50
                self.check()

    def test_invalid_intersection_toxins(self):
        for toxins, message in (([None], "expected strings in toxins"), ([], "intersection has no toxins")):
            with self.subTest(toxins=toxins), self.assertRaisesRegex(ValueError, f"^{message}$"):
                self.setUp()
                self.sections["co_contamination"]["intersections"].append(dict(toxins=toxins, sample_count=0, pct=0))
                self.check()


if __name__ == "__main__":
    unittest.main()
