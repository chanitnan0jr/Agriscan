"""Check the public v2 release before publication and through CloudFront."""
import hashlib
import json
import math
import re
import sys
import time
from datetime import date, datetime
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import urlopen


def count(n):
    if type(n) is not int or n < 0:
        raise ValueError("expected a nonnegative integer count")
    return n


def fields(row, names):
    if not isinstance(row, dict) or set(row) != set(names.split()):
        raise ValueError(f"invalid public fields, expected {names}")


def rows(section, name):
    items = section[name]
    if not isinstance(items, list):
        raise ValueError(f"expected a list for {name}")
    return items


def check_names(section, name):
    if any(not isinstance(value, str) for value in rows(section, name)):
        raise ValueError(f"expected strings in {name}")


def check_name(row, name, allow_empty=False):
    if not isinstance(row[name], str) or (not allow_empty and not row[name]):
        raise ValueError(f"invalid {name}")


def timestamp(value):
    if not isinstance(value, str) or "T" not in value:
        raise ValueError("invalid snapshot timestamp")
    parsed = datetime.fromisoformat(value)
    if parsed.tzinfo is None:
        raise ValueError("invalid snapshot timestamp offset")
    return parsed.timestamp()


def check_pct(pct, positive, total):
    # Match Go pct1, which rounds nonnegative percentages to one decimal place.
    fraction, integer = math.modf(100.0 * positive / total * 10 if total else 0)
    expected = (integer + (fraction >= 0.5)) / 10
    if type(pct) not in (int, float) or pct != expected:
        raise ValueError("percentage disagrees with counts")


def check_group(row, denominator="sample_count", numerator="positive_count"):
    total = count(row[denominator])
    positive = count(row[numerator])
    if positive > total:
        raise ValueError("positive count exceeds sample count")
    check_pct(row["positive_pct"], positive, total)


def check_partition(total, positive, groups):
    missing = total - sum(group["sample_count"] for group in groups)
    remaining_positive = positive - sum(group["positive_count"] for group in groups)
    # Unclassified samples stay in the KPI, but are absent from the corresponding breakdown.
    if not 0 <= remaining_positive <= missing:
        raise ValueError("inconsistent partition totals")


def check_sections(sections):
    fields(sections, "filter_options kpis regional commodities toxins heatmap co_contamination")
    options = sections["filter_options"]
    fields(options, "commodities regions provinces date_range")
    for name in ("commodities", "regions", "provinces"):
        check_names(options, name)
    date_range = options["date_range"]
    if date_range is not None:
        fields(date_range, "from to")
        start, end = (date.fromisoformat(date_range[key]) for key in ("from", "to"))
        if start > end or start.isoformat() != date_range["from"] or end.isoformat() != date_range["to"]:
            raise ValueError("invalid date_range")
    kpis = sections["kpis"]
    fields(kpis, "total_samples positive_samples positive_pct provinces_covered active_toxins_detected")
    check_group(kpis, "total_samples", "positive_samples")
    regions, commodities = check_regions(sections, kpis)
    fields(sections["toxins"], "distribution")
    toxins = rows(sections["toxins"], "distribution")
    for toxin in toxins:
        fields(toxin, "toxin_code label tested_count positive_count positive_pct")
        check_name(toxin, "toxin_code")
        check_name(toxin, "label")
        check_group(toxin, "tested_count")
        if toxin["tested_count"] > kpis["total_samples"] or toxin["positive_count"] > kpis["positive_samples"]:
            raise ValueError("toxin count exceeds lab total")
    if count(kpis["active_toxins_detected"]) != sum(toxin["positive_count"] > 0 for toxin in toxins):
        raise ValueError("inconsistent active toxin KPI")
    check_heatmap(sections["heatmap"], regions, commodities)
    check_co_contamination(sections["co_contamination"], kpis["positive_samples"], toxins)


def check_regions(sections, kpis):
    regional = sections["regional"]
    commodities = sections["commodities"]
    fields(regional, "provinces regions suppressed_count")
    fields(commodities, "distribution suppressed_count")
    for section in (regional, commodities):
        if count(section["suppressed_count"]) != 0:
            raise ValueError("expected suppressed_count of zero")
    provinces = rows(regional, "provinces")
    regions = rows(regional, "regions")
    distribution = rows(commodities, "distribution")
    for groups, label, extra in ((provinces, "province", " region dominant_toxin dominant_commodity"),
                                 (regions, "region", ""), (distribution, "commodity", "")):
        for group in groups:
            fields(group, label + extra + " sample_count positive_count positive_pct")
            check_name(group, label)
            check_group(group)
        check_partition(kpis["total_samples"], kpis["positive_samples"], groups)
    if count(kpis["provinces_covered"]) != len(provinces):
        raise ValueError("inconsistent province KPI")
    for province in provinces:
        check_name(province, "region", allow_empty=True)
        check_name(province, "dominant_toxin")
        check_name(province, "dominant_commodity")
    if {p["region"] for p in provinces if p["region"]} - {r["region"] for r in regions}:
        raise ValueError("province refers to an unknown region")
    check_breakdown(provinces, "region", regions)
    return regions, distribution


