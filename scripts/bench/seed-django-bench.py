"""Seed identical 3,000 samples / 18,000 mycotoxin_results into agriscan-pro (Django V2)."""
import datetime
from django.contrib.auth import get_user_model
from django.db import connection, transaction
from samples.models import MycotoxinResult, Sample

User = get_user_model()
LOCATIONS = [
    ("Central", "Bangkok", "Chatuchak"),
    ("Central", "Pathum Thani", "Khlong Luang"),
    ("Northern", "Chiang Mai", "Mueang"),
    ("Northern", "Chiang Rai", "Mae Chan"),
    ("Northeastern", "Khon Kaen", "Mueang"),
    ("Northeastern", "Nakhon Ratchasima", "Pak Chong"),
    ("Northeastern", "Ubon Ratchathani", "Warin Chamrap"),
    ("Eastern", "Chon Buri", "Si Racha"),
    ("Eastern", "Rayong", "Klaeng"),
    ("Western", "Kanchanaburi", "Tha Maka"),
    ("Southern", "Songkhla", "Hat Yai"),
    ("Southern", "Surat Thani", "Phunphin"),
]
COMMODITIES = [
    ("food", "Rice"), ("feed", "Maize"), ("food", "Peanut"),
    ("food", "Chili"), ("feed", "Cassava"), ("food", "Soybean"),
]
TOXINS = ["AFB1", "AFB2", "DON", "FB1", "FB2", "ZEA", "OTA", "T-2", "AFG1", "AFG2"]
SAMPLE_TYPES = ["field", "market", "storage", "export"]
PROC_TYPES = ["raw", "dried", "milled", "processed", "fermented"]
STATUS_BY_MOD10 = ("completed",) * 6 + ("in_progress",) * 2 + ("pending", "flagged")
SEED_USERS = [
    ("dev-admin@agriscan.invalid", "Dev Administrator", "admin", True),
    ("dev-researcher-a@agriscan.invalid", "Dev Researcher A", "research_assistant", False),
    ("dev-researcher-b@agriscan.invalid", "Dev Researcher B", "research_assistant", False),
]

with transaction.atomic():
    users = {}
    for email, name, role, is_admin in SEED_USERS:
        u, created = User.objects.get_or_create(
            username=email,
            defaults={
                "email": email, "name": name, "role": role,
                "is_staff": is_admin, "is_superuser": is_admin,
            },
        )
        if created:
            u.set_password("AgriScan-dev-only-2026!")
            u.save()
        users[email] = u

    if not Sample.objects.filter(sample_id__startswith="BENCH-").exists():
        res_a = users["dev-researcher-a@agriscan.invalid"]
        res_b = users["dev-researcher-b@agriscan.invalid"]
        base_date = datetime.date(2025, 1, 1)
        samples_to_create = []
        for n in range(1, 3001):
            region, province, district = LOCATIONS[n % 12]
            ff, sub = COMMODITIES[n % 6]
            st = STATUS_BY_MOD10[n % 10]
            scr = ("positive" if n % 3 != 0 else "negative") if st == "completed" else None
            owner = res_a if n <= 2000 else res_b
            samples_to_create.append(
                Sample(
                    sample_id=f"BENCH-{n:05d}", sequence_number=n,
                    region=region, province=province, district=district,
                    vegetation_variety=sub, food_feed_type=ff, sub_type=sub,
                    collection_date=None if n % 20 == 0 else base_date + datetime.timedelta(days=(n * 7) % 600),
                    status=st, screening_result=scr,
                    purpose="customer" if n % 3 == 0 else "research",
                    sample_type=SAMPLE_TYPES[n % 4], processing_type=PROC_TYPES[n % 5],
                    collected_by=f"Lab Tech {1 + (n % 8)}",
                    additional_info=f"Benchmark lot #{n} {sub} from {province}",
                    recorded_by=owner, updated_by=owner,
                )
            )
        created_samples = Sample.objects.bulk_create(samples_to_create, batch_size=500)

        results_to_create = []
        for n, sample in enumerate(created_samples, start=1):
            for offset in range(6):
                slot = (n + offset) % 10
                if (n + slot) % 5 == 0:
                    val, below, risk = 0.0, True, "safe"
                elif (n + slot) % 7 == 0:
                    val, below, risk = 0.0, False, "safe"
                elif (n + slot) % 11 == 0:
                    val, below, risk = 0.00001, False, "detected"
                else:
                    val = round(((n * 17 + slot * 31) % 5000) / 100.0, 4)
                    below = False
                    risk = "high" if val > 20 else ("detected" if val > 0 else "safe")
                results_to_create.append(
                    MycotoxinResult(
                        sample_id=sample.id, toxin_type=TOXINS[slot],
                        value=val, is_below_lod=below, risk_level=risk,
                    )
                )
        MycotoxinResult.objects.bulk_create(results_to_create, batch_size=2000)

with connection.cursor() as cur:
    cur.execute("ANALYZE;")

print(
    f"SEEDED: users={User.objects.count()} samples={Sample.objects.count()} results={MycotoxinResult.objects.count()}"
)
