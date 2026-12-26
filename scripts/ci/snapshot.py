"""Check the public v2 release through CloudFront, including selected privacy rules."""
import hashlib
import json
import math
import re
import sys
import time
from datetime import datetime
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import urlopen


def count(n):
    if type(n) is not int or n < 5:
        raise ValueError("small or missing group count")
    return n


def fields(row, names):
    if not isinstance(row, dict) or set(row) != set(names.split()):
        raise ValueError("invalid public fields")


def rows(section, name):
    items = section[name]
    if not isinstance(items, list):
        raise ValueError("expected list of groups")
    return items


def small(positive, total):
    return 0 < positive < 5 or 0 < total - positive < 5


def check_group(row, denominator="sample_count", numerator="positive_count"):
    total = count(row[denominator])
    pct = row["positive_pct"]
    if numerator:
        positive = row[numerator]
        if positive is None and pct is None:
            return
        if type(positive) is not int or not 0 <= positive <= total:
            raise ValueError("missing or invalid positive count")
        if small(positive, total):
            raise ValueError("small positive or complementary count")
    if pct is None:
        return
    if type(pct) not in (int, float) or not 0 <= pct <= 100:
        raise ValueError("invalid percentage")
    # Go pct1 reports percentages rounded to one decimal place.
    if numerator and abs(pct - 100 * positive / total) > 0.050000001:
        raise ValueError("percentage disagrees with counts")
    if 0 < pct < 100 and math.floor(min(pct, 100 - pct) * total / 100 + 0.5) < 5:
        raise ValueError("percentage reveals a small group")


