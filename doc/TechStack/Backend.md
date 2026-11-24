# Tech Stack: Backend (AgriScan Pro รุ่น Rewrite)

> **สถานะเอกสาร**: บันทึก Tech Stack ฝั่ง Backend ฉบับกระชับสำหรับรุ่น MVP — ยึด Go Standard Library เป็นหลัก ตัด dependency และ layer ที่ไม่จำเป็นออก (22 พฤศจิกายน 2026)  
> **เอกสารที่เกี่ยวข้อง**: [บันทึกส่งต่อ](../agent.md) · [Frontend](./Frontend.md) · [Database](./Database.md) · [API Contract](../APIContract/README.md) · [Permission Matrix](../PermissionMatrix/README.md#matrix)

---

## 1. Core Stack ที่ยืนยัน (`[ทีมยืนยัน]`)

| ชั้นงาน | เทคโนโลยี | บทบาทและเหตุผล |
|---|---|---|
| **Language & Runtime** | **Go 1.26.11** (Single Binary) | ใช้ toolchain เดียวกันในเครื่องพัฒนา CI และ build image สำหรับ HTTP API และ CLI `snapshot` / `backup` [Go release history](https://go.dev/doc/devel/release#go1.26.0) |
| **Database** | **PostgreSQL 16** | ใช้ server และเครื่องมือ backup/restore major 16 ตาม [Database.md](./Database.md) |
| **Concurrency & Background Tasks** | **Go Stdlib Native** (`time.AfterFunc` + `sync.Mutex` + goroutines) | จัดการ On-Demand DB Backup (+5 นาที Debounce) ในตัว process และใช้ SSM/cron เดิมสำหรับ Snapshot รายชั่วโมงและ Daily Backup — ไม่ต้องเพิ่ม queue framework หรือ worker container แยก |

---

## 2. ชุดแพ็กเกจระดับ MVP (Stdlib-First)

| หมวด | แพ็กเกจที่เลือก | เหตุผลที่ผูกกับความต้องการ MVP |
|---|---|---|
| **HTTP Router & JSON** | **Go 1.22+ stdlib `net/http.ServeMux`** + `encoding/json` | รองรับ method routing และ path params (`"GET /api/v1/samples/{sample_id}"`) ในตัวแล้ว — 0 external router deps สำหรับ ~15 routes; ตรวจ `X-Origin-Verify` และจำกัดขนาด multipart request โดยเผื่อ metadata จากเพดานไฟล์ 20 MB |
| **PostgreSQL Driver** | **`jackc/pgx/v5`** (`pgxpool`, `pgx.CollectRows`, `pgx.CopyFrom`) | เขียน SQL จริงโดยตรงและ scan เข้า struct ด้วย `pgx.RowToStructByName` โดยไม่ต้องเพิ่ม `sqlc` codegen pipeline สำหรับ ~15 queries |
| **Database Migrations** | **`pressly/goose/v3`** | SQL migration ตรงไปตรงมา รันแยกในขั้นตอน deploy ได้ชัดเจน |
| **Excel & CSV Processing** | **`encoding/csv`** + **`github.com/xuri/excelize/v2` v2.11.1** | ล็อกเวอร์ชันใน `go.mod` และ `go.sum` รุ่นนี้กำหนด Go ขั้นต่ำ 1.26.0 ใช้ตัวอ่านและรายการ 41 สารชุดเดียวกันสำหรับ Preview และ Commit [Excelize go.mod](https://github.com/xuri/excelize/blob/v2.11.1/go.mod) |
| **Auth & Security** | **`crypto/hmac` (`platform.HMACSigner`)** · `x/crypto/argon2` · stdlib `net/http` Google OIDC · `x/time/rate` | Access (`15m`) / Refresh (`7d`) / OAuth state (`10m`) tokens ด้วย HMAC-SHA256 stdlib (`users.token_version` สำหรับเพิกถอนทันที), Greenfield Argon2id, Google OIDC (invite-only) และ rate limit |
| **Object Storage (S3)** | **`aws-sdk-go-v2/service/s3`** | อัปโหลด Public Dashboard Snapshot JSON (version-first / `manifest.json`-last) และไฟล์ `pg_dump` ขึ้น S3 |
| **Logging & Health** | **`log/slog`** (stdlib) + `GET /health` | Structured JSON logging พร้อม `X-Request-ID` และ endpoint เดียวตรวจ `pgxpool.Ping()` |
| **Testing** | `testing` + `testcontainers-go` | รัน integration test กับ **PostgreSQL 16 จริง** ใน CI (แก้ปัญหา CI ใช้ SQLite ของระบบเดิม) |

---

## 3. สถาปัตยกรรม Backend: Lean Modular Monolith (Single Binary)

แยกชั้นชัด (`HTTP Handler` → `Auth/RBAC Middleware` → `Service` → `Repository/pgx`) ใน binary เดียว (`cmd/agriscan`) ที่มี 3 โหมดการรัน:
- `agriscan serve` — HTTP API server + in-process debounced On-Demand DB Backup (`+5m`)
- `agriscan snapshot publish` — สร้างและอัปโหลด Public Dashboard Snapshot ขึ้น S3 (เรียกผ่าน SSM hourly cron)
- `agriscan backup run --prefix=daily|pre-migration` — รัน `pg_dump -Fc` + ตรวจ `pg_restore --list` + อัปโหลดขึ้น Backup S3

```text
backend/
├── cmd/agriscan/            # Single entrypoint: serve | healthcheck (Implemented); snapshot | backup (Planned Phase 4-5)
├── internal/
│   ├── platform/            # [Phase 1] RFC 9457, slog, SecurityHeaders, OriginVerify, IPRateLimiter, HMACSigner
│   ├── auth/                # [Phase 1] Login (Argon2id), Google OIDC, HMAC tokens + refresh cookie (token_version), /me
│   ├── rbac/                # [Phase 1] Action + DataScope policy map & Require(action) middleware
│   ├── samples/             # [Phase 2] List/Detail (own/lab scope), embedded 41-toxin catalog (toxins.go)
│   ├── ingestion/           # [Phase 2] Templates CSV/XLSX + Stateless preview + Streaming commit (Overwrite/Skip + <LOD)
│   ├── export/              # [Phase 3 - Planned] Streaming Bulk/Filter CSV (UTF-8 BOM) & XLSX พร้อม "<LOD" + AuditLog
│   ├── dashboard/           # [Phase 4 - Planned] Internal KPI (> 0, ไม่มี EU threshold), Filter, Co-contamination
│   ├── weather/             # [Phase 4 - Planned] NASA POWER HTTP client (timeout 5–10s) + DB cache (ON CONFLICT) + stale fallback
│   ├── snapshot/            # [Phase 4 - Planned] Public Snapshot builder (suppression >= 5 ปิด fallback leak) + SHA-256 + S3 Put
│   └── backup/              # [Phase 5 - Planned] Debounced (+5m, sync.Mutex + time.AfterFunc) & pg_advisory_lock pg_dump -> S3
└── db/migrations/           # goose SQL migrations (00001_initial_schema, 00002_samples_received_at_indexes)
```

### 3.1 การบังคับสิทธิ์ Action + Data Scope (Q3)
- Policy อยู่ใน Go map (`map[Role][]Permission` ใน [`internal/rbac/policy.go`](../../backend/internal/rbac/policy.go)) แยก 7 MVP Actions ชัดเจน (โดย `dashboard:view_internal` แยกจาก `sample:export_records`) และย้ายขึ้น DB ได้ทันทีเมื่อสร้างหน้าจอ Custom Role UI ในอนาคต
- Middleware ใส่ `DataScope` ของ Action ที่กำลังทำใน `context.Context` ขอบเขต `own_samples` กรอง `s.recorded_by_id` ส่วน `lab_all_samples` ครอบคลุมฐานข้อมูลของแล็บนั้นตามสมมติฐานหนึ่งแล็บต่อฐานข้อมูล การเขียนทับรหัสเดิมต้องตรวจ `sample:import_results` เพิ่มใน transaction ของแถว

ระบบใช้ Greenfield Authentication (**Argon2id** ล้วนสำหรับรหัสผ่าน + Invite-Only **Google OIDC** ที่ล็อก `provider_user_id`) โดยไม่มี legacy Django PBKDF2 password migration [รายละเอียด `internal/auth`](../../backend/internal/auth/README.md) · [รายละเอียด `internal/rbac`](../../backend/internal/rbac/README.md)

### 3.2 Import & Export แบบเรียบง่าย (Zero Staging Tables)
- **Stateless Preview → Direct Commit (`US-IMP-01..03`, Q2):**
  1. Preview อ่าน CSV/XLSX ≤ 20 MB แล้วคืนรหัสซ้ำและแถวผิด สำหรับ `create` ออก signed `preview_token` ผูกผู้ใช้ โหมด ไฟล์ และชุดรหัสซ้ำ
  2. Commit `create` ตรวจ token กับไฟล์และ `confirmed_duplicate_ids` ก่อนเขียน รหัสใหม่ใช้ unique constraint กันการชนพร้อมกัน รหัสที่ชนหลัง Preview เข้ารายงาน `DUPLICATE_REQUIRES_CONFIRMATION` เฉพาะแถวที่อนุมัติให้เขียนทับและผ่านสิทธิ์แก้ผลจึงอัปเดตได้ ส่วน `update` ล็อกและตรวจขอบเขต Sample เดิม คงเจ้าของกับเวลารับ แล้วอัปเดตเฉพาะคอลัมน์ที่มีในไฟล์ ให้ transaction ของแต่ละแถวครอบคลุม Sample ผลตรวจ และ audit ตั้งเวลา backup เมื่อเขียนสำเร็จ [สัญญา Import](../APIContract/README.md#import-confirmation)
- **Streaming Export** อ่าน PostgreSQL `NUMERIC` เป็นค่าทศนิยมโดยรักษาความละเอียดจนถึง CSV/XLSX และแปลง `is_below_lod=true` เป็น `"<LOD"` ตาม [สเปกไฟล์](../APIContract/README.md)

### 3.3 On-Demand DB Backup (+5 นาที Debounce)
- เมื่อ Import เขียนสำเร็จ ให้ตั้ง timer 5 นาทีหลัง commit ล่าสุด และให้ timer ครบกำหนดอย่างช้าสุด 15 นาทีหลัง commit แรกที่รอสำรอง ระยะรอล็อก เวลา dump และอัปโหลดเกิดหลัง timer ครบกำหนด
- ใช้ `pg_advisory_lock` ประสานงานกับ Daily/Pre-deploy backup รัน `pg_dump -Fc` และ `pg_restore --list` รุ่น 16 ก่อนอัปโหลดขึ้น Private S3 เมื่อ SIGTERM ให้พยายามทำงานค้างภายในเวลาปิด process หาก process หยุดกะทันหัน timer ในหน่วยความจำสูญหายได้ จุดกู้คืนอ้างอิงสำเนาที่กู้ได้จริง [แผนกู้คืน](./Infrastructure.md#backup-recovery-point)

---

## 4. Build, Testing และ CI/CD (Go)

| ขั้นตอน | คำสั่ง | หมายเหตุ |
|---|---|---|
| Lint, Vet & Vulncheck | `golangci-lint run ./...` · `govulncheck ./...` | 0 lint/gosec issues และ 0 vulnerabilities ในโค้ด |
| Unit & Integration Test | `go test -race -count=1 -coverprofile=coverage.out ./...` | เปิด `-race`, ต่อ PostgreSQL 16 จริง และบังคับ Statement Coverage **100.0%** |
| Mutation & Fuzz Testing | `gremlins unleash --threshold-efficacy=90` · `go test -fuzz=...` | ยืนยันความคมของเทส (`>= 90%`) และ exact decimal / streaming CSV parser invariants |
| Production Image | Build ด้วย `golang:1.26.11` แล้วใช้ `debian:bookworm-slim` ที่ติดตั้ง `postgresql-client-16` จาก PostgreSQL Apt Repository | ใน CI ให้ตรวจ `pg_dump --version` และ `pg_restore --version` ใน runtime image และซ้อม dump/restore กับ PostgreSQL 16 ลงฐานว่าง [PostgreSQL Apt สำหรับ Debian](https://www.postgresql.org/download/linux/debian/) |
