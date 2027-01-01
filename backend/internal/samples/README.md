# `internal/samples` — Scoped Sample Query, Detail Lookup & 41-Mycotoxin Catalog

โมดูลอ่านรายการและรายละเอียด Sample ตามสิทธิ์ พร้อมดูแลตัวกรองกลาง (`QueryFilter`) และ catalog สารพิษจากเชื้อรา 41 ชนิดที่ใช้ร่วมกับ [Ingestion](../ingestion/README.md), [Export](../export/README.md), [Dashboard](../dashboard/README.md) และ [Weather](../weather/README.md)

> **เอกสารอ้างอิง:** [API Contract](../../../doc/APIContract/README.md) · [PostgreSQL Migrations](../../db/migrations/00001_initial_schema.sql) · [Received-At Index Migration](../../db/migrations/00002_samples_received_at_indexes.sql) · [Process Logs Migration](../../db/migrations/00003_sample_process_logs.sql)

---

> **Wiring (`cmd/agriscan/main.go`):** สถานะ IMPLEMENTED/TESTED `samples.NewService(store Store, cfg samples.Config)` โดย `Config{MaxFilterValues, MaxDelete}` (`MaxDelete` ค่าเริ่มต้น `samples.DefaultMaxDelete = 100`, ช่วง `SAMPLES_MAX_DELETE` `1`–`250`; `MaxFilterValues` ค่าเริ่มต้น `samples.DefaultMaxFilterValues = 20`, ช่วง `SAMPLES_MAX_FILTER_VALUES` `1`–`1000`) และ `samples.NewHandler(svc)` ลงทะเบียนเส้นทางด้วย `Register(mux)` (`/samples`, `/samples/{sample_id}`, `/sample-details`, `/sample-filter-options`, `POST /sample-deletions`) เกินจำนวนค่าต่อฟิลด์คืน `400 VALIDATION_ERROR` ผ่าน `ValidateFilterLimits`

---

## 1. โครงสร้างไฟล์ (1:1 Test Pairing)

| Layer / Role | ไฟล์ | ไฟล์เทสคู่กัน | หน้าที่หลัก |
|---|---|---|---|
| Transport | [`handler.go`](./handler.go) | [`handler_test.go`](./handler_test.go) | Route registration (`rbac.Require`), แปลง query params และส่ง JSON/RFC 9457 |
| Business Logic | [`service.go`](./service.go) | [`service_test.go`](./service_test.go) | ตั้งค่า pagination ตรวจ filter และ sort ตรวจ scope ของ Sample และเติมชื่อสารพิษ |
| Persistence | [`store.go`](./store.go) | [`store_test.go`](./store_test.go) | ใช้ parameterized SQL บน PostgreSQL 16 และนับผลตรวจด้วย `LEFT JOIN LATERAL` |
| Process Steps | [`process.go`](./process.go), [`store_process.go`](./store_process.go) | [`process_test.go`](./process_test.go), [`store_process_test.go`](./store_process_test.go) | ตาราง 6 ขั้นตอนพร้อมลำดับและ status, ตรวจขั้นถัดไป, เพิ่มขั้นตอนและ `SyncProcessLog` ที่ `ingestion` ใช้ร่วม |
| Bulk Insert | [`store_bulk.go`](./store_bulk.go) | [`store_bulk_test.go`](./store_bulk_test.go) | `InsertSamples` เขียน Sample ใหม่หลายตัวพร้อมผลตรวจและขั้นตอนแรกใน SQL เดียวให้ `ingestion` รหัสที่มีอยู่แล้วไม่ถูกแตะ |
| Shared Query | [`query.go`](./query.go) | [`query_test.go`](./query_test.go) | `QueryFilter`, `ParseQueryFilter` (`parseOptionalDate`), zero-alloc `NormalizeAndValidate`, `BuildWhere` และ `OrderBySQL` ใช้ร่วมกับ `export`, `dashboard` และ `weather` |
| Domain Catalog | [`toxins.go`](./toxins.go) | [`toxins_test.go`](./toxins_test.go) | 41 mycotoxin specs, 40 template codes, `ResolveToxinCode` และ `NormalizeHeaderToken` |

