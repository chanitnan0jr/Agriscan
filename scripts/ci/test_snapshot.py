import hashlib
import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from snapshot import check_heatmap, check_partition, prepare, verify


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
        self.payload["sections"]["toxins"]["distribution"] = [
            dict(toxin_code="a", label="A", tested_count=10, positive_count=5, positive_pct=50)
        ]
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

    def test_province_of_a_hidden_region(self):
        self.payload["sections"]["regional"]["provinces"] = [
            dict(province="Chiang Mai", region="Northern", sample_count=12, positive_count=None, positive_pct=None,
                 dominant_toxin=None, dominant_commodity=None)]
        with self.assertRaisesRegex(ValueError, "hidden region"):
            self.check()

    def test_hidden_positive_inferred_from_total(self):
        self.payload["sections"]["kpis"] = dict(total_samples=20, positive_samples=10, positive_pct=50,
                                                provinces_covered=2, active_toxins_detected=0)
        self.payload["sections"]["regional"]["regions"] = [
            dict(region="North", sample_count=10, positive_count=5, positive_pct=50),
            dict(region="South", sample_count=10, positive_count=None, positive_pct=None)]
        with self.assertRaisesRegex(ValueError, "reconstructed"):
            self.check()

    def hidden_group(self, total, positive, sample_count, positive_count):
        self.setUp()
        self.payload["sections"]["kpis"] = dict(total_samples=total, positive_samples=positive, positive_pct=round(100 * positive / total, 1),
                                                provinces_covered=1, active_toxins_detected=0)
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
        sections["kpis"] = dict(total_samples=100, positive_samples=positive, positive_pct=positive, provinces_covered=1, active_toxins_detected=0)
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
            sections["kpis"] = dict(total_samples=20, positive_samples=positive, positive_pct=100 * positive / 20, provinces_covered=1, active_toxins_detected=0)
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

    def co(self, positive, histogram, summary=None, intersections=(), total=None, toxins=()):
        self.setUp()
        sections = self.payload["sections"]
        if positive is not None or total is not None:
            total = 100 if total is None else total
            pct = None if positive is None else round(100 * positive / total, 1)
            active = sum((t["positive_count"] or 0) > 0 for t in toxins)
            sections["kpis"] = dict(total_samples=total, positive_samples=positive, positive_pct=pct,
                                    provinces_covered=1, active_toxins_detected=active)
        sections["co_contamination"].update(toxins_per_sample=histogram, summary=summary, intersections=list(intersections))
        sections["toxins"]["distribution"] = list(toxins)
        self.check()

    @staticmethod
    def summary(avg=1.2, two=None, three=None):
        return dict(avg_toxins_per_sample=avg, pct_two_plus=two, pct_three_plus=three, most_common_pair=None)

    def heatmap(self, total, positive, regions, commodities, cells):
        self.setUp()
        sections = self.payload["sections"]
        sections["kpis"] = dict(total_samples=total, positive_samples=positive,
                                positive_pct=round(100 * positive / total, 1),
                                provinces_covered=1, active_toxins_detected=0)
        sections["regional"]["regions"] = [
            dict(region=name, sample_count=n, positive_count=p, positive_pct=round(100 * p / n, 1))
            for name, n, p in regions]
        sections["commodities"]["distribution"] = [
            dict(commodity=name, sample_count=n, positive_count=p, positive_pct=round(100 * p / n, 1))
            for name, n, p in commodities]
        sections["heatmap"]["cells"] = [
            dict(region=region, commodity=commodity, sample_count=n, positive_pct=pct)
            for region, commodity, n, pct in cells]
        self.check()

    def test_heatmap_rounded_percentage_ambiguity_is_allowed(self):
        self.heatmap(3010, 1507, [("North", 3010, 1507)], [("Rice", 3000, 1502)],
                     [("North", "Rice", 3000, 50.1)])

    def test_heatmap_sums_the_possible_count_ranges(self):
        self.heatmap(6010, 3009, [("North", 6010, 3009)],
                     [("Rice", 3000, 1502), ("Maize", 3000, 1502)],
                     [("North", "Rice", 3000, 50.1), ("North", "Maize", 3000, 50.1)])

    def test_heatmap_refuses_when_every_possible_count_is_small(self):
        # 50.1 % of 3,000 samples is 1,502 to 1,504 positive ones; 10 samples of the region are hidden.
        cells = [dict(region="North", commodity="Rice", sample_count=3000, positive_pct=50.1)]
        for positive, allowed in ((1501, False), (1502, True), (1506, False), (1507, True), (1509, True), (1510, False), (1512, True), (1514, True),
                                  (1515, False)):
            with self.subTest(positive=positive):
                region = [dict(region="North", sample_count=3010, positive_count=positive)]
                if allowed:
                    check_heatmap(cells, "region", region)
                else:
                    with self.assertRaisesRegex(ValueError, "inconsistent" if positive in (1501, 1515) else "small positive or complementary"):
                        check_heatmap(cells, "region", region)

    def test_heatmap_counts_only_what_the_publisher_shows(self):
        # 2,000 samples and 0.0 %: one positive sample would be 0.1 %. 10,001 and 0.0 %: 5 fits too, but 1 to 4 are never shown.
        for total, pct, positive, allowed in ((2000, 0.0, 6, False), (2000, 0.0, 5, True), (10001, 0.0, 6, False), (10001, 0.0, 10, True),
                                              (2000, 0.2, 5, False), (2000, 100.0, 2004, False), (2000, 100.0, 2005, True), (10001, 100.0, 10010, False),
                                              (20, 26.0, 10, False)):
            with self.subTest(total=total, pct=pct, positive=positive):
                args = ([dict(region="North", commodity="Rice", sample_count=total, positive_pct=pct)], "region",
                        [dict(region="North", sample_count=total + 10, positive_count=positive)])
                if allowed:
                    check_heatmap(*args)
                else:
                    with self.assertRaises(ValueError):
                        check_heatmap(*args)

    def test_exact_counts_get_no_tolerance(self):
        with self.assertRaisesRegex(ValueError, "small positive or complementary"):
            check_partition(dict(sample_count=3010, positive_count=1507),
                            [dict(sample_count=3000, positive_count=1503, positive_pct=50.1)])

    def test_co_contamination_percentages(self):
        full = {"1": 20, "2": 20, "3": 10, "4+": 0}  # 50 positive samples
        self.co(50, full, self.summary(two=60.0, three=20.0), [dict(toxins=["a", "b"], sample_count=20, pct=40.0)])
        self.co(50, full, self.summary(two=None, three=None), [dict(toxins=["a", "b"], sample_count=20, pct=None)])
        self.co(50, [], self.summary(avg=None))
        bad = ((50, full, self.summary(two=60.0, three=2.0)),              # 1 sample of 50
               (50, full, self.summary(two=99.0, three=20.0)),
               (50, full, None, [dict(toxins=["a", "b"], sample_count=20, pct=1.0)]),
               (None, [], self.summary(avg=None, two=20.0)),               # no positive total to prove it safe
               (None, [], None, [dict(toxins=["a", "b"], sample_count=50, pct=50.0)]))
        for args in bad:
            with self.subTest(args=args), self.assertRaisesRegex(ValueError, "percentage|shares"):
                self.co(*args)

    def test_hidden_bucket_sums(self):
        # Hidden buckets pool to 22 - 10 - 9 = 3 samples: recoverable from the public positive total.
        with self.assertRaisesRegex(ValueError, "reconstructed"):
            self.co(22, {"1": 10, "2": None, "3": None, "4+": 9})
        with self.assertRaisesRegex(ValueError, "reconstructed"):  # a single hidden bucket is simply 22 - 17
            self.co(22, {"1": 10, "2": None, "3": 0, "4+": 7})
        self.co(22, {"1": 10, "2": None, "3": None, "4+": None})   # pooled 12 samples
        self.co(None, {"1": 10, "2": None, "3": None, "4+": 9})    # no positive total published: nothing to subtract

    def test_average_and_shares_need_every_bucket(self):
        hidden = {"1": 10, "2": None, "3": None, "4+": None}
        for summary in (self.summary(avg=1.17), self.summary(avg=None, two=40.0), self.summary(avg=None, three=40.0)):
            with self.subTest(summary=summary), self.assertRaisesRegex(ValueError, "hidden"):
                self.co(22, hidden, summary)
        with self.assertRaisesRegex(ValueError, "hidden"):  # buckets withheld entirely
            self.co(22, [], self.summary(avg=1.17))
        self.co(22, hidden, self.summary(avg=None))

    def test_network_leaves_no_small_hidden_combinations(self):
        pair = dict(toxins=["a", "b"], sample_count=8, pct=None)
        def build(nodes, links, intersections):
            self.setUp()
            co = self.payload["sections"]["co_contamination"]
            co["network"] = dict(nodes=nodes, links=links)
            co["intersections"] = intersections
            self.check()
        node = lambda i, n: dict(id=i, label=i, frequency=n)
        link = lambda n: dict(source="a", target="b", value=n)
        build([node("a", 8), node("b", 13)], [link(8)], [pair])
        with self.assertRaisesRegex(ValueError, "link leaves"):  # 12 hold both, 8 listed: 4 hidden
            build([], [link(12)], [pair])
        with self.assertRaisesRegex(ValueError, "node leaves"):  # 12 hold a, 8 listed: 4 hidden
            build([node("a", 12)], [], [pair])

    def test_intersections_leave_no_small_unlisted_samples(self):
        buckets = {"1": 5, "2": 13, "3": None, "4+": None}  # 23 positive samples
        pair = lambda n: dict(toxins=["a", "b"], sample_count=n, pct=None)
        one = dict(toxins=["a"], sample_count=5, pct=None)
        self.co(23, buckets, None, [one, pair(8), dict(toxins=["a", "b", "c"], sample_count=5, pct=None), dict(toxins=["a", "c"], sample_count=5, pct=None)])
        with self.assertRaisesRegex(ValueError, "small or missing"):  # size-2 bucket of 13 with 9 listed leaves 4
            self.co(23, buckets, None, [one, pair(9)])
        with self.assertRaisesRegex(ValueError, "small or missing"):  # 22 positive samples with 18 listed leaves 4
            self.co(22, {"1": None, "2": None, "3": None, "4+": None}, None, [dict(toxins=["a"], sample_count=18, pct=None)])

    def test_intersections_check_hidden_toxin_complements(self):
        hidden = dict(toxin_code="a", label="A", tested_count=8, positive_count=None, positive_pct=None)
        with self.assertRaisesRegex(ValueError, "small or missing"):
            self.co(20, {"1": 10, "2": 10, "3": 0, "4+": 0}, None,
                    [dict(toxins=["a"], sample_count=5, pct=25.0)], total=30, toxins=[hidden])

    def test_intersections_check_visible_toxin_remainders(self):
        items = [dict(toxins=["a"], sample_count=5, pct=None),
                 dict(toxins=["a", "b"], sample_count=5, pct=None),
                 dict(toxins=["c"], sample_count=5, pct=None)]  # holds no "a": never part of its remainder
        def build(n):
            toxin = dict(toxin_code="a", label="A", tested_count=20, positive_count=n, positive_pct=5 * n)
            self.co(20, [], intersections=items, total=20, toxins=[toxin])
        build(10)
        build(15)
        for n in range(11, 15):
            with self.subTest(n=n), self.assertRaisesRegex(ValueError, "small or missing"):
                build(n)

    def test_summary_requires_visible_positive_total(self):
        pair = dict(toxins=["a", "b"], sample_count=5, pct=None)
        summary = self.summary(avg=None)
        self.co(10, [], summary, [pair], total=15)
        self.co(None, [], None, [pair], total=10)
        for name in (None, "a + b"):
            with self.subTest(name=name), self.assertRaisesRegex(ValueError, "summary"):
                self.co(None, [], dict(summary, most_common_pair=name), [pair], total=10)
        with self.assertRaisesRegex(ValueError, "summary"):
            self.co(None, [], self.summary(avg=None))

    def test_masked_positive_total_requires_five_unlisted_samples(self):
        items = [dict(toxins=["a"], sample_count=5, pct=None),
                 dict(toxins=["b"], sample_count=5, pct=None)]
        self.co(None, [], intersections=items, total=15)
        self.co(10, [], intersections=items, total=10)  # a visible positive total may be listed in full
        for total in range(10, 15):
            with self.subTest(total=total), self.assertRaisesRegex(ValueError, "small or missing"):
                self.co(None, [], intersections=items, total=total)

    def test_active_toxin_kpi_ignores_hidden_counts(self):
        hidden = dict(toxin_code="a", label="A", tested_count=10, positive_count=None, positive_pct=None)
        self.co(20, {"1": 20, "2": 0, "3": 0, "4+": 0}, total=30, toxins=[hidden])
        self.payload["sections"]["kpis"]["active_toxins_detected"] = 1
        self.manifest.pop("checksum_sha256")
        with self.assertRaisesRegex(ValueError, "active toxin KPI"):
            self.check()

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
