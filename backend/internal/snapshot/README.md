# `internal/snapshot` — Public Snapshot v2

**สถานะ: IMPLEMENTED (CLI ผลิต payload และ manifest; ยังไม่เปิดงานเผยแพร่จริงบน production จนกว่าจะตั้ง `SNAPSHOT_ENABLED` และตรวจ v2 ผ่าน CloudFront)** แพ็กเกจนี้สร้างข้อมูลสรุปสาธารณะ `schema_version: 2` จาก PostgreSQL ด้วยชุด aggregate เดียวกับ Internal Dashboard แล้วปกปิดกลุ่มเล็กก่อนส่งให้ `Publisher` ไม่มี route HTTP สาธารณะ ตัวอ่านคือ [`snapshotApi.ts`](../../../frontend/src/features/dashboard/snapshotApi.ts) ผ่าน S3/CloudFront [Public Dashboard User Story](../../../doc/UserStory/Dashboard.md#us-dash-04) · [API Contract](../../../doc/APIContract/README.md#public-privacy)

## โครงสร้างไฟล์ (1:1 Test Pairing)

| ไฟล์ | หน้าที่ |
|---|---|
| [`payload.go`](./payload.go) | DTO ของ `Payload`, `Manifest` และ section ที่ปกปิดแล้ว (ฟิลด์ที่ปกปิดเป็น pointer → `null`) |
| [`privacy.go`](./privacy.go) | กติกากลาง: `smallCount`, `splitSafe`, `pctSafe`, `partitionSafe` และ `shrink` (complementary suppression) |
| [`builder.go`](./builder.go) | `Build(dashboard.Sections)` → KPI, regional, commodities, toxins, heatmap, filter options |
| [`cocontamination.go`](./cocontamination.go) | ปกปิด summary, `toxins_per_sample`, intersections และ network |
| [`service.go`](./service.go) | `Service.Publish`: โหลดข้อมูล → `Build` → weather → ตั้ง ID/checksum/manifest → `Publisher` |
| [`publisher.go`](./publisher.go) | `Publisher` interface กับ `StreamPublisher` (stdout) และ `DirPublisher` (โฟลเดอร์ dry-run) |

## กติกาการปกปิด

- ไม่เผยแพร่กลุ่มที่มี `sample_count < 5` (`MinGroupSize`) ใช้กับจังหวัด ภูมิภาค สินค้า สารพิษ (`tested_count`) heatmap cell, intersection, node และ link
- `positive_count`/`positive_pct` เป็น `null` เมื่อฝั่งบวกหรือฝั่งลบของกลุ่มมี `1..4` Sample หรือเมื่อร้อยละที่ปัดแล้วบอกจำนวนเล็กได้ (กติกาเดียวกับ [`scripts/ci/snapshot.py`](../../../scripts/ci/snapshot.py)) ศูนย์จริงเผยแพร่ได้
- จังหวัดเผยแพร่เฉพาะเมื่อภูมิภาคของจังหวัดนั้นถูกเผยแพร่ (ไม่เช่นนั้น ยอดรวม − ภูมิภาคที่เห็น − จังหวัดนั้น ใช้คำนวณย้อนภูมิภาคที่ซ่อนได้) release gate `scripts/ci/snapshot.py` ตรวจกติกานี้ด้วย
- **Complementary suppression** `shrink` ซ่อนกลุ่มที่เล็กที่สุดเพิ่มทีละกลุ่มจนส่วนที่เหลือเมื่อเทียบกับยอดแม่ (KPI, ภูมิภาคของจังหวัด, ภูมิภาค/สินค้าของ heatmap cell, จำนวน positive sample ของ intersection) เป็น `0` หรือ `>= 5` และผลบวก/ลบที่ซ่อนรวมกันไม่เล็ก ทำซ้ำข้ามความสัมพันธ์จนนิ่ง
- **Network** node/link ถูกซ่อนเมื่อจำนวนที่ไม่อยู่ใน intersection ที่เผยแพร่เหลือ `1..4`
- **Co-contamination** เมื่อซ่อนยอด positive ให้ `summary` เป็น `null` และไม่เผยแพร่ `toxins_per_sample` หากซ่อน bucket ต้องซ่อนอย่างน้อย 2 bucket รวมกัน `>= 5` ไม่เช่นนั้นซ่อน bucket เพิ่ม เมื่อมี bucket ถูกซ่อนหรือไม่ได้เผยแพร่ bucket ให้ `avg_toxins_per_sample`, `pct_two_plus`, `pct_three_plus` เป็น `null` ร้อยละที่เป็นสัดส่วนของ positive sample คิดฐานเป็น positive sample
  - ตรวจส่วนที่เหลือของ intersection เทียบกับยอด positive และ bucket ขนาดเดียวกันที่เผยแพร่ให้เป็น `0` หรือ `>= 5` เมื่อซ่อนยอด positive จะเผยแพร่ intersection ได้ต่อเมื่อส่วนที่เหลือเทียบกับ `total_samples` เป็น `>= 5`
  - สำหรับสารพิษแต่ละชนิด ตรวจเฉพาะ intersection ที่มีสารนั้น ให้ส่วนที่เหลือเทียบกับ `positive_count` เป็น `0` หรือ `>= 5` หากซ่อน `positive_count` ให้ตรวจเทียบกับ `tested_count` แทน
- `dominant_toxin`/`dominant_commodity` เป็น `null` เมื่อชื่อนั้นไม่ได้เผยแพร่ (กลุ่ม `< 5` หรือสารที่ซ่อนจำนวนบวก) ส่วน `date_range` ขยายเป็นเต็มเดือน และ `data_through` เป็นวันสิ้นเดือนของช่วงนั้น (ไม่เกินวันนี้)
- `suppressed_count` เป็นจำนวนกลุ่มที่ถูกซ่อน และเป็น `null` เมื่อซ่อนเพียง 1 กลุ่ม; `provinces_covered` นับจังหวัดที่เผยแพร่ ส่วน `active_toxins_detected` นับเฉพาะสารที่มี `positive_count` ซึ่งเผยแพร่ได้และมากกว่า 0
- ถ้ารวมทั้งหมดน้อยกว่า 5 Sample จะได้ `kpis: null`, `date_range: null`, `data_through: null`, `weather: null` ตามตัวอย่างใน API Contract
- ไม่มีเกณฑ์ EU; นับ Positive ด้วย `EXISTS (concentration_ug_kg > 0 AND is_below_lod = FALSE)` ผ่านการ reuse `dashboard.PGStore`/`dashboard.BuildSections` (ไม่มี SQL ซ้ำในแพ็กเกจนี้)
- Weather: ใช้จังหวัดที่เผยแพร่และมี Sample มากที่สุด เรียกผ่าน `WeatherSource` พร้อมวันที่สิ้นสุด `data_through` (เวลา UTC เที่ยงคืน ไม่เกินวันนี้) เพื่อให้ `data.window.end` ตรงกับ `data_through` ของไฟล์; ถ้าไม่มี `data_through` หรือ NASA POWER ขัดข้องจะเผยแพร่ `{"status":"unavailable","data":null}` และไม่ทำให้การเผยแพร่ล้ม

## การเผยแพร่

- `snapshot_id` = `YYYY-MM-DDTHH-MM-SSZ-<12 hex ของ SHA-256 ของ sections>` (ตรงกับ `[A-Za-z0-9_-]+` ที่ตัวตรวจรอบ release กำหนด)
- `expires_at = generated_at + TTL` (ค่าเริ่มต้น 2 ชั่วโมง); `snapshot_url = /<prefix>/versions/<id>.json` (prefix ค่าเริ่มต้น `v2`); `checksum_sha256` คือ SHA-256 ของไบต์ payload ที่เขียนจริง
- ลำดับเขียน `versions/<id>.json` ก่อน `manifest.json` เสมอ [Snapshot Cutover](../../../doc/TechStack/Infrastructure.md#snapshot-cutover)

### คำสั่งรัน

```bash
# production: ใช้โดย infra/aws/publish-snapshot (docker compose exec api ...) ได้ payload ทาง stdout เท่านั้น
agriscan snapshot publish --stdout

# dry-run ในเครื่อง: เขียน <dir>/versions/<id>.json แล้ว <dir>/manifest.json
set -a; . ./.env; set +a
go run ./cmd/agriscan snapshot publish --out-dir /tmp/snapshot --weather=false
```

| ตัวเลือก / ตัวแปร | ค่าเริ่มต้น | รายละเอียด |
|---|---|---|
| `DATABASE_URL` | บังคับ | PostgreSQL 16 DSN |
| `--stdout` / `--out-dir DIR` | บังคับอย่างใดอย่างหนึ่ง | ปลายทางของ `Publisher` (stdout มีแต่ JSON ของ payload ส่วน log อยู่ที่ stderr) |
| `--prefix` / `SNAPSHOT_PREFIX` | `v2` | prefix ใน `snapshot_url` |
| `--ttl` / `SNAPSHOT_TTL` | `2h` | อายุ snapshot (`time.ParseDuration`) |
| `--weather` | `true` | ใส่ weather ของจังหวัดที่เผยแพร่ (`NASA_POWER_BASE_URL` กำหนด endpoint) |

### ข้อจำกัดที่ยังไม่ครอบคลุม

- ป้องกันการคำนวณย้อนจากความสัมพันธ์ที่ตรวจในโค้ดเท่านั้น (ยอดรวม ↔ กลุ่ม, จังหวัด ↔ ภูมิภาค, heatmap ↔ ภูมิภาค/สินค้า, bucket ↔ intersection) ไม่ใช่การรับรอง differential privacy; node และ link ของ network ถูกตรวจส่วนที่เหลือเทียบกับ intersection ที่เผยแพร่ (ซ่อนเมื่อเหลือ 1–4 Sample ใน combination ที่ซ่อน) การซ่อน node ทำให้ link ของมันหายไปด้วย
- ตัวตรวจ [`scripts/ci/snapshot.py`](../../../scripts/ci/snapshot.py) เห็นเพียงร้อยละที่ปัดเศษของ heatmap จึงลองทุกจำนวนบวกที่ปัดได้ร้อยละนั้น และปฏิเสธเมื่อทุกจำนวนเหลือกลุ่มเล็ก ส่วนจำนวนจริงตรวจในโค้ด Go ก่อนเผยแพร่
- Weather ที่มีจังหวัดเผยแพร่ ทดสอบกับ fake และ adapter เท่านั้น ไม่ได้ทดสอบกับ NASA POWER จริง

### ความสอดคล้องกับ infra

[`infra/aws/publish-snapshot`](../../../infra/aws/publish-snapshot) (รันจาก SSM document `PublishSnapshot` บน host) เรียก `agriscan snapshot publish --stdout` ใน container `api` แล้วใช้ [`scripts/ci/snapshot.py --prepare`](../../../scripts/ci/snapshot.py) สร้างและตรวจ `manifest.json` ก่อนอัปโหลดด้วย AWS CLI ด้วยสิทธิ์ `HostRole` (`s3:PutObject` บน `SnapshotBucket`) ดังนั้นไบนารี **ไม่ได้อัปโหลด S3 เอง** (container เข้าถึง IMDS ไม่ได้เพราะ `HttpPutResponseHopLimit: 1`) `Publisher` เป็น interface เล็ก ๆ หากภายหลังต้องการอัปโหลดจากไบนารีให้เพิ่ม implementation S3 โดยไม่ต้องแก้ `Service`
