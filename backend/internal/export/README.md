# `internal/export` — Server-Side Streaming CSV/XLSX Export & Audit Log

โมดูลส่งออกข้อมูล Sample และผลตรวจสารพิษล่าสุด (`GET /api/v1/samples/export`) รองรับทั้ง **Bulk Export** และ **Filter Export** เป็นไฟล์ **CSV (UTF-8 BOM)** และ **XLSX** โดยบังคับสิทธิ์ `sample:export_records` ฝั่งเซิร์ฟเวอร์, รักษาความแม่นยำทศนิยมฐาน 10 (`0.00001`), แสดงค่าต่ำกว่า LOD เป็น `"<LOD"`, ตัดคอลัมน์ EU Risk Level (Q5) และบันทึก `audit_logs`

> **เอกสารอ้างอิง:** [API Contract](../../../doc/APIContract/README.md) · [Export User Stories](../../../doc/UserStory/Export.md) · [Permission Matrix](../../../doc/PermissionMatrix/README.md#matrix) · [`toxins.go`](../samples/toxins.go)

---

> **Wiring (`cmd/agriscan/main.go`):** สถานะ IMPLEMENTED/TESTED `export.NewService(store Store, cfg export.Config)` โดย `Config{MaxSampleIDs (1000), MaxXLSXRows (10000), MaxConcurrentExports (2), MaxFilterValues}` ค่าศูนย์ใช้ค่าเริ่มต้น และ `main.go` ส่ง `MaxFilterValues` จาก env `SAMPLES_MAX_FILTER_VALUES`

---

## 1. โครงสร้างไฟล์ (1:1 Test Pairing)

| Layer / Role | ไฟล์ | ไฟล์เทสคู่กัน | หน้าที่หลัก |
|---|---|---|---|
| Transport | [`handler.go`](./handler.go) | [`handler_test.go`](./handler_test.go) | Route registration (`NoStore` + `IPRateLimiter` + `rbac.Require`), query parsing ผ่าน `samples.ParseQueryFilter`, deferred `openSink`, abort stream ด้วย `http.ErrAbortHandler` และ RFC 9457 error mapping |
| Business Logic | [`service.go`](./service.go) | [`service_test.go`](./service_test.go) | `Export(ctx, format, filter, openSink)` ตรวจ `samples.QueryFilter`/`sample_ids` (`slices.Sort`+`Compact`) + `ActorID > 0`, semaphore (`MaxConcurrentExports = 2`), `MaxXLSXRows = 10000` (ส่งเป็น `Filter.MaxRows` ให้ store ปฏิเสธก่อนอ่านแถวแรก), `openRowWriter`, `OrderToxinCodes`, `WriteAuditLog` (`WithoutCancel`, `Aborted`) |
| Persistence | [`store.go`](./store.go) | [`store_test.go`](./store_test.go) | `PGStore` ภายใน `REPEATABLE READ READ ONLY` tx แยก 4 stage (`checkOwnSampleScope` → `checkMaxRows` → `preflightExport` → `streamExportRows`) ด้วย `samples.BuildWhere` / `OrderBySQL`, index-ordered `pgx.ForEachRow` + `ARRAY_AGG` และ `audit_logs` |
| Format Writers | [`writer.go`](./writer.go) | [`writer_test.go`](./writer_test.go) | `csvRowWriter` (UTF-8 BOM + RFC 4180), `xlsxRowWriter` (`excelize.StreamWriter` + `Flush()` check), และ `excelNumericOrText` (15-digit, `-0`/subnormal text guard) |

---

## 2. Endpoint & Flow การทำงาน (`GET /api/v1/samples/export`)

```mermaid
flowchart LR
    REQ["GET /api/v1/samples/export"] --> MW["NoStore -> IPRateLimiter -> rbac.Require (sample:export_records)"]
    MW --> H["handler.go (parse query + openSink / ErrAbortHandler)"]
    H --> S["service.go (validate + semaphore=2 + MaxXLSXRows + OrderToxinCodes)"]
    S --> ST["store.go (REPEATABLE READ READ ONLY tx)"]
    ST -->|"1. scope check + EXISTS + active toxins"| PG["PostgreSQL 16"]
    ST -->|"2. index cursor + LATERAL ARRAY_AGG"| W["writer.go (CSV UTF-8 BOM / XLSX StreamWriter)"]
    W -->|"3. flush bytes -> WriteAuditLog (WithoutCancel + Aborted flag)"| PG
```

### Query Parameters

| พารามิเตอร์ | รูปแบบ / ค่าที่รับ | รายละเอียด |
|---|---|---|
| `format` *(บังคับ)* | `csv` \| `xlsx` | รูปแบบไฟล์ส่งออก (ถ้าเว้นว่างหรือผิดรูปคืน `400 VALIDATION_ERROR`; โหมด `xlsx` จำกัด `10,000` แถวเพื่อคุม RAM ใน container) |
| `sample_ids` *(ตัวเลือก)* | repeated หรือ comma-separated (สูงสุด `1000`) | ส่งออกเฉพาะรหัสที่ระบุ บทบาทที่ส่งออกได้ทั้งหมดใช้ขอบเขต `lab_all_samples` |
| `search`, `region`, `province`, `sub_type`, `sample_type`, `food_feed_type`, `status`, `from`, `to`, `sort` | ชุดเดียวกับ `GET /api/v1/samples` | `region`/`province`/`sub_type` และ `sample_type` (`field\|market\|storage\|export`) ซ้ำได้ (OR ในฟิลด์, AND ข้ามฟิลด์, AND กับขอบเขตของคำขอ ทั้ง 4 บทบาทแล็บได้ `lab_all_samples`; เฉพาะสามฟิลด์แรกสูงสุด `SAMPLES_MAX_FILTER_VALUES` ค่า, default `20`) และบันทึกใน `audit_logs.metadata.filters` เป็น array; Escape `\`, `%`, `_` ใน `ILIKE`; `from <= to`; ค่า `sort` ตามรายการใน [API Contract](../../../doc/APIContract/README.md#rate-limits) |
| `recorded_by` | `me` | เฉพาะตัวอย่างที่ผู้เรียกบันทึก (รหัสบัญชีมาจาก session) ค่าอื่นหรือส่งซ้ำคืน `400 VALIDATION_ERROR` |

---

## 3. Domain, Precision & Security Guarantees

- **Zero TOCTOU & True Index Streaming:** `PGStore.StreamSamples` ทำงานใน `REPEATABLE READ READ ONLY` tx โดยแยก query แรก (`EXISTS` + distinct normalized active toxins) ออกจาก query ที่สอง (stream ตรงจาก `samples` + `LEFT JOIN LATERAL` + `ARRAY_AGG` ด้วย index โดยไม่มี `COUNT(*) OVER ()` ที่บังคับ PG materialize แถว) ผลของแต่ละ Sample มาเป็นสองอาเรย์ (รหัสสารตามที่เก็บ และค่า) ตัวเขียนไฟล์หาคอลัมน์ของรหัสเองโดยไม่สนตัวพิมพ์และช่องว่างหัวท้าย
- **Deferred HTTP Sink & Safe Mid-Stream Abort:** ยังไม่ส่ง `200 OK` จนกว่า `403`/`404` และ (สำหรับ XLSX) `sw.Flush()` จะผ่านเรียบร้อย หากเกิด `ErrAuditLog` หลังส่งไฟล์ครบแล้วจะ log และคืนสถานะปกติ แต่หาก stream ขาดกลางทางจะ log และทำ `panic(http.ErrAbortHandler)` (ซึ่ง `platform.Recover` ส่งต่อโดยไม่ปน JSON ลงไฟล์)
- **Resource & OOM Protection:** จำกัด `MaxConcurrentExports = 2`, `MaxXLSXRows = 10000` (แนะนำ `csv` สำหรับชุดข้อมูลใหญ่), ทำงานคู่กับ `tmpfs /tmp` `128m` และ `GOMEMLIMIT=400MiB` วัดเมื่อ 2026-12-26 (XLSX 10,000 แถว × สารพิษ 40 ชนิด 2 งานพร้อมกัน): `/tmp` `46 MiB` หรือ `117 MiB` เมื่อทุกแถวมีหมายเหตุ 4,000 ตัวอักษร และหน่วยความจำของ API รวม import กับการเข้าสู่ระบบพร้อมกันไม่เกิน `319 MiB` จาก `512 MiB`
- **Canonical Columns (16 Metadata + Active Toxins):**
  - `sample_id`, `food_feed_type`, `sub_type`, `region`, `province`, `district`, `collection_date` (`NULL` → `""` ไม่ใช่ `"null"`), `purpose`, `sample_type`, `processing_type`, `collected_by`, `additional_info`, `screening_result`, `status`, `recorded_by` (`name` หรือ fallback เป็น `email`), `received_at` (RFC 3339 UTC)
  - ตามด้วยคอลัมน์สารพิษที่มีผลตรวจในชุดข้อมูลที่ส่งออก เรียงลำดับมาตรฐานจาก [`samples.OrderToxinCodes`](../samples/toxins.go) (ไม่มีคอลัมน์ `Risk Level` ตาม Q5)
- **Exact Decimal & `<LOD`:** อ่านค่าจาก PostgreSQL ด้วย `trim_scale(mr.value)::text` (`UPPER(BTRIM())` ใช้เฉพาะกับรายการหัวคอลัมน์), ค่าที่มี `is_below_lod = true` ส่งออกเป็น `"<LOD"`, ค่า `0` จริงคง `"0"`, ช่องที่ไม่ได้ตรวจในแถวเป็น `""`:
  - **CSV:** ใช้ RFC 4180 + UTF-8 BOM (`\xEF\xBB\xBF`) เซลล์ metadata ที่ spreadsheet จะอ่านเป็นสูตร (`= + - @ TAB CR LF`) ถูกเติม `'` ด้วย `platform.EscapeFormula` และ importer ถอดออกให้ (ทั้ง `.csv` และ `.xlsx` เผื่อ CSV ถูกบันทึกเป็น XLSX) จึงคง Import ↔ Export round-trip 100% (`US-EXP-01`); `.xlsx` เขียนข้อความเป็น `inlineStr` ไม่ประเมินสูตร จึงไม่ต้องเติม
  - **XLSX:** ใช้ `excelNumericOrText` เฉพาะเลขไม่ติดลบที่ `>= 0x1p-1022` (ตัด `-0` และ IEEE-754 subnormal ออก), `<= 15` significant digits และ round-trip ผ่าน `strconv.FormatFloat(f, 'f', -1, 64)` ได้ค่าเดิมตรงทุกตัวอักษร
- **Server-Side Audit Log:** บันทึก `action = 'sample.export_records'` ลง `audit_logs` ด้วย `context.WithoutCancel(ctx)` + timeout `3s` (ครอบคลุมทั้งกรณีสำเร็จและกรณี client ตัดการเชื่อมต่อหลังส่งแถวออกไปแล้วด้วย `aborted: true`)

---

## 4. Error Mapping

| Condition | HTTP Status | Problem `code` |
|---|---|---|
| Invalid `format`, empty/oversized `sample_ids`, `MaxXLSXRows` exceeded, bad date/enum/sort | `400` | `VALIDATION_ERROR` |
| Unauthenticated (`Guest`) | `401` | `MISSING_TOKEN` |
| Authenticated without `sample:export_records` | `403` | `INSUFFICIENT_PERMISSION` |
| Missing or unknown request scope, or an explicit sample ID outside `own_samples` (no role has that scope for export today) | `403` | `SCOPE_FORBIDDEN` |
| Zero rows match scope + filters (no `audit_logs` written) | `404` | `NO_RECORDS_TO_EXPORT` |
| Per-IP limiter or `MaxConcurrentExports` saturated (`Retry-After`) | `429` | `RATE_LIMIT_EXCEEDED` |
| PostgreSQL or XLSX flush error before response headers open | `503` | `SERVICE_UNAVAILABLE` |

---

## 5. การทดสอบและการตรวจสอบ

```bash
export PATH="$HOME/.bun/bin:$HOME/go/bin:$PATH"
set -a && source ../.env && set +a
go test -race -count=1 -coverprofile=coverage.out ./internal/export && go tool cover -func=coverage.out && rm -f coverage.out
go test -fuzz=^FuzzExcelNumericOrText$ -fuzztime=10s ./internal/export
go test -run='^$' -bench=BenchmarkExport -benchmem ./internal/export
gremlins unleash --timeout-coefficient=5 --workers=4 --threshold-efficacy=90 ./internal/export
```