def possible_positives(group):
    """Every count that the publisher would show as this percentage: rounded like pct1 in Go, and never a small one."""
    total, tenths = group["sample_count"], round(group["positive_pct"] * 10)
    first = max(0, (tenths - 1) * total // 1000)
    last = min(total, (tenths + 1) * total // 1000)
    return [n for n in range(first, last + 1) if math.floor(n * 100 / total * 10 + 0.5) == tenths and not small(n, total)]


def check_partition(parent, groups, shown="positive_count"):
    """`shown` names what the file says of the positives of a group: their number, or only a rounded percentage."""
    if parent is None:
        return
    total = parent.get("total_samples", parent.get("sample_count"))
    remainder = total - sum(group["sample_count"] for group in groups)
    if remainder:
        count(remainder)
    positive = parent.get("positive_samples", parent.get("positive_count"))
    if positive is None:
        return
    visible = [g for g in groups if g[shown] is not None]
    hidden = len(groups) - len(visible)
    if not remainder and hidden == 1:
        raise ValueError("a single hidden positive count can be reconstructed")
    if not remainder and not hidden:
        # Counts derived from rounded percentages cannot be summed exactly.
        if shown == "positive_count" and sum(g["positive_count"] for g in visible) != positive:
            raise ValueError("inconsistent partition totals")
        return
    hidden_samples = remainder + sum(g["sample_count"] for g in groups if g[shown] is None)
    hidden_positives = {positive}
    for group in visible:
        counts = [group[shown]] if shown == "positive_count" else possible_positives(group)
        hidden_positives = {rest - n for rest in hidden_positives for n in counts if rest >= n}
    hidden_positives = {n for n in hidden_positives if n <= hidden_samples}
    if not hidden_positives:
        raise ValueError("inconsistent partition totals")
    # A percentage can stand for several counts. A small group is given away only if each of them leaves one.
    if all(small(n, hidden_samples) for n in hidden_positives):
        raise ValueError("hidden groups expose a small positive or complementary count")


def check_heatmap(cells, key, parents):
    for parent in parents:
        check_partition(parent, [c for c in cells if c[key] == parent[key]], shown="positive_pct")


def check_sections(sections):
    fields(sections, "filter_options kpis regional commodities toxins heatmap co_contamination")
    fields(sections["filter_options"], "commodities regions provinces date_range")
    kpis = sections["kpis"]
    if kpis is not None:
        fields(kpis, "total_samples positive_samples positive_pct provinces_covered active_toxins_detected")
        check_group(kpis, "total_samples", "positive_samples")
    check_regions(sections, kpis)
    fields(sections["toxins"], "distribution")
    toxins = rows(sections["toxins"], "distribution")
    active_toxins = 0
    for toxin in toxins:
        fields(toxin, "toxin_code label tested_count positive_count positive_pct")
        check_group(toxin, "tested_count")
        if toxin["positive_count"] is not None and toxin["positive_count"] > 0:
            active_toxins += 1
    if kpis is not None and kpis["active_toxins_detected"] != active_toxins:
        raise ValueError("active toxin KPI counts hidden positive groups")
    fields(sections["heatmap"], "cells regions commodities")
    for cell in rows(sections["heatmap"], "cells"):
        fields(cell, "region commodity sample_count positive_pct")
        check_group(cell, numerator=None)
    cells = rows(sections["heatmap"], "cells")
    check_heatmap(cells, "region", rows(sections["regional"], "regions"))
    check_heatmap(cells, "commodity", rows(sections["commodities"], "distribution"))
    check_co_contamination(sections["co_contamination"], kpis, toxins)


def check_regions(sections, kpis):
    regional = sections["regional"]
    commodities = sections["commodities"]
    fields(regional, "provinces regions suppressed_count")
    fields(commodities, "distribution suppressed_count")
    for section in (regional, commodities):
        if section["suppressed_count"] == 1:
            raise ValueError("single hidden group needs complementary suppression")
    provinces = rows(regional, "provinces")
    regions = rows(regional, "regions")
    distribution = rows(commodities, "distribution")
    for groups, labels in ((provinces, "province region dominant_toxin dominant_commodity"),
                           (regions, "region"), (distribution, "commodity")):
        for group in groups:
            fields(group, labels + " sample_count positive_count positive_pct")
            check_group(group)
        check_partition(kpis, groups)
    for region in regions:
        check_partition(region, [p for p in provinces if p["region"] == region["region"]])
    if {p["region"] for p in provinces} - {region["region"] for region in regions}:
        raise ValueError("province of a hidden region gives that region away")


def check_small_pct(pct, positive):
    """Shares in co_contamination are shares of the positive samples, so that is the base that must prove them safe."""
    if pct is None:
        return
    if positive is None:
        raise ValueError("percentage has no positive total to prove it safe")
    if 0 < pct < 100 and math.floor(min(pct, 100 - pct) * positive / 100 + 0.5) < 5:
        raise ValueError("percentage reveals a small group")


def check_buckets(histogram, positive):
    """Masked buckets must pool into one hidden sum of at least 5 samples, or the public positive total solves them."""
    if not isinstance(histogram, dict) or positive is None:
        return
    hidden = [key for key, value in histogram.items() if value is None]
    if not hidden:
        return
    pooled = positive - sum(value for value in histogram.values() if value is not None)
    if len(hidden) == 1 or pooled < 5:
        raise ValueError("hidden toxin buckets can be reconstructed from the positive total")


def check_intersections(items, histogram, positive, toxins, total_samples):
    """Listed combinations must leave no small remainder in public totals or toxin rows."""
    if positive is None and total_samples is not None and items:
        count(total_samples - sum(item["sample_count"] for item in items))
    parts = [(positive, items)]
    if isinstance(histogram, dict):
        for key, bucket in histogram.items():
            size = int(key.rstrip("+"))
            parts.append((bucket, [item for item in items if min(len(item["toxins"]), 4) == size]))
    for total, group in parts:
        if total is None:
            continue
        remainder = total - sum(item["sample_count"] for item in group)
        if remainder:
            count(remainder)
    for toxin in toxins:
        base = toxin["positive_count"]
        if base is None:
            base = toxin["tested_count"]
        remainder = base - sum(
            item["sample_count"] for item in items if toxin["toxin_code"] in item["toxins"]
        )
        if remainder:
            count(remainder)


def check_network(network, intersections):
    """Nodes and links must leave no 1..4 samples in combinations that are not listed."""
    def listed(*ids):
        return sum(item["sample_count"] for item in intersections if all(i in item["toxins"] for i in ids))
    for node in network["nodes"]:
        if 0 < node["frequency"] - listed(node["id"]) < 5:
            raise ValueError("node leaves a small count in hidden combinations")
    for link in network["links"]:
        if 0 < link["value"] - listed(link["source"], link["target"]) < 5:
            raise ValueError("link leaves a small count in hidden combinations")


def check_co_contamination(co, kpis, toxins):
    fields(co, "summary toxins_per_sample intersections network")
    fields(co["network"], "nodes links")
    positive = kpis["positive_samples"] if kpis is not None else None
    histogram = co["toxins_per_sample"]
    complete = isinstance(histogram, dict) and all(value is not None for value in histogram.values())
    if co["summary"] is not None:
        summary = co["summary"]
        fields(summary, "avg_toxins_per_sample pct_two_plus pct_three_plus most_common_pair")
        if not complete and any(summary[key] is not None for key in ("avg_toxins_per_sample", "pct_two_plus", "pct_three_plus")):
            raise ValueError("average or shares published while a toxin bucket is hidden")
        if positive is None:
            raise ValueError("summary requires a visible positive total")
        check_small_pct(summary["pct_two_plus"], positive)
        check_small_pct(summary["pct_three_plus"], positive)
    for item in rows(co, "intersections"):
        count(item["sample_count"])
        check_small_pct(item["pct"], positive)
    total = kpis["total_samples"] if kpis is not None else None
    check_intersections(rows(co, "intersections"), histogram, positive, toxins, total)
    for name, field in (("nodes", "frequency"), ("links", "value")):
        for item in rows(co["network"], name):
            count(item[field])
    check_network(co["network"], rows(co, "intersections"))
    check_buckets(histogram, positive)
    for value in histogram.values() if isinstance(histogram, dict) else histogram:
        if value is not None and value != 0:
            count(value)


def verify(base, started, read):
    parsed = urlsplit(base)
    if parsed.scheme != "https" or not parsed.hostname or not base.endswith("/v2"):
        raise ValueError("expected HTTPS v2 endpoint")
    manifest = json.loads(read(base + "/manifest.json"))
    identifier = manifest["snapshot_id"]
    if not re.fullmatch(r"[A-Za-z0-9_-]+", identifier):
        raise ValueError("invalid snapshot ID")
    path = f"/versions/{identifier}.json"
    if manifest["snapshot_url"] != parsed.path + path:
        raise ValueError("unexpected version path")
    raw = read(base + path)
    if hashlib.sha256(raw).hexdigest() != manifest["checksum_sha256"]:
        raise ValueError("checksum mismatch")
    payload = json.loads(raw)
    now = time.time()
    for doc in (manifest, payload):
        if doc["schema_version"] != 2 or doc["snapshot_id"] != identifier:
            raise ValueError("version or ID mismatch")
        generated = datetime.fromisoformat(doc["generated_at"])
        expires = datetime.fromisoformat(doc["expires_at"])
        if not generated.tzinfo or not expires.tzinfo or not started <= generated.timestamp() <= now < expires.timestamp():
            raise ValueError("stale or invalid snapshot")
    fields(payload, "schema_version snapshot_id generated_at expires_at data_through sections weather")
    if any(payload[key] != manifest[key] for key in ("generated_at", "expires_at")):
        raise ValueError("manifest timestamps disagree")
    check_sections(payload["sections"])


def prepare(directory, started):
    raw = (directory / "payload.json").read_bytes()
    payload = json.loads(raw)
    manifest = {k: payload[k] for k in ("schema_version", "snapshot_id", "generated_at", "expires_at")}
    path = f"/v2/versions/{payload['snapshot_id']}.json"
    manifest.update(snapshot_url=path, checksum_sha256=hashlib.sha256(raw).hexdigest())
    encoded = json.dumps(manifest).encode()
    base = "https://local.invalid"
    verify(base + "/v2", started, {base + "/v2/manifest.json": encoded, base + path: raw}.__getitem__)
    (directory / "manifest.json").write_bytes(encoded)
    return path.lstrip("/")


def fetch(url):
    with urlopen(url, timeout=30) as response:
        return response.read()


if __name__ == "__main__":
    if sys.argv[1] == "--prepare":
        print(prepare(Path(sys.argv[2]), int(sys.argv[3])))
    else:
        verify(sys.argv[1].rstrip("/"), int(sys.argv[2]), fetch)
