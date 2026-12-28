# `internal/dashboard` — Internal Analytical Dashboard (`schema_version: 2`)

โมดูลสรุปข้อมูลเชิงวิเคราะห์ภายใน (`GET /api/v1/dashboard`) สำหรับ KPI, การกระจายตัวตามภูมิภาค/จังหวัด, กลุ่มสินค้า, ความเข้มข้นสารพิษ, Heatmap และ Co-Contamination (UpSet Top 15 + Co-occurrence Network) โดยให้ `administrator`, `head_researcher`, `researcher` และ `research_assistant` ใช้สิทธิ์ `dashboard:view_internal` ขอบเขต `lab_all_samples` และตัดเกณฑ์ EU ออกจาก MVP ทั้งหมด

> **เอกสารอ้างอิง:** [Dashboard User Stories](../../../doc/UserStory/Dashboard.md#us-dash-01) · [API Contract](../../../doc/APIContract/README.md#dashboard-counts) · [Shared Query & Toxins](../samples/README.md)

---

> **Wiring (`cmd/agriscan/main.go`):** สถานะ IMPLEMENTED/TESTED `dashboard.NewService(store Store, maxFilterValues int)` ใช้ค่า `SAMPLES_MAX_FILTER_VALUES` ร่วมกับ samples และ `Handler.Register(mux, limiter)` ลงทะเบียน `GET /api/v1/dashboard` (`dashboard:view_internal`) เพียงเส้นทางเดียว ส่วน `GET /api/v1/dashboard/weather` เป็นของ [`weather`](../weather/README.md)

---

## 1. โครงสร้างไฟล์ (1:1 Test Pairing)

| Layer / Role | ไฟล์ | ไฟล์เทสคู่กัน | หน้าที่หลัก |
|---|---|---|---|
| Transport | [`handler.go`](./handler.go) | [`handler_test.go`](./handler_test.go) | Route registration (`NoStore` + `IPRateLimiter` + `rbac.Require(ActionDashboardInternal)`), parse filter ผ่าน `samples.ParseQueryFilter` และตอบ JSON / RFC 9457 |
| Business Logic | [`service.go`](./service.go) | [`service_test.go`](./service_test.go) | ตรวจสอบ `samples.QueryFilter.NormalizeAndValidate`, โหลด `filter_options` ตาม `DataScope` แยกจากแถวที่กรอง และประกอบ payload `schema_version: 2` |
| Persistence | [`store.go`](./store.go) | [`store_test.go`](./store_test.go) | `Store` interface และ `PGStore` (`Load` อ่านแถวและตัวเลือกใน transaction เดียวแบบ `REPEATABLE READ READ ONLY` แถวใช้ `LEFT JOIN LATERAL` สแกน `mycotoxin_results` รอบเดียวต่อ Sample และแถวที่มีรายการสารพิษเหมือนกันใช้ slice เดียวกัน จึงห้ามแก้ค่าใน slice) บน PostgreSQL 16 จริง |
| Aggregation | [`aggregator.go`](./aggregator.go) | [`aggregator_test.go`](./aggregator_test.go) | คำนวณ `kpis`, `regional`, `commodities`, `toxins`, `heatmap` และ `co_contamination` (`buildIntersections`, `buildCoOccurrenceNetwork`) |

---

## 2. Endpoint & Flow การทำงาน (`GET /api/v1/dashboard`)

```mermaid
flowchart LR
    REQ["GET /api/v1/dashboard"] --> MW["NoStore -> IPRateLimiter (5 req/s, burst 10) -> rbac.Require (dashboard:view_internal)"]
    MW --> H["handler.go (samples.ParseQueryFilter)"]
    H --> S["service.go (NormalizeAndValidate)"]
    S -->|"Load: ตัวเลือก (DataScope) และแถว (BuildWhere + LATERAL) ใน transaction เดียว"| PG["PostgreSQL 16"]
    PG --> AGG["aggregator.go (BuildSections -> schema_version: 2)"]
    AGG --> RESP["200 JSON (snake_case)"]
```

### Query Parameters

| พารามิเตอร์ | รูปแบบ / ค่าที่รับ | รายละเอียด |
|---|---|---|
| `search`, `region`, `province`, `sub_type`, `sample_type`, `food_feed_type`, `status`, `from`, `to` | ชุดเดียวกับ [`internal/samples`](../samples/README.md) | ตรวจผ่าน `samples.ParseQueryFilter` และ `NormalizeAndValidate` (`from <= to`, whitelist enum); `region`/`province`/`sub_type`/`sample_type` ซ้ำได้ (OR ในฟิลด์, AND ข้ามฟิลด์, กรองตามเจ้าของเพิ่มเมื่อขอบเขตเป็น `own_samples`) โดย `region`/`province`/`sub_type` จำกัดด้วย `SAMPLES_MAX_FILTER_VALUES` (default `20`, เกินได้ `400`) ส่วน `sample_type` (`field\|market\|storage\|export`) ไม่มีเพดานจำนวนค่า |
| `recorded_by` | `me` | เฉพาะตัวอย่างที่ผู้เรียกบันทึก (รหัสบัญชีมาจาก session) ค่าอื่นหรือส่งซ้ำได้ `400` |

---

## 3. Domain & Hot-Path Performance Guarantees

- **Positive Sample Rule:** นับ Positive Sample เฉพาะตัวอย่างที่มีอย่างน้อย 1 สารที่ `concentration_ug_kg > 0 AND is_below_lod = FALSE` และไม่มีการคำนวณหรือส่งออก EU Risk Level ใน MVP
- **Filter Options Isolation:** `Load` ดึงตัวเลือกทั้งหมดภายใน `DataScope` ของผู้ใช้แยกจากแถวที่ถูกกรอง เพื่อให้แถบตัวกรองบน UI ยังใช้งานได้แม้ผลกรองเป็น `0` แถว
- **Zero-Alloc Struct Keys & Lightweight Accumulators ([`aggregator.go`](./aggregator.go)):**
  - ใช้ value struct `countPair` (`add(bool)`) และ `provinceAccumulator` แทนโครงสร้างที่มี map ว่างไม่ได้ใช้งาน
  - `sections.heatmap.cells[]` คืน `{ region, commodity, sample_count, positive_count, positive_pct }` โดย `positive_count` เป็นจำนวนเต็มแม่นยำจาก `countPair` เดียวกับ `positive_pct` ใช้ทั้งใน Internal Dashboard และ Public Snapshot v2 (`scripts/ci/snapshot.py` บังคับให้มี)
  - ใช้ comparable struct keys (`heatmapKey`, `toxinPair`) แทนการต่อ string + `strings.Cut`
  - แยก `buildCoContamination()` เป็น `buildIntersections()` (เก็บ precomputed key คู่ไว้ใน item เพื่อตัด `O(N log N)` `strings.Join` ใน sort comparator), `buildCoOccurrenceNetwork()`, `sortedKeys()` และ hoist `coContamBucketKeys` เป็น package-level

---

## 4. Error Mapping

| Condition | HTTP Status | Problem `code` |
|---|---|---|
| Invalid filter date, enum, or `from > to` | `400` | `VALIDATION_ERROR` |
| Unauthenticated (`Guest`) | `401` | `MISSING_TOKEN` |
| Authenticated without `dashboard:view_internal` | `403` | `INSUFFICIENT_PERMISSION` |
| Scope violation (`samples.ErrScopeForbidden`) | `403` | `SCOPE_FORBIDDEN` |
| Per-IP rate limit exceeded (`5 req/s, burst 10`) | `429` | `RATE_LIMIT_EXCEEDED` |
| PostgreSQL query failure | `503` | `SERVICE_UNAVAILABLE` |

---

## 5. การทดสอบและการตรวจสอบ

```bash
export PATH="$HOME/.bun/bin:$HOME/go/bin:$PATH"
set -a && source ../.env && set +a
go test -race -count=1 -coverprofile=coverage.out ./internal/dashboard && go tool cover -func=coverage.out && rm -f coverage.out
golangci-lint run ./internal/dashboard
gremlins unleash --timeout-coefficient=5 --workers=4 --threshold-efficacy=90 ./internal/dashboard
```
