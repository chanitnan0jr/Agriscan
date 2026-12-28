# `internal/weather` — NASA POWER Environmental Correlation & DB Cache

โมดูลข้อมูลสภาพอากาศสำหรับ Dashboard ภายใน (`GET /api/v1/dashboard/weather`) ใช้สิทธิ์ `dashboard:view_internal` เพื่อเลือกพิกัดจังหวัดและช่วงวันที่ (สูงสุด `30` วัน) ตาม `DataScope` ของผู้ใช้ พร้อมแคชในตาราง `external_weather_cache` บน PostgreSQL 16 และกลไก fallback แบบ 3 สถานะ (`fresh` / `stale` / `unavailable`)

> **เอกสารอ้างอิง:** [Dashboard User Stories](../../../doc/UserStory/Dashboard.md#us-dash-01) · [API Contract](../../../doc/APIContract/README.md) · [`cmd/agriscan`](../../cmd/agriscan/README.md)

---

> **Wiring (`cmd/agriscan/main.go`):** สถานะ IMPLEMENTED/TESTED `weather.NewService(store, client, weather.Config{CacheTTL, MaxWindow, MaxFilterValues, Now})` โดย `main.go` ส่ง `MaxWindow` จาก `WEATHER_MAX_WINDOW_DAYS` (ค่าเริ่มต้น `30`) และ `MaxFilterValues` จาก `SAMPLES_MAX_FILTER_VALUES` ส่วน `weather.NewHTTPClient(NASA_POWER_BASE_URL, 0)` สร้าง client

---

## 1. โครงสร้างไฟล์ (1:1 Test Pairing)

| Layer / Role | ไฟล์ | ไฟล์เทสคู่กัน | หน้าที่หลัก |
|---|---|---|---|
| Transport | [`handler.go`](./handler.go) | [`handler_test.go`](./handler_test.go) | Route registration (`NoStore` + `IPRateLimiter` + `rbac.Require(ActionDashboardInternal)`), `samples.ParseQueryFilter` และ RFC 9457 error mapping |
| Business Logic | [`service.go`](./service.go) | [`service_test.go`](./service_test.go) | `GetWeather` เลือกจังหวัด/ช่วงวัน, `decodeCachedWeather` ตรวจแคชสด/หมดอายุ และ `fetchAndCache` ดึง NASA POWER + บันทึกแคช (TTL เริ่มต้น `6h`, window สูงสุด `30` วัน) |
| Persistence | [`store.go`](./store.go) | [`store_test.go`](./store_test.go) | `Store` interface และ `PGStore` (`ResolveScopeStats`, `GetCache`, `UpsertCache`) บน PostgreSQL 16 จริง |
| External Client | [`client.go`](./client.go) | [`client_test.go`](./client_test.go) | `Client` interface และ `HTTPClient` ดึงข้อมูลรายชั่วโมง (`T2M,RH2M,PRECTOTCORR,TS`, `community=AG`) จาก `NASA_POWER_BASE_URL` |
| Geo & Aggregation | [`coords.go`](./coords.go) | [`coords_test.go`](./coords_test.go) | `LookupProvince` (ถามชื่อจังหวัดจาก [`internal/locations`](../locations/README.md) ซึ่งเป็นเจ้าของตารางพิกัด 77 จังหวัด) + `Thailand centroid`, `ResolveWindow`, `CacheKey` และ `AggregateDailyPoints` ด้วย stack `runningMean` |

---

## 2. Endpoint & Cache Fallback Flow (`GET /api/v1/dashboard/weather`)

```mermaid
flowchart TD
    REQ["GET /api/v1/dashboard/weather"] --> MW["NoStore -> IPRateLimiter (5 req/s, burst 10) -> rbac.Require"]
    MW --> STATS["ResolveScopeStats (topProvince, maxDate) + LookupProvince + ResolveWindow (<= 30d)"]
    STATS --> CACHE["GetCache(cacheKey) -> decodeCachedWeather"]
    CACHE -->|"Valid & ExpiresAt > now"| FRESH["200 { status: fresh, data }"]
    CACHE -->|"Miss or Expired"| FETCH["fetchAndCache -> NASA POWER Hourly -> AggregateDailyPoints -> UpsertCache (TTL 6h)"]
    FETCH -->|"Success"| FRESH
    FETCH -->|"Upstream Error & Stale Cache Exists"| STALE["200 { status: stale, data }"]
    FETCH -->|"Upstream Error & No Cache"| UNAVAIL["200 { status: unavailable, data: null }"]
```

### Query Parameters

- ใช้ตัวกรองชุดเดียวกับ [`GET /api/v1/dashboard`](../dashboard/README.md) ผ่าน `samples.ParseQueryFilter`
- `region`/`province`/`sub_type`/`sample_type` ซ้ำได้ (OR ในฟิลด์, AND ข้ามฟิลด์, AND กับขอบเขตของคำขอ; `region`/`province`/`sub_type` สูงสุด `SAMPLES_MAX_FILTER_VALUES` ค่า ส่วน `sample_type` เป็น `field\|market\|storage\|export` และไม่มีเพดานจำนวนค่า) และ `ResolveScopeStats` ใช้ `= ANY($n::text[])`
- `recorded_by=me` กรองเฉพาะตัวอย่างที่ผู้เรียกบันทึก ค่าอื่นหรือส่งซ้ำได้ `400 VALIDATION_ERROR`
- หากระบุ `province` เดียวที่อยู่ในตาราง 77 จังหวัดไทยจะใช้พิกัดจังหวัดนั้น หากระบุหลายจังหวัดหรือไม่ได้ระบุจะใช้จังหวัดที่มีจำนวนตัวอย่างสูงสุดในขอบเขตที่กรอง (`topProvince`) และ fallback เป็น `Thailand` centroid

### Window (`data.window`)

`data.window = { start, end, max_days, capped }` (`start`/`end` เป็น `YYYY-MM-DD` ของช่วงที่ใช้จริง) `max_days` มาจาก env `WEATHER_MAX_WINDOW_DAYS` (ค่าเริ่มต้น `30`, ช่วง `1`–`366`, ค่าผิดทำให้ API ไม่เริ่มทำงาน) ฉีดผ่าน `weather.Config{MaxWindow}` ใน `cmd/agriscan/main.go` `capped = true` เมื่อ `from` ที่ขออยู่ก่อน `end - (max_days - 1)` แล้วถูกตัด ค่านี้คำนวณใหม่ทุกคำขอ ไม่ถูกเก็บใน cache

---

## 3. Domain & Hot-Path Performance Guarantees

- **Graceful Degradation:** ความล้มเหลวของ NASA POWER หรือผล JSON เสียไม่ทำให้หน้า Dashboard พัง — ระบบคืน `200 OK` พร้อม `status: "stale"` (เมื่อมีแคชเก่า) หรือ `status: "unavailable"` (เมื่อไม่มีแคช)
- **Sentinel Filtering (`-999`):** ตัดค่า missing sentinel ของ NASA POWER (`-999` พอดี) ออกจากค่าเฉลี่ยรายวันและภาพรวมอัตโนมัติ
- **Zero Intermediate Slices & ~24x Fewer `time.Parse` Calls ([`coords.go`](./coords.go)):**
  - `AggregateDailyPoints()` ใช้ stack value struct `runningMean` และ `collectDays()` แทนการจอง intermediate heap slice 4 ตัวต่อวัน
  - `accumulateDaily()` แคชการตรวจวันที่ 8 หลักใน map ต่อวัน (`if !seen && !isValidDayStamp(day)`) ลดการเรียก `time.Parse` จากทุกชั่วโมงเหลือวันละ 1 ครั้ง

---

## 4. Error Mapping

| Condition | HTTP Status | Problem `code` |
|---|---|---|
| Invalid filter date, enum, or `from > to` | `400` | `VALIDATION_ERROR` |
| Unauthenticated (`Guest`) | `401` | `MISSING_TOKEN` |
| Authenticated without `dashboard:view_internal` | `403` | `INSUFFICIENT_PERMISSION` |
| Scope violation (`samples.ErrScopeForbidden`) | `403` | `SCOPE_FORBIDDEN` |
| Per-IP rate limit exceeded (`5 req/s, burst 10`) | `429` | `RATE_LIMIT_EXCEEDED` |
| PostgreSQL error on `ResolveScopeStats` or `GetCache` | `503` | `SERVICE_UNAVAILABLE` |

---

## 5. การทดสอบและการตรวจสอบ

```bash
export PATH="$HOME/.bun/bin:$HOME/go/bin:$PATH"
set -a && source ../.env && set +a
go test -race -count=1 -coverprofile=coverage.out ./internal/weather && go tool cover -func=coverage.out && rm -f coverage.out
golangci-lint run ./internal/weather
gremlins unleash --timeout-coefficient=5 --workers=4 --threshold-efficacy=90 ./internal/weather
```
