# Tech Stack: Backend (AgriScan Pro รุ่น Rewrite)

> **สถานะเอกสาร (ตรวจเทียบ `go.mod` และ `main.go` ที่ `215780d`)**: บันทึก Tech Stack ฝั่ง Backend ฉบับกระชับสำหรับรุ่น MVP — ยึด Go Standard Library เป็นหลัก ตัด dependency และ layer ที่ไม่จำเป็นออก (21 ธันวาคม 2026)  
> **เอกสารที่เกี่ยวข้อง**: [บันทึกส่งต่อ](../agent.md) · [Frontend](./Frontend.md) · [Database](./Database.md) · [API Contract](../APIContract/README.md) · [Permission Matrix](../PermissionMatrix/README.md#matrix)

---

## 1. Core Stack ที่ยืนยัน (`[ทีมยืนยัน]`)

| ชั้นงาน | เทคโนโลยี | บทบาทและเหตุผล |
|---|---|---|

| **Language & Runtime** | **Go 1.27.5** (Single Binary) | ใช้ toolchain เดียวกันในเครื่องพัฒนา CI และ build image สำหรับ HTTP API (`serve`) และ `healthcheck`; CLI `snapshot publish` เป็น IMPLEMENTED (dispatch ใน [`main.go`](../../backend/cmd/agriscan/main.go)); ไม่มี CLI `backup` ใน binary [`go.mod`](../../backend/go.mod) ระบุ `go 1.27.5` [Go release history](https://go.dev/doc/devel/release#go1.27.0) |
| **Database** | **PostgreSQL 16** | ใช้ server และเครื่องมือ backup/restore major 16 ตาม [Database.md](./Database.md) |
| **Concurrency & Background Tasks** | **Go Stdlib Native** (`time.AfterFunc` + `sync.Mutex`) | `internal/backup` ทำ On-Demand DB Backup (+5 นาที Debounce) ในตัว process โดยเขียน marker ให้ systemd path unit บน host รัน `backup-db` และใช้ SSM/cron เดิมสำหรับ Snapshot รายชั่วโมง ส่วน Daily/Weekly ใช้ systemd timer — ไม่ต้องเพิ่ม queue framework หรือ worker container แยก |

---

## 2. ชุดแพ็กเกจระดับ MVP (Stdlib-First)

| หมวด | แพ็กเกจที่เลือก | เหตุผลที่ผูกกับความต้องการ MVP |
|---|---|---|
| **HTTP Router & JSON** | **Go 1.22+ stdlib `net/http.ServeMux`** + `encoding/json` | รองรับ method routing และ path params (`"GET /api/v1/samples/{sample_id}"`) ในตัวแล้ว — 0 external router deps สำหรับ route ตาม [API Contract](../APIContract/README.md); ตรวจ `X-Origin-Verify` และจำกัดขนาด multipart request โดยเผื่อ metadata จากเพดานไฟล์ 20 MiB |
| **PostgreSQL Driver** | **`jackc/pgx/v5` v5.13.0** (`pgxpool`) | เขียน SQL จริงโดยตรงและ scan ด้วย `rows.Scan` / `pgx.CollectRows` (`RowToStructByPos` ใน `ingestion/store.go`) โดยไม่ต้องเพิ่ม `sqlc` codegen pipeline |
| **Database Migrations** | **`goose` CLI ภายนอก** (ไม่อยู่ใน `go.mod`) | ไฟล์ SQL `+goose Up/Down` ใน [`backend/db/migrations`](../../backend/db/migrations) (`00001`–`00010`) รันด้วย `goose -dir backend/db/migrations postgres "$DATABASE_URL" up` ในเครื่องตาม [README](../../README.md) ส่วน [`ci.yml`](../../.github/workflows/ci.yml) และ[สคริปต์ deploy](../../infra/aws/deploy) เรียก `goose` ที่ติดตั้งใน image กับ `/app/db/migrations` Go code ไม่เรียกเอง |
| **Excel & CSV Processing** | **`encoding/csv`** + **`github.com/xuri/excelize/v2` v2.11.1** (ตรงกับ `go.mod`) | ล็อกเวอร์ชันใน `go.mod` และ `go.sum` รุ่นนี้กำหนด Go ขั้นต่ำ 1.26.0 ใช้ตัวอ่านและรายการ 41 สารชุดเดียวกันสำหรับ Preview และ Commit [Excelize go.mod](https://github.com/xuri/excelize/blob/v2.11.1/go.mod) |
| **Auth & Security** | **`crypto/hmac` (`platform.HMACSigner`)** · `golang.org/x/crypto` v0.62.0 (`argon2`) · stdlib `net/http` Google OAuth code flow (token + userinfo endpoint) · `golang.org/x/time` v0.16.0 (`rate`) | Access (`15m`) / Refresh (`7d`) / OAuth state (`10m`) tokens ด้วย HMAC-SHA256 stdlib (`user_sessions` เพิกถอนทีละอุปกรณ์, `users.token_version` เพิกถอนทั้งบัญชี), Greenfield Argon2id, Google OIDC (invite-only) และ rate limit |
| **Object Storage (S3)** | AWS CLI ในสคริปต์บน host ([`publish-snapshot`](../../infra/aws/publish-snapshot), [`backup-db`](../../infra/aws/backup-db)) Go ไม่ใช้ AWS SDK | อัปโหลด Public Dashboard Snapshot JSON (version-first / `manifest.json`-last) และไฟล์ `pg_dump` ขึ้น S3 (ยังไม่มีหลักฐานการ deploy) |
| **Logging & Health** | **`log/slog`** (stdlib) + `GET /health` | JSON access log พร้อม `X-Request-ID`; `/health` ตรวจ `pgxpool.Ping()` timeout 2s ตอบ 503 ถ้า DB ล่ม และ `agriscan healthcheck` ใช้เป็น Docker HEALTHCHECK |
| **Testing** | `testing` (stdlib) + PostgreSQL 16 จริงผ่าน `DATABASE_URL` | `store_test.go` ต่อ DB จริง (ค่าเริ่มต้น `127.0.0.1:5436`) CI ใช้ PostgreSQL service ไม่ใช้ `testcontainers-go` (ไม่อยู่ใน `go.mod`) มี Fuzz test ใน `samples`/`ingestion`/`export` |

---

## 3. สถาปัตยกรรม Backend: Lean Modular Monolith (Single Binary)

แยกชั้นชัด (`HTTP Handler` → `Auth/RBAC Middleware` → `Service` → `Repository/pgx`) ใน binary เดียว (`cmd/agriscan`) ปัจจุบันมี 5 คำสั่ง (IMPLEMENTED):
- `agriscan serve` — HTTP API server (มี debounce timer ของ On-Demand Backup ใน process)
- `agriscan healthcheck` — GET `/health` บน loopback
- `agriscan snapshot publish (--stdout | --out-dir DIR)` — สร้าง Public Snapshot v2 (ยอดสรุปของทุกกลุ่มทั้งแล็บ) เป็น `versions/<id>.json` (+ `manifest.json` ในโหมด `--out-dir`); การอัปโหลด S3 ทำโดย `infra/aws/publish-snapshot`
- `agriscan create-admin -email EMAIL -name NAME`: สร้าง Administrator คนแรกของระบบ
- `agriscan import-legacy [-write]`: ย้ายตัวอย่าง ผลตรวจ และขั้นตอนจากสำเนาฐานเดิม ([คู่มือ](../DatabaseERD/README.md))

ส่วน `pg_dump -Fc` + `pg_restore --list` + S3 ทำโดยสคริปต์ host `infra/aws/backup-db` ไม่มี CLI `backup` ใน binary เพราะ container ไม่เข้าถึง instance metadata

```text
backend/
├── cmd/agriscan/            # Single entrypoint: serve | healthcheck | snapshot publish | create-admin | import-legacy (IMPLEMENTED)
├── internal/
│   ├── platform/            # [IMPLEMENTED] RFC 9457, slog, SecurityHeaders, OriginVerify, IPRateLimiter, HMACSigner
│   ├── auth/                # [IMPLEMENTED] Login (Argon2id), Google OIDC, HMAC tokens + refresh cookie, session ต่ออุปกรณ์ (user_sessions), ลืมรหัสผ่าน (password_resets), /me
│   ├── rbac/                # [IMPLEMENTED] Action + DataScope policy map & Require(action) middleware
│   ├── apidoc/              # [IMPLEMENTED] GET /api/v1/openapi.json: OpenAPI 3.1 เขียนมือ embed ใน binary, ETag, เทสเทียบ route/DTO
│   ├── audit/               # [IMPLEMENTED] Activity log: action catalog, audit_logs writer, GET /api/v1/audit-logs
│   ├── users/               # [IMPLEMENTED] บัญชีผู้ใช้: รายการ สร้าง แก้ไข ลบ, รหัสผ่านชั่วคราว, Administrator คนแรก
│   ├── mail/                # [IMPLEMENTED] ส่งอีเมลผ่าน SMTP สำหรับลิงก์ตั้งรหัสผ่านใหม่
│   ├── legacydata/          # [IMPLEMENTED] ย้ายข้อมูลจากสำเนาฐานเดิม (import-legacy)
│   ├── locations/           # [IMPLEMENTED] จังหวัด อำเภอ ภูมิภาค และชื่อที่ไฟล์นำเข้ารับ
│   ├── samples/             # [IMPLEMENTED] List/Detail (own/lab scope), embedded 41-toxin catalog (toxins.go)
│   ├── ingestion/           # [IMPLEMENTED] Templates CSV/XLSX + Stateless preview + Streaming commit (Overwrite/Skip + <LOD)
│   ├── export/              # [IMPLEMENTED] Streaming Bulk/Filter CSV (UTF-8 BOM) & XLSX พร้อม "<LOD" + AuditLog
│   ├── dashboard/           # [IMPLEMENTED] Internal KPI (> 0, ไม่มี EU threshold), Filter, Co-contamination
│   ├── weather/             # [IMPLEMENTED] NASA POWER client (timeout 8s) + DB cache (TTL 6h) + stale fallback + window cap
│   ├── snapshot/            # [IMPLEMENTED] Public Snapshot publisher (ยอดสรุปของทุกกลุ่ม) + SHA-256; อัปโหลด S3 โดย infra/aws/publish-snapshot
│   └── backup/              # [IMPLEMENTED] Debounced (+5m/15m cap, sync.Mutex + time.AfterFunc) marker file; pg_dump -> S3 ทำโดย infra/aws/backup-db
└── db/migrations/           # goose SQL migrations (00001_initial_schema, 00002_samples_received_at_indexes, 00003_sample_process_logs, 00004_users_temporary_password, 00005_audit_log_indexes, 00006_process_log_performed_by, 00007_import_jobs, 00008_user_sessions, 00009_legacy_roles, 00010_password_resets); Go code ไม่รันเอง
```

### 3.1 การบังคับสิทธิ์ Action + Data Scope (Q3)
- Policy อยู่ใน Go map (`map[Role][]Permission` ใน [`internal/rbac/policy.go`](../../backend/internal/rbac/policy.go)) แยก 14 Actions ([Permission Matrix](../PermissionMatrix/README.md#matrix)) (โดย `dashboard:view_internal` แยกจาก `sample:export_records`) และย้ายขึ้น DB ได้ทันทีเมื่อสร้างหน้าจอ Custom Role UI ในอนาคต
- Middleware ใส่ `DataScope` ของ Action ที่กำลังทำใน `context.Context` ขอบเขต `own_samples` กรอง `s.recorded_by_id` ส่วน `lab_all_samples` ครอบคลุมฐานข้อมูลของแล็บนั้นตามสมมติฐานหนึ่งแล็บต่อฐานข้อมูล งานอ่าน ส่งออก และ Dashboard ของบทบาทแล็บทั้งสี่ใช้ `lab_all_samples` ส่วน `own_samples` ใช้กับการแก้ไขและนำเข้าผลของ `research_assistant` การเขียนทับรหัสเดิมต้องตรวจ `sample:import_results` เพิ่มใน transaction ของแถว

ระบบใช้ Greenfield Authentication (**Argon2id** ล้วนสำหรับรหัสผ่าน + Invite-Only **Google OIDC** ที่ล็อก `provider_user_id`) โดยไม่มี legacy Django PBKDF2 password migration [รายละเอียด `internal/auth`](../../backend/internal/auth/README.md) · [รายละเอียด `internal/rbac`](../../backend/internal/rbac/README.md)

### 3.2 Import & Export แบบเรียบง่าย (Zero Staging Tables)
- **Stateless Preview → งานเบื้องหลัง (`US-IMP-01..03`, Q2):**
  1. Preview อ่าน CSV/XLSX ≤ 20 MiB แล้วคืนรหัสซ้ำและแถวผิด สำหรับ `create` ออก signed `preview_token` ผูกผู้ใช้ โหมด ไฟล์ และชุดรหัสซ้ำ
  2. Commit `create` ตรวจ token กับไฟล์และ `confirmed_duplicate_ids` ก่อนเขียน รหัสใหม่ใช้ unique constraint กันการชนพร้อมกัน รหัสที่ชนหลัง Preview เข้ารายงาน `DUPLICATE_REQUIRES_CONFIRMATION` เฉพาะแถวที่อนุมัติให้เขียนทับและผ่านสิทธิ์แก้ผลจึงอัปเดตได้ ส่วน `update` ล็อกและตรวจขอบเขต Sample เดิม คงเจ้าของกับเวลารับ แล้วอัปเดตเฉพาะคอลัมน์ที่มีในไฟล์ ให้ transaction ของแต่ละแถวครอบคลุม Sample ผลตรวจ และ audit ตั้งเวลา backup เมื่อเขียนสำเร็จ [สัญญา Import](../APIContract/README.md#import-confirmation)
  3. Commit ตอบ `202` หลังตรวจ preview token และรหัสซ้ำที่ยืนยันในโหมด `create` หรือตรวจทั้งไฟล์ในโหมด `update` ตัวทำงานหนึ่ง goroutine ใน process ของ API บันทึกต่อจากตาราง `import_jobs` ทำต่อหลัง restart ได้โดยไม่ซ้ำและไม่ข้าม จึงไม่ต้องมี message queue หรือ container เพิ่ม [งานนำเข้าเบื้องหลัง](../APIContract/README.md#import-jobs)
- **Streaming Export** อ่าน PostgreSQL `NUMERIC` เป็นค่าทศนิยมโดยรักษาความละเอียดจนถึง CSV/XLSX และแปลง `is_below_lod=true` เป็น `"<LOD"` ตาม [สเปกไฟล์](../APIContract/README.md)

### 3.3 On-Demand DB Backup (+5 นาที Debounce)
- เมื่อ Import เขียนสำเร็จ ให้ตั้ง timer 5 นาทีหลัง commit ล่าสุด และให้ timer ครบกำหนดอย่างช้าสุด 15 นาทีหลัง commit แรกที่รอสำรอง ระยะรอล็อก เวลา dump และอัปโหลดเกิดหลัง timer ครบกำหนด
- เมื่อ timer ครบ API เขียนไฟล์ marker (`BACKUP_REQUEST_FILE`) บนโฟลเดอร์ที่ bind จาก host แล้ว systemd path unit รัน `backup-db on-demand` ซึ่งลบ marker หลังได้ล็อกและก่อน dump เพื่อให้ commit ระหว่าง dump ตั้งรอบใหม่ได้
- ใช้ `pg_advisory_lock` ประสานงานกับ Daily/Pre-deploy backup รัน `pg_dump -Fc` และ `pg_restore --list` รุ่น 16 ก่อนอัปโหลดขึ้น Private S3 เมื่อ SIGTERM ให้พยายามทำงานค้างภายในเวลาปิด process หาก process หยุดกะทันหัน timer ในหน่วยความจำสูญหายได้ จุดกู้คืนอ้างอิงสำเนาที่กู้ได้จริง [แผนกู้คืน](./Infrastructure.md#backup-recovery-point)

---

## 4. Build, Testing และ CI/CD (Go)

| ขั้นตอน | คำสั่ง | หมายเหตุ |
|---|---|---|
| Lint, Vet & Vulncheck | `golangci-lint run ./...` · `govulncheck ./...` | 0 lint/gosec issues และ 0 vulnerabilities ในโค้ด — CI pin `golangci-lint v2.16.0` / `govulncheck v1.11.0` ([ci.yml](../../.github/workflows/ci.yml)); ไบนารี lint ต้อง build ด้วย Go ไม่ต่ำกว่าเวอร์ชันใน `go.mod` (1.27.5) และ `go` ใน PATH ต้องเป็น 1.27.5 จริง (GOTOOLCHAIN toolchain switch เพียงอย่างเดียวไม่พอสำหรับ `govulncheck`) |
| Unit & Integration Test | `go test -race -count=1 -coverprofile=coverage.out ./...` | เปิด `-race`, ต่อ PostgreSQL 16 จริง และบังคับ Statement Coverage **100.0%** |
| Mutation & Fuzz Testing | `gremlins unleash --threshold-efficacy 90` (เฉพาะ `scripts/verify.sh --full` และ `mutation.yml` รายสัปดาห์) · `go test -fuzz=...` | ยืนยันความคมของเทส (`>= 90%`) และ exact decimal / streaming CSV parser invariants |
| Production Image | Build ด้วย `golang:1.27.5` แล้วใช้ `debian:bookworm-slim` ที่ติดตั้ง `postgresql-client-16` จาก PostgreSQL Apt Repository | ใน CI ให้ตรวจ `pg_dump --version` และ `pg_restore --version` ใน runtime image และซ้อม dump/restore กับ PostgreSQL 16 ลงฐานว่าง [PostgreSQL Apt สำหรับ Debian](https://www.postgresql.org/download/linux/debian/) |