---

## 2. Endpoints & Query Behavior

```mermaid
flowchart LR
    REQ["GET /api/v1/samples, /samples/{sample_id} หรือ /sample-details"] --> MW["Auth middleware → RBAC sample:view_list_detail"]
    MW --> HND["Handler อ่าน query หรือ sample_id"]
    HND --> SVC["Service ตรวจ query และขอบเขตการอ่านรายละเอียด"]
    SVC --> STR["PGStore ใช้ SQL ค้นข้อมูลและนับผลตรวจ"]
    STR --> PG["PostgreSQL 16"]
```

ทั้งสอง endpoint ใช้ Bearer access token และส่ง `Cache-Control: no-store` เมื่อไม่มี token จะได้ `401 MISSING_TOKEN` เมื่อ token ใช้ไม่ได้จะได้ `401 INVALID_TOKEN` และเมื่อบัญชีไม่มีสิทธิ์จะได้ `403 INSUFFICIENT_PERMISSION` หากอ่านฐานข้อมูลล้มเหลว ทั้งสอง endpoint คืน `503 SERVICE_UNAVAILABLE` [Auth](../auth/README.md) · [RBAC](../rbac/README.md)

### `GET /api/v1/samples` (สิทธิ์ `sample:view_list_detail`)

- `administrator`, `head_researcher`, `researcher` และ `research_assistant` ดูรายการและรายละเอียดตัวอย่างได้ทั้งแล็บด้วย `lab_all_samples`
- `page` เริ่มที่ `1` และ `page_size` มีค่าเริ่มต้น `25` ทั้งสอง parameter ต้องเป็นจำนวนเต็มบวก และระบบลด `page_size` ที่เกิน `100` ลงเป็น `100`
- `search` ค้นหาข้อความใน `sample_id`, `sub_type` และ `province` โดยไม่แยกตัวพิมพ์เล็กใหญ่ และมอง `\`, `%`, `_` เป็นอักขระตามตัว
- `region`, `province`, `sub_type`, `sample_type` ซ้ำได้ (`?region=Central&region=Northern`): ตัดช่องว่าง ตัดค่าว่างและค่าซ้ำโดยคงลำดับแรกที่พบ ค่าในฟิลด์เดียวกันเป็น OR (`= ANY($n::text[])`) ต่างฟิลด์เป็น AND และกรองด้วย `recorded_by_id` เพิ่มเมื่อขอบเขตเป็น `own_samples` `QueryFilter.Region/Province/SubType/SampleType` เป็น `[]string` จำนวนค่าไม่ซ้ำของ `region`/`province`/`sub_type` ถูกจำกัดด้วย `SAMPLES_MAX_FILTER_VALUES` (ค่าเริ่มต้น `20`, ฉีดผ่าน `Config.MaxFilterValues` และตรวจด้วย `ValidateFilterLimits` ใน service) เกินหรือไม่ใช่ UTF-8 ได้ `400 VALIDATION_ERROR` ส่วน `sample_type` รับได้เฉพาะ `field`, `market`, `storage`, `export` (ค่าอื่นหรือไม่ใช่ UTF-8 ได้ `400 VALIDATION_ERROR`) และไม่มีเพดานจำนวนค่าเพราะมีเพียงสี่ค่า
- `recorded_by=me` กรองเฉพาะตัวอย่างที่ผู้เรียกบันทึก โดยใช้รหัสบัญชีจาก session ค่าว่างคือไม่กรอง ค่าอื่นหรือส่งซ้ำได้ `400 VALIDATION_ERROR`
- ตัวกรองแบบตรงค่ารองรับ `food_feed_type` (`food` หรือ `feed`) และ `status` (`pending`, `in_progress`, `completed`, `flagged` หรือ `in_analysis` ซึ่งเลือกทั้ง `pending` และ `in_progress`)
- `from` และ `to` กรอง `collection_date` แบบรวมวันขอบเขต รับ `YYYY-MM-DD` และระบุด้านใดด้านหนึ่งได้ เมื่อระบุช่วงเวลา Sample ที่ `collection_date` เป็น `null` จะไม่อยู่ในผลลัพธ์
- `sort` มีค่าเริ่มต้น `received_at_desc` และรองรับ `received_at_asc`, `collection_date_desc`, `collection_date_asc`, `sample_id_asc`, `sample_id_desc` และ `region`, `province`, `district`, `food_feed_type`, `status` แต่ละตัวต่อท้ายด้วย `_asc` หรือ `_desc` เมื่อวันที่เรียงเท่ากันจะใช้ `id` ตัดสิน การเรียงตาม `collection_date` และ `food_feed_type` วางค่า `null` ไว้ท้ายรายการ
- ค่า pagination (รวม `page` ที่ทำให้ offset ล้น `math.MaxInt`), วัน, enum และ sort ที่ผิดรูปแบบ รวมถึง `from` หลัง `to` จะได้ `400 VALIDATION_ERROR`

ผลลัพธ์มี `data`, `total`, `status_counts`, `page` และ `page_size` โดย `total` นับทั้งหมดตาม filter และ scope ส่วน `status_counts` (`pending`, `in_progress`, `completed`, `flagged`) นับใน query เดียวกันตาม filter และ scope เดียวกันยกเว้น `status` ครบสี่คีย์เสมอ ส่วนหน้าที่ไม่มีข้อมูลคืน `data: []` แต่ละแถวใน `data[]` เป็น `SampleListItem` คือ `SampleSummary` กับ `process_state` ซึ่งเป็น `state` ของแถวล่าสุดใน `sample_process_logs` (เรียงตาม `id` สูงสุด) หรือ `null` เมื่อไม่มี และค้นเฉพาะแถวของหน้าปัจจุบัน

### `GET /api/v1/sample-details?sample_id=...` และ `GET /api/v1/samples/{sample_id}` (สิทธิ์ `sample:view_list_detail`)

- ใช้ `GET /api/v1/sample-details?sample_id=...` สำหรับรหัสที่มีอักขระพิเศษ (`/`, `+`, `%`, `..`) หรือชน path ของ Export โดยต้องส่งพารามิเตอร์ `sample_id` ครบ 1 ค่าที่ parse ได้ และไม่ว่างหลัง `strings.TrimSpace` (`400 VALIDATION_ERROR`)
- หากไม่พบใน DB คืน `404 RESOURCE_NOT_FOUND`
- ตรวจความเป็นเจ้าของด้วย `scope.CanAccessOwner(detail.RecordedByID)` หากอยู่นอกขอบเขตคืน `403 SCOPE_FORBIDDEN`
- ผลลัพธ์เพิ่ม `additional_info`, `created_at` และ `mycotoxin_results` จากข้อมูลสรุป (ไม่มี `process_state`) แต่ละผลตรวจมี `toxin_code`, `label`, `value`, `is_below_lod`, `unit` และ `updated_at` ตัวอย่างที่ยังไม่มีผลตรวจคืน `mycotoxin_results: []` ส่วน `process_logs` เรียงจากขั้นแรกไปล่าสุด

---

## 3. Domain & Performance Guarantees

- `value` เป็น string ที่ได้จาก `mr.value::text` โดยตรง จึงรักษาทศนิยมของ PostgreSQL `NUMERIC` เช่น `"0.00001"` ได้ครบ ผลต่ำกว่า LOD ใช้ `is_below_lod: true` ควบคู่กับค่าในฐานข้อมูล
- `tested_toxin_count` นับทุกแถวผลตรวจ `positive_toxin_count` นับเฉพาะแถวที่ `value > 0` และ `is_below_lod = false` ทั้ง list และ detail ใช้ `LEFT JOIN LATERAL` คำนวณตัวนับต่อ Sample
- การเรียงเริ่มต้นรองรับด้วย index `idx_samples_owner_received` บน `(recorded_by_id, received_at DESC, id DESC)` และ `idx_samples_received_desc` บน `(received_at DESC, id DESC)` [Migration 00002](../../db/migrations/00002_samples_received_at_indexes.sql)
- Catalog มี **41 รหัส** รวม `UNKNOWN` [toxins.go](./toxins.go)
  - `TemplateToxinCodes()` คืน **40 รหัส** ในลำดับมาตรฐานสำหรับแม่แบบ Import โดยเว้น `UNKNOWN`
  - `NormalizeHeaderToken(s)` แปลงเป็นตัวพิมพ์เล็ก ASCII ล้วน (ตัดช่องว่าง ขีด จุด อักขระพิเศษ)
  - `ResolveToxinCode(header)` รองรับทั้งรหัสย่อ, ชื่อเต็ม, alias (`15acetyldon`, `3acetyldon`, `don3glucoside`) และตัด suffix ของเครื่องแล็บ/หน่วย (`finalconc`, `finalconcentration`, `results`, `result`, `ugkg`, `ngg`, `ppb`)

---

## 4. การทดสอบและการตรวจสอบ

รันจาก `backend/` ด้วย Go เวอร์ชันใน [`go.mod`](../../go.mod) ชุด `TestPGStoreIntegration` ใช้ PostgreSQL 16 ที่ลง migrations แล้ว โดยอ่าน `DATABASE_URL` และใช้ `127.0.0.1:5436` เป็นค่าเริ่มต้นเมื่อไม่ได้ตั้งค่า หากเชื่อมต่อไม่ได้ เทสจะแสดง `SKIP` ในผล `-v`

```bash
set -a
source ../.env
set +a
go test -race -count=1 -v -coverprofile=coverage.out ./internal/samples
go tool cover -func=coverage.out
```

รัน mutation testing เมื่อมี `gremlins` และฐานข้อมูลทดสอบพร้อมใช้

```bash
gremlins unleash --timeout-coefficient=5 --workers=4 --threshold-efficacy=90 ./internal/samples
```

`GET /api/v1/sample-filter-options` คืน `{ locations, sub_types, toxins, provinces }` โดย `provinces` คือ `[{ province, province_th, region, districts }]` จาก [`internal/locations`](../locations/README.md) (77 จังหวัด สร้างครั้งเดียวตอนโหลดแพ็กเกจ ค่าเดียวกันทุก scope และ `districts` เป็น `[]` เมื่อไม่มีข้อเสนอแนะ) ใช้ทำตัวเลือกจังหวัดในฟอร์ม และ `toxins` คือ `[{ code, label, family }]` จาก `WritableToxins()` (catalog เดียวกับ import ไม่รวม `UNKNOWN` ที่ write API ปฏิเสธ) ผู้เรียกทุก scope ที่มีสิทธิ์ดูรายการได้ค่าเดียวกัน และ `sub_types` เป็น `sub_type` ที่ไม่ซ้ำ ตัดช่องว่าง ไม่ว่าง เรียงตามตัวอักษรแบบไม่แยกตัวพิมพ์เล็ก-ใหญ่ (ค่าที่ต่างกันเพียงตัวพิมพ์เรียงตามไบต์) จากข้อมูลในขอบเขตของบัญชี ทั้ง 4 บทบาทแล็บได้ `lab_all_samples` สำหรับ `sample:view_list_detail` จึงได้ค่าของทั้งแล็บ และคืน `403` เมื่อ scope ไม่อนุญาต

## เขียน Sample (`POST` / `PATCH` / `DELETE /api/v1/samples` และ `POST /api/v1/sample-deletions`)

สัญญา request/response อยู่ที่ [API Contract §2.2](../../../doc/APIContract/README.md#sample-writes) โค้ด: ตรวจค่าและ merge patch ใน [`mutation.go`](./mutation.go) (`region`/`province` ผ่าน `locations.Validate` เก็บชื่อ canonical: `POST` ต้องมีคู่ที่ตรงกัน, `PATCH` ตรวจเฉพาะที่ส่ง, `province` อย่างเดียวตั้ง `region` ให้, `region` อย่างเดียว → `REGION_MISMATCH`) (ใช้ `ParseToxinCell` ใน [`decimal.go`](./decimal.go) และ enum catalog ชุดเดียวกับ Import), Service `Create`/`Update`/`Delete`, SQL ใน [`store_write.go`](./store_write.go) (transaction เดียวต่อคำสั่ง ล็อก `FOR UPDATE` ตรวจ scope + `updated_at` แล้วเขียน `audit_logs`; รหัสที่เซิร์ฟเวอร์สร้างเริ่มที่เลขลำดับสูงสุดของ prefix นั้น +1 แล้วข้ามเลขของ Sample ที่ถูกลบ) · `LockSample`, `SaveChanges` และ `UpsertResults` เป็นทางเขียนเดียวที่ `ingestion` ใช้ร่วมด้วย จึงได้ค่าก่อนและหลังแบบเดียวกันจากคำสั่ง SQL เดียว · `remove_mycotoxin_results` ลบผลที่ระบุใน `removeResults` และคืนค่าที่หายไปให้ audit ใช้ query `lostResults` ร่วมกับการลบทั้ง Sample

ขั้นตอนของกระบวนการ (`POST /api/v1/samples/{sample_id}/process-steps`) ใช้ `processSteps` ใน [`process.go`](./process.go) เป็นแหล่งเดียวของลำดับและ status ส่วน `RegisterProcess`/`SyncProcessLog` ใน [`store_process.go`](./store_process.go) ทำให้การสร้างและการบันทึกผลเพิ่มขั้นตอนใน transaction เดียวกับการเขียนเสมอ Sample ใหม่จาก Import ได้ขั้นตอนเดียวกันจาก `InsertSamples` · ถอยขั้นล่าสุด (`POST /api/v1/samples/{sample_id}/process-step-reversals`, สิทธิ์ `sample:reverse_process`) ลบแถวล่าสุดแล้วตั้ง status จากขั้นที่เหลือ โดย `registered` ถอยไม่ได้

`PATCH` ใช้ขอบเขต `sample:edit` ผู้ช่วยวิจัยแก้ได้เฉพาะตัวอย่างที่ตนบันทึก และได้รับ `403 SCOPE_FORBIDDEN` เมื่อแก้ตัวอย่างของบัญชีอื่น

**ลบหลาย Sample (`POST /api/v1/sample-deletions`)** (สิทธิ์ `sample:delete`, เฉพาะ Administrator): body `{"sample_ids": [...]}` ผ่าน `platform.DecodeJSONBody` (≤ 64 KiB, ไม่รับฟิลด์แปลกปลอม) → `Service.DeleteSamples` ตัดช่องว่าง ตัดค่าซ้ำคงลำดับแรก ตรวจว่าไม่ว่าง/ไม่เกิน `Config.MaxDelete` (`SAMPLES_MAX_DELETE`) → `PGStore.DeleteSamples` เปิด transaction เดียว อ่านรหัสที่มีเรียง `ORDER BY id` แล้วเรียก `LockSample` ตามลำดับนั้นให้ครบก่อนลบ (ตรวจ scope ใต้ lock, กัน deadlock) ถ้ามีรหัสใดขาดจะคืน `MissingSamplesError` โดยไม่ลบและไม่เขียน audit (`404 RESOURCE_NOT_FOUND` พร้อม `errors[]` ต่อรหัสที่ขาด) จากนั้นทุกแถวใช้ `deleteWithCopy` และ `writeAudit` แบบเดียวกับ `DeleteSample` (`sample.delete` ต่อ Sample) แล้ว commit ครั้งเดียว