def check_breakdown(groups, key, parents):
    for parent in parents:
        check_partition(parent["sample_count"], parent["positive_count"],
                        [group for group in groups if group[key] == parent[key]])


def check_heatmap(heatmap, regions, commodities):
    fields(heatmap, "cells regions commodities")
    check_names(heatmap, "regions")
    check_names(heatmap, "commodities")
    cells = rows(heatmap, "cells")
    for cell in cells:
        fields(cell, "region commodity sample_count positive_count positive_pct")
        check_name(cell, "region")
        check_name(cell, "commodity")
        check_group(cell)
    for key, parents in (("region", regions), ("commodity", commodities)):
        if {cell[key] for cell in cells} - {parent[key] for parent in parents}:
            raise ValueError(f"heatmap refers to an unknown {key}")
        check_breakdown(cells, key, parents)


def check_co_contamination(co, positive, toxins):
    fields(co, "summary toxins_per_sample intersections network")
    summary = co["summary"]
    fields(summary, "avg_toxins_per_sample pct_two_plus pct_three_plus most_common_pair")
    average = summary["avg_toxins_per_sample"]
    if type(average) not in (int, float) or average < 0 or not math.isfinite(average):
        raise ValueError("invalid avg_toxins_per_sample")
    check_name(summary, "most_common_pair")

    histogram = co["toxins_per_sample"]
    fields(histogram, "1 2 3 4+")
    if sum(map(count, histogram.values())) != positive:
        raise ValueError("inconsistent toxin bucket totals")
    three_plus = histogram["3"] + histogram["4+"]
    check_pct(summary["pct_three_plus"], three_plus, positive)
    check_pct(summary["pct_two_plus"], histogram["2"] + three_plus, positive)

    listed_by_size = [0] * 4
    listed_by_toxin = {}
    for item in rows(co, "intersections"):
        fields(item, "toxins sample_count pct")
        check_names(item, "toxins")
        if not item["toxins"]:
            raise ValueError("intersection has no toxins")
        n = count(item["sample_count"])
        check_pct(item["pct"], n, positive)
        listed_by_size[min(len(item["toxins"]), 4) - 1] += n
        for toxin in item["toxins"]:
            listed_by_toxin[toxin] = listed_by_toxin.get(toxin, 0) + n
    if any(n > histogram[key] for n, key in zip(listed_by_size, ("1", "2", "3", "4+"))):
        raise ValueError("intersection count exceeds toxin bucket")
    toxin_totals = {t["toxin_code"]: t["positive_count"] for t in toxins}
    if any(n > toxin_totals.get(code, 0) for code, n in listed_by_toxin.items()):
        raise ValueError("intersection count exceeds toxin positives")

    network = co["network"]
    fields(network, "nodes links")
    for node in rows(network, "nodes"):
        fields(node, "id label frequency")
        check_name(node, "id")
        check_name(node, "label")
        count(node["frequency"])
    for link in rows(network, "links"):
        fields(link, "source target value")
        check_name(link, "source")
        check_name(link, "target")
        count(link["value"])


def verify(base, started, read):
    parsed = urlsplit(base)
    if parsed.scheme != "https" or not parsed.hostname or not parsed.path.endswith("/v2") or parsed.query or parsed.fragment:
        raise ValueError("expected HTTPS v2 endpoint")
    manifest = json.loads(read(base + "/manifest.json"))
    fields(manifest, "schema_version snapshot_id generated_at expires_at snapshot_url checksum_sha256")
    identifier = manifest["snapshot_id"]
    if not isinstance(identifier, str) or not re.fullmatch(r"[A-Za-z0-9_-]+", identifier):
        raise ValueError("invalid snapshot ID")
    path = f"/versions/{identifier}.json"
    if manifest["snapshot_url"] != parsed.path + path:
        raise ValueError("unexpected version path")
    raw = read(base + path)
    if hashlib.sha256(raw).hexdigest() != manifest["checksum_sha256"]:
        raise ValueError("checksum mismatch")
    payload = json.loads(raw)
    fields(payload, "schema_version snapshot_id generated_at expires_at data_through sections weather")
    now = time.time()
    for doc in (manifest, payload):
        if type(doc["schema_version"]) is not int or doc["schema_version"] != 2 or doc["snapshot_id"] != identifier:
            raise ValueError("version or ID mismatch")
        generated = timestamp(doc["generated_at"])
        expires = timestamp(doc["expires_at"])
        if not started <= generated <= now < expires:
            raise ValueError("stale or invalid snapshot")
    if any(payload[key] != manifest[key] for key in ("generated_at", "expires_at")):
        raise ValueError("manifest timestamps disagree")
    if payload["data_through"] is not None:
        timestamp(payload["data_through"])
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
