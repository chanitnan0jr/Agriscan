# `internal/dashboard` — Dashboard ภายใน

**สถานะ MVP — พัฒนาแล้ว** ให้บริการ `GET /api/v1/dashboard` (`schema_version: 2`, `snake_case` 100%) สำหรับ KPI ข้อมูลพื้นที่ กราฟสารพิษ Heatmap และการปนเปื้อนร่วม [Dashboard User Stories](../../../doc/UserStory/Dashboard.md#us-dash-01) · [API Contract](../../../doc/APIContract/README.md#dashboard-counts)

## โครงสร้างไฟล์ (Clean 3-Layer + 1:1 Tests)

- [handler.go](handler.go) ↔ [handler_test.go](handler_test.go) — HTTP Transport (`GET /api/v1/dashboard`) ภายใต้ `platform.NoStore`, `IPRateLimiter` และ `rbac.Require(rbac.ActionDashboardInternal)`
- [service.go](service.go) ↔ [service_test.go](service_test.go) — ตรวจสอบตัวกรอง (`samples.QueryFilter.NormalizeAndValidate`), ดึง `filter_options` ของ `DataScope` แยกจากแถวที่กรอง และประกอบผลลัพธ์ `schema_version: 2`
- [store.go](store.go) ↔ [store_test.go](store_test.go) — `Store` interface และ `PGStore` (`LoadFilterOptions`, `LoadSamples` ด้วย `LEFT JOIN LATERAL` สแกน `mycotoxin_results` รอบเดียวต่อ Sample) บน PostgreSQL 16 จริง
- [aggregator.go](aggregator.go) ↔ [aggregator_test.go](aggregator_test.go) — Normalize `SampleRow` ครั้งเดียวตอนต้นและคำนวณ `kpis`, `regional`, `commodities`, `toxins`, `heatmap`, `co_contamination` (UpSet Top 15 + Co-occurrence Network)
