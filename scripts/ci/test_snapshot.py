import hashlib
import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from snapshot import prepare, verify


class SnapshotTest(unittest.TestCase):
    base = "https://cdn.example.org/public/v2"

    def setUp(self):
        self.payload = dict(schema_version=2, snapshot_id="abc", generated_at="2026-01-01T00:00:00Z",
                            expires_at="2100-01-01T00:00:00Z", weather=None, data_through=None,
                            sections=dict(kpis=None, filter_options=dict(commodities=[], regions=[], provinces=[], date_range=None),
                                          regional=dict(provinces=[], regions=[], suppressed_count=None),
                                          commodities=dict(distribution=[], suppressed_count=None),
                                          toxins=dict(distribution=[]), heatmap=dict(cells=[], regions=[], commodities=[]),
                                          co_contamination=dict(summary=None, intersections=[], toxins_per_sample=[],
                                                                network=dict(nodes=[], links=[]))))
        self.manifest = {key: self.payload[key] for key in ("schema_version", "snapshot_id", "generated_at", "expires_at")}
        self.manifest["snapshot_url"] = "/public/v2/versions/abc.json"

    def check(self, started=0):
        raw = json.dumps(self.payload).encode()
        self.manifest.setdefault("checksum_sha256", hashlib.sha256(raw).hexdigest())
        files = {self.base + "/manifest.json": json.dumps(self.manifest), self.base + "/versions/abc.json": raw}
        with patch("snapshot.time.time", return_value=1800000000):
            verify(self.base, started, files.__getitem__)

    def test_valid(self):
        self.payload["sections"]["kpis"] = dict(total_samples=10, positive_samples=5, positive_pct=50, provinces_covered=1, active_toxins_detected=1)
        self.check()

    def test_prepare(self):
        with TemporaryDirectory() as tmp:
            directory = Path(tmp)
            (directory / "payload.json").write_text(json.dumps(self.payload))
            self.assertEqual(prepare(directory, 0), "v2/versions/abc.json")
            self.assertEqual(json.loads((directory / "manifest.json").read_text())["snapshot_id"], "abc")

    def test_before_publication(self):
        for row in ({"positive_count": 2, "positive_pct": 25},
                    {"sample_count": 10, "positive_count": 5, "positive_pct": 0}):
            self.payload["sections"]["regional"]["regions"] = [dict(region="Central", **row)]
            with TemporaryDirectory() as tmp:
                directory = Path(tmp)
                (directory / "payload.json").write_text(json.dumps(self.payload))
                with self.assertRaises((ValueError, KeyError)):
                    prepare(directory, 0)
                self.assertFalse((directory / "manifest.json").exists())

    def test_complement(self):
        self.payload["sections"]["regional"]["suppressed_count"] = 1
        with self.assertRaises(ValueError):
            self.check()

    def test_hidden_positive_inferred_from_total(self):
        self.payload["sections"]["kpis"] = dict(total_samples=20, positive_samples=10, positive_pct=50,
                                                provinces_covered=2, active_toxins_detected=1)
        self.payload["sections"]["regional"]["regions"] = [
            dict(region="North", sample_count=10, positive_count=5, positive_pct=50),
            dict(region="South", sample_count=10, positive_count=None, positive_pct=None)]
        with self.assertRaisesRegex(ValueError, "reconstructed"):
            self.check()

    def hidden_group(self, total, positive, sample_count, positive_count):
        self.setUp()
        self.payload["sections"]["kpis"] = dict(total_samples=total, positive_samples=positive, positive_pct=round(100 * positive / total, 1),
                                                provinces_covered=1, active_toxins_detected=1)
        self.payload["sections"]["regional"]["regions"] = [
            dict(region="North", sample_count=sample_count, positive_count=positive_count, positive_pct=round(100 * positive_count / sample_count, 1))]
        self.check()

    def test_hidden_group_small_positive_count(self):
        with self.assertRaisesRegex(ValueError, "hidden groups"):
            self.hidden_group(20, 10, 15, 8)

    def test_hidden_group_small_complement(self):
        with self.assertRaisesRegex(ValueError, "hidden groups"):
            self.hidden_group(20, 10, 15, 6)

    def test_hidden_group_safe_counts(self):
        self.hidden_group(20, 10, 15, 5)
        self.hidden_group(20, 10, 15, 10)

    def test_hidden_group_inconsistent_positive(self):
        for visible_positive, positive in ((10, 8), (5, 15)):
            with self.subTest(visible=visible_positive), self.assertRaisesRegex(ValueError, "inconsistent"):
                self.hidden_group(20, positive, 15, visible_positive)

    def partition(self, positive, regions):
        self.setUp()
        sections = self.payload["sections"]
        sections["kpis"] = dict(total_samples=100, positive_samples=positive, positive_pct=positive, provinces_covered=1, active_toxins_detected=1)
        sections["regional"]["regions"] = [
            dict(region=name, sample_count=n, positive_count=p, positive_pct=None if p is None else round(100 * p / n, 1))
            for name, n, p in regions]
        self.check()

    def test_multiple_hidden_groups(self):
        hidden = (("B", 30, None), ("C", 30, None))
        self.partition(50, (("A", 40, 20),) + hidden)  # hidden: 60 samples, 30 positives
        self.partition(50, (("A", 40, 40),) + hidden)  # hidden: 60 samples, 10 positives
        for positive, visible, message in ((43, 40, "hidden groups"),    # 3 hidden positives
                                           (57, 0, "hidden groups"),     # 3 hidden negatives
                                           (30, 35, "inconsistent"),     # negative hidden positives
                                           (100, 5, "inconsistent")):    # more positives than hidden samples
            with self.subTest(positive=positive), self.assertRaisesRegex(ValueError, message):
                self.partition(positive, (("A", 40, visible),) + hidden)

    def test_heatmap_partition(self):
        def build(cells, positive=10):
            self.setUp()
            sections = self.payload["sections"]
            sections["kpis"] = dict(total_samples=20, positive_samples=positive, positive_pct=100 * positive / 20, provinces_covered=1, active_toxins_detected=1)
            sections["regional"]["regions"] = [dict(region="North", sample_count=20, positive_count=positive, positive_pct=100 * positive / 20)]
            sections["commodities"]["distribution"] = [dict(commodity="rice", sample_count=20, positive_count=positive, positive_pct=100 * positive / 20)]
            sections["heatmap"]["cells"] = [dict(region="North", commodity="rice", sample_count=n, positive_pct=p) for n, p in cells]
            self.check()
        build([(20, 50.0)])  # complete partition
        build([(20, 49.9)])  # rounding noise does not trip the exact-sum rule
        build([(15, 33.3)])  # 5 hidden samples with 5 hidden positives
        for cells, positive, message in (([(17, 50.0)], 10, "small or missing"),  # 3 samples unaccounted for
                                         ([(20, None)], 10, "reconstructed"),
                                         ([(15, 40.0)], 9, "hidden groups")):     # 5 hidden samples, 3 positives
            with self.subTest(cells=cells), self.assertRaisesRegex(ValueError, message):
                build(cells, positive)

    def test_co_contamination_percentages(self):
        def build(total, summary=None, intersections=()):
            self.setUp()
            sections = self.payload["sections"]
            if total:
                sections["kpis"] = dict(total_samples=total, positive_samples=total // 2, positive_pct=50, provinces_covered=1, active_toxins_detected=1)
            sections["co_contamination"]["summary"] = summary
            sections["co_contamination"]["intersections"] = list(intersections)
            self.check()
        def summary(two, three):
            return dict(avg_toxins_per_sample=1, pct_two_plus=two, pct_three_plus=three, most_common_pair=None)
        build(100, summary(20.0, 10.0), [dict(toxins=["a", "b"], sample_count=10, pct=10.0)])
        build(100, summary(None, None), [dict(toxins=["a", "b"], sample_count=10, pct=None)])
        build(None, summary(None, None))
        bad = ((100, summary(20.0, 2.0)), (100, summary(2.0, 10.0)), (100, summary(99.0, 10.0)),
               (100, None, [dict(toxins=["a", "b"], sample_count=10, pct=1.0)]), (None, summary(20.0, None)),
               (None, None, [dict(toxins=["a", "b"], sample_count=10, pct=50.0)]))
        for args in bad:
            with self.subTest(args=args), self.assertRaisesRegex(ValueError, "percentage"):
                build(*args)

    def test_invalid_manifest(self):
        for key, bad in (("snapshot_url", "//example.com"), ("checksum_sha256", "bad"),
                         ("schema_version", 1), ("expires_at", "2000-01-01T00:00:00Z")):
            with self.subTest(key=key), self.assertRaises(ValueError):
                self.setUp()
                self.manifest[key] = bad
                self.check()

    def test_stale(self):
        with self.assertRaises(ValueError):
            self.check(2000000000)

    def test_payload_id(self):
        self.payload["snapshot_id"] = "different"
        with self.assertRaises(ValueError):
            self.check()

    def test_small_groups(self):
        for row in ({"sample_count": None, "positive_pct": 20}, {"sample_count": 4}, {"sample_count": 8, "positive_count": 2},
                    {"sample_count": 10, "positive_pct": 30}):
            with self.subTest(row=row), self.assertRaises((ValueError, KeyError)):
                self.setUp()
                if "positive_count" in row:
                    self.payload["sections"]["regional"]["regions"] = [dict(region="Central", **row)]
                else:
                    self.payload["sections"]["heatmap"]["cells"] = [dict(region="Central", commodity="rice", **row)]
                self.check()


if __name__ == "__main__":
    unittest.main()
