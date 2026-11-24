# `internal/weather` — ข้อมูลสภาพอากาศ NASA POWER

**สถานะ MVP — พัฒนาแล้ว** ให้บริการ `GET /api/v1/dashboard/weather` ภายใต้ `dashboard:view_internal` รับพื้นที่และช่วงวันที่เดียวกับที่ Dashboard ใช้แสดงกราฟ [API Contract](../../../doc/APIContract/README.md) · [Dashboard User Stories](../../../doc/UserStory/Dashboard.md#us-dash-01)

## โครงสร้างไฟล์ (Clean 3-Layer + 1:1 Tests)

- [handler.go](handler.go) ↔ [handler_test.go](handler_test.go) — HTTP Transport (`GET /api/v1/dashboard/weather`) ภายใต้ `platform.NoStore`, `IPRateLimiter` และ `rbac.Require(rbac.ActionDashboardInternal)`
- [service.go](service.go) ↔ [service_test.go](service_test.go) — เลือกพิกัดจังหวัด/ช่วงวันที่ (สูงสุด 30 วัน), ตรวจสอบ `external_weather_cache` และ fallback `fresh | stale | unavailable`
- [store.go](store.go) ↔ [store_test.go](store_test.go) — `Store` interface และ `PGStore` (`ResolveScopeStats`, `GetCache`, `UpsertCache`) บน PostgreSQL 16 จริง
- [client.go](client.go) ↔ [client_test.go](client_test.go) — `Client` interface และ `HTTPClient` ดึงข้อมูลรายชั่วโมง (`T2M,RH2M,PRECTOTCORR,TS`, `community=AG`) จาก NASA POWER
- [coords.go](coords.go) ↔ [coords_test.go](coords_test.go) — ตารางพิกัด 77 จังหวัดไทย + `Thailand centroid`, การตัดค่า `-999` และการคำนวณค่าเฉลี่ยรายวัน (`points`) และภาพรวม (`summary`)
