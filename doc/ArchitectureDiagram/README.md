# System Architecture ของ AgriScan Pro รุ่น Rewrite (MVP)

เอกสารนี้สรุปสถาปัตยกรรมระบบฉบับกระชับ (**Lean Modular Monolith · 2 Containers บน EC2 · 9 ตาราง PostgreSQL**) สอดคล้องกับมติ Q1–Q7, Permission Matrix และเอกสาร Tech Stack ทั้ง 4 ด้าน เปิดภาพในแต่ละหัวข้อได้ทันที หรือเปิดต้นฉบับสองหน้าใน diagrams.net เพื่อแก้ไข [ต้นฉบับแผนภาพ](./AgriScan-System-Architecture.drawio) · [บันทึกส่งต่อ](../agent.md) · [Tech Stack](../TechStack/Backend.md) · [CLI Entrypoint](../../backend/cmd/agriscan/README.md)


> **สถานะเทียบกับโค้ด (ตรวจที่ commit `8929e77`):** เอกสารนี้แยกส่วน **IMPLEMENTED** (มีใน `backend/cmd/agriscan/main.go` และต่อ route แล้ว) ออกจาก **PLANNED** (มีแค่ README หรือแผนใน `infra/aws`) ชัดเจน ภาพ SVG/drawio เป็นสถาปัตยกรรมเป้าหมายรวมส่วน PLANNED จึง **ไม่ใช่ภาพของระบบที่รันอยู่** ดูแผนภาพ Mermaid ในหัวข้อ 2.1–2.3 และ 3.1 แทน

| ส่วนประกอบ | สถานะ | หลักฐาน |
|---|---|---|
| `auth` · `rbac` · `samples` · `ingestion` · `export` · `dashboard` · `weather` · `platform` | IMPLEMENTED (มี `_test.go` คู่ทุกไฟล์) | [`main.go` L121-L128](../../backend/cmd/agriscan/main.go) ต่อ handler ทั้ง 6 โมดูล |
| `internal/snapshot` (Public Snapshot v2, suppression `< 5`) | PLANNED: มีแค่ [README](../../backend/internal/snapshot/README.md) ไม่มีไฟล์ `.go` และไม่ถูก import ใน `main.go` | `ls backend/internal/snapshot` |
| `internal/backup` (debounced `pg_dump` → S3) | PLANNED: มีแค่ [README](../../backend/internal/backup/README.md) | `ls backend/internal/backup` |
| CLI `snapshot publish` / `backup run` | PLANNED: `run()` รับเฉพาะ `serve` และ `healthcheck` | [`main.go` L49-L60](../../backend/cmd/agriscan/main.go) |
| AWS (CloudFront ×2, S3 ×3, EC2, ECR, SSM, DLM) | PLANNED: มีเทมเพลต [`infra/aws/production.yml`](../../infra/aws/README.md) แต่ยังไม่ deploy (ไม่มีหลักฐานการ deploy ใน repo: `NEEDS CONFIRMATION`) และ README ระบุว่า API ยังฟังเฉพาะ HTTP `:8080` ต้องเพิ่ม TLS ก่อนเปิด traffic | [`infra/aws/README.md` L73](../../infra/aws/README.md) |
| Local stack (Compose `db` + `api` + `frontend`/Caddy) | IMPLEMENTED | [`docker-compose.yml`](../../docker-compose.yml) |

---

## 1. Architectural Drivers (Functional & Non-Functional)

- **Import → Export (Q1, Q2, Q4)** Preview ลงลายเซ็นผูกกับผู้ใช้ ไฟล์ และชุดรหัสซ้ำ Commit ตรวจการยืนยันกับสิทธิ์แก้เดิมรายแถว คงเจ้าของและเวลารับ เก็บทศนิยมตามค่าที่ไฟล์ส่งมา และส่งออกค่าล่าสุดหรือ `"<LOD"` ตาม flag
- **Permission-Based RBAC (Q3):** MVP 3 Role (`Guest`, `Researcher` = `own_samples`, `Administrator` = `lab_all_samples`) แยกสิทธิ์ดูยอดสรุปออกจากสิทธิ์ส่งออกด้วย Go Policy Map (`Action + DataScope`) และพร้อมย้ายขึ้น DB เมื่อสร้าง Custom Role UI
- **Dashboard & Homepage (Q5, Q6, Q7):** หน้าแรกแบบกระชับ, เปิด Public Dashboard (ปกปิดกลุ่ม `< 5`), นับ `Positive Samples` จาก `> 0` ไม่มีตัวชี้วัดเกณฑ์ EU, และรวมกราฟสภาพอากาศ NASA POWER
- **Availability และ Backup (PLANNED ทั้งหมด: ยังไม่มีโค้ด `snapshot`/`backup` และยังไม่ deploy)** หน้า Guest อ่าน snapshot จาก CloudFront/S3 ได้ระหว่าง EC2 ล่ม พร้อมแสดงอายุข้อมูล EC2 รัน `api` และ `db` ในการออกแบบ MVP หนึ่งฐานข้อมูลแทนหนึ่งแล็บ ใช้ `pg_dump` On-Demand/Daily และ DLM Daily EBS Snapshot จุดกู้คืนขึ้นกับสำเนาที่กู้ได้จริง [แผน Backup](../TechStack/Infrastructure.md#backup-recovery-point)

---

## 2. System & Cloud Architecture

![สถาปัตยกรรมระบบและโครงสร้าง AWS แบบ 2 Containers ของ AgriScan Pro รุ่น Rewrite](./system-architecture.svg)

> **STALE/TARGET:** `system-architecture.svg` และ `AgriScan-System-Architecture.drawio` แสดงสถาปัตยกรรม AWS เป้าหมาย (Snapshot CloudFront/S3, Backup S3, SSM) ซึ่งเป็น PLANNED ทั้งหมด ไม่ได้ regenerate ไฟล์เหล่านี้ ใช้ Mermaid ด้านล่างเป็นภาพของสิ่งที่มีจริง

1. **เส้นทางสาธารณะ (`Guest` — Zero Load บน EC2) PLANNED ฝั่งผู้ผลิต snapshot และ AWS:** หน้าแรกผ่าน **Main CloudFront → Frontend S3 (OAC)** และ Public Dashboard อ่าน `manifest.json` + `versions/<id>.json` (`schema_version: 2`, ตรวจ Zod + SHA-256) จาก **Snapshot CloudFront → Private Snapshot S3 (OAC)** โดยตรง
2. **เส้นทางงานแล็บภายใน (`Researcher` / `Administrator`):** `/api/v1/*` ผ่าน **Main CloudFront (`CachingDisabled` + `X-Origin-Verify`) → Go API (`cmd/agriscan`) → PostgreSQL 16 (9 ตาราง)** โดย Go middleware ตรวจ `X-Origin-Verify`, จำกัดไฟล์อัปโหลด `20 MB` และเผื่อ multipart metadata ที่ชั้น HTTP, บังคับ RBAC (`own`/`lab`), สตรีม Export และยิง NASA POWER พร้อม Stale Cache Fallback
3. **เส้นทาง Backup, Snapshot และ Recovery (PLANNED ทั้งหมด ยังไม่มีโค้ด/ยังไม่ deploy):**
   - **On-Demand Backup (+5m):** หลัง Import สำเร็จ Go ใช้ `time.AfterFunc(5m)` + `sync.Mutex` + `pg_advisory_lock` รัน `pg_dump -Fc` (ตรวจด้วย `pg_restore --list`) อัปโหลดขึ้น Private Backup S3
   - **Scheduled Snapshot & Deploy:** GitHub Actions (OIDC) build/push image ขึ้น ECR/GHCR → SSM deploy (`docker pull` + pre-migration `pg_dump` + `goose up`) และ SSM hourly cron เรียก `agriscan snapshot publish`
   - **Host Resilience:** `restart: unless-stopped`, `mem_limit`, log rotation, `systemd` auto-up, AWS DLM Daily EBS Snapshot และ CloudWatch Auto-Recovery / Auto-Reboot + Budgets Alert

### 2.1 C4 Level 1: System Context (IMPLEMENTED เฉพาะเส้นทางสด; เส้นประ = PLANNED)

```mermaid
flowchart LR
  guest["Guest"]
  researcher["Researcher"]
  admin["Administrator"]
  sys["AgriScan Pro"]
  google["Google OAuth and userinfo"]
  nasa["NASA POWER hourly API"]
  aws["AWS CloudFront and S3"]
  guest --> sys
  researcher --> sys
  admin --> sys
  sys -->|"invite-only sign-in"| google
  sys -->|"weather cache refill"| nasa
  sys -.->|"PLANNED snapshot and backup"| aws
```

- Guest เปิดหน้าแรกและ Public Dashboard ผ่าน [`snapshotApi.ts`](../../frontend/src/features/dashboard/snapshotApi.ts) ซึ่งอ่านจาก `VITE_SNAPSHOT_URL` (ฝั่ง frontend มีแล้ว แต่ **ฝั่งผู้ผลิต snapshot ยังไม่มี**)
- ปลายทาง Google ใช้ `code` → token endpoint → userinfo endpoint (timeout 8s) [`google.go`](../../backend/internal/auth/google.go); NASA POWER timeout 8s จำกัด response 4 MiB [`client.go`](../../backend/internal/weather/client.go)

### 2.2 C4 Level 2: Container (Local Compose = IMPLEMENTED, AWS = PLANNED)

```mermaid
flowchart TB
  browser["Browser SPA React 19"]
  subgraph compose["docker-compose local"]
    caddy["frontend container Caddy 2.10 port 8080"]
    api["api container Go single binary port 8080"]
    db[("db container PostgreSQL 16")]
  end
  browser -->|"static assets and SPA fallback"| caddy
  caddy -->|"reverse_proxy /api/* and /health"| api
  api -->|"pgx pool"| db
  api -->|"HTTPS"| nasa["NASA POWER"]
  api -->|"HTTPS"| google["Google OAuth"]
  subgraph aws["AWS target PLANNED not deployed"]
    cf1["Main CloudFront"]
    s3f["Frontend S3 OAC"]
    cf2["Snapshot CloudFront"]
    s3s["Snapshot S3 OAC"]
    ec2["EC2 api and db"]
  end
  cf1 -.-> s3f
  cf1 -.->|"X-Origin-Verify"| ec2
  cf2 -.-> s3s
```

| Container | ข้อเท็จจริงจากโค้ด/Compose | ที่มา |
|---|---|---|
| `frontend` | Caddy serve `dist` ที่ `:8080`, proxy `/api/*` และ `/health` ไป `api:8080`, ตั้ง CSP/`X-Frame-Options` เฉพาะ static, `read_only`, uid `10001` | [`Caddyfile`](../../frontend/Caddyfile) · [`Dockerfile`](../../frontend/Dockerfile) |
| `api` | binary เดียว `agriscan serve`, uid `10001`, `read_only: true` + tmpfs `/tmp`, `GOMEMLIMIT=400MiB`, `mem_limit: 512m`, healthcheck `agriscan healthcheck` | [`docker-compose.yml`](../../docker-compose.yml) · [`backend/Dockerfile`](../../backend/Dockerfile) |
| `db` | `postgres:16-alpine`, bind `127.0.0.1:${DB_PORT}`, `mem_limit: 512m`; migration รันนอก container ด้วย `goose` CLI (ไม่ใช่ Go dependency) | [`README.md` L54-L58](../../README.md) · [`ci.yml` L44-L46](../../.github/workflows/ci.yml) |
| Host ports | `DB_PORT=5436`, `API_PORT=8082`, `FRONTEND_PORT=5173` (Compose bind `127.0.0.1` ทั้งหมด) | [`.env.example`](../../.env.example) |

> Runtime image ของ `api` ติดตั้ง `postgresql-client-16` ไว้แล้ว (สำหรับ `pg_dump` ที่ยังไม่มีโค้ดเรียก) ดู [`backend/Dockerfile`](../../backend/Dockerfile)

### 2.3 Cross-cutting config (ทั้งหมดอ่านใน `runServe`)

| ตัวแปร | ค่า/กติกา | ที่มา |
|---|---|---|
| `DATABASE_URL` | จำเป็น ไม่มีค่าเริ่มต้น | `main.go` L87-L90 |
| `PORT` | ค่าเริ่มต้น `8080`, ช่วง 1..65535 | `resolvePort` |
| `JWT_SECRET` | ต้อง `>= 32` ตัวอักษรหลัง trim ไม่งั้น start ไม่ขึ้น (`init token signer`) | [`signer.go` L20-L26](../../backend/internal/platform/signer.go) |
| `COOKIE_SECURE` | `true` เท่านั้นจึงตั้ง `Secure` บน cookie | `main.go` L104 |
| `ORIGIN_VERIFY_SECRET` | ว่าง = ปิดตรวจ; มีค่า = ตรวจทุก request และเชื่อ `X-Forwarded-For` 1 hop สำหรับ rate limit | `newHandler` L178-L181 |
| `WEATHER_MAX_WINDOW_DAYS` | ค่าเริ่มต้น 30, ช่วง 1..366, ผิด = start ไม่ขึ้น | `main.go` L95 |
| `SAMPLES_MAX_FILTER_VALUES` | ค่าเริ่มต้น 20, ช่วง 1..1000, ใช้ร่วม samples/export/dashboard/weather | `main.go` L99 |
| `GOOGLE_*`, `NASA_POWER_BASE_URL` | ไม่ตั้ง = Google ตอบ 503 ที่ `/google/start` (NASA ใช้ endpoint เริ่มต้น) | `main.go` L121-L128 |
| HTTP server | `ReadHeaderTimeout 10s`, `ReadTimeout 30s`, `WriteTimeout 60s`, `IdleTimeout 120s`, `MaxHeaderBytes 64 KiB`, graceful shutdown 25s | `main.go` L134-L141, L158-L160 |

---

## 3. Lean Go Modular Monolith (Single Binary)

![โครงสร้างภายในของ Go Single Binary แบบ Stdlib-first](./backend-architecture.svg)

> **STALE:** `backend-architecture.svg` แสดงโมดูล `snapshot`/`backup` และ `aws-sdk-go-v2/s3` ที่ยังไม่มีในโค้ด (ไม่มี dependency นี้ใน [`go.mod`](../../backend/go.mod)) ใช้ Mermaid 3.1 เป็นภาพจริง

### 3.1 Module dependency (จาก `import` จริงในไฟล์ non-test)

```mermaid
flowchart TD
  main["cmd/agriscan main.go"]
  auth["auth"]
  samples["samples"]
  ingestion["ingestion"]
  export["export"]
  dashboard["dashboard"]
  weather["weather"]
  rbac["rbac"]
  platform["platform"]
  snapshot["snapshot PLANNED"]
  backup["backup PLANNED"]
  main --> auth
  main --> samples
  main --> ingestion
  main --> export
  main --> dashboard
  main --> weather
  main --> platform
  auth --> rbac
  auth --> platform
  samples --> rbac
  samples --> platform
  ingestion --> samples
  ingestion --> rbac
  ingestion --> platform
  export --> samples
  export --> rbac
  export --> platform
  dashboard --> samples
  dashboard --> rbac
  dashboard --> platform
  weather --> samples
  weather --> rbac
  weather --> platform
  rbac --> platform
  main -.-> snapshot
  main -.-> backup
```

- ทิศทาง dependency เป็น DAG: `platform` เป็นใบล่างสุด, `rbac` พึ่ง `platform`, `samples` เป็นแกนที่ `ingestion`/`export`/`dashboard`/`weather` ใช้ร่วม (ตัวกรอง `QueryFilter`, toxin catalog `toxins.go`) และ `auth` ไม่พึ่ง `samples` ตรวจด้วย `grep` บรรทัด `agriscan/backend/internal` ในแต่ละโมดูล
- `main.go` เป็นจุดเดียวที่ประกอบ `Store` (`NewPGStore(pool)`) → `Service` → `Handler`; handler ไม่ถือ pool ตามกติกา [`AGENTS.md`](../../AGENTS.md) §1
- `snapshot`/`backup` ไม่มีไฟล์ `.go` จึงไม่มี edge จริง (เส้นประ = แผน)

### 3.2 HTTP edge (ลำดับ middleware จริง)

ห่อจากนอกเข้าใน: `RequestID` → `Logger` (slog JSON) → `SecurityHeaders` (`nosniff`, `DENY`, `no-referrer`) → `Recover` → `OriginVerify` → `auth.Middleware` (แกะ Bearer + ตรวจ session และ `token_version` กับ DB) → `ServeMux` ([`main.go` L190-L195](../../backend/cmd/agriscan/main.go)) ระดับ route: `NoStore` + `IPRateLimiter.Wrap` + `rbac.Require(action)`

| Route group | Rate limit (rps / burst, ต่อ IP) | RBAC Action |
|---|---|---|
| `POST /auth/login` | 1 / 5 | public |
| `POST /auth/refresh`, `/logout`, `/logout-all`, `GET /auth/google/*` | 10 / 20 | public (logout อ่าน Bearer ถ้ามี, logout-all ต้องมี identity) |
| `GET /auth/me` | ไม่มี limiter | ต้องมี identity |
| `/import-templates` (POST), `/imports/preview`, `/imports` (POST) | 2 / 5 + ทีละ 1 upload พร้อมกัน ที่ชั้น service | `sample:import_create` / `sample:import_results` ตามโหมด |
| `GET /samples/export` | 2 / 5 + export พร้อมกันสูงสุด 2 | `sample:export_records` |
| `GET /dashboard`, `/dashboard/weather` | 5 / 10 | `dashboard:view_internal` |
| `GET /samples`, `/samples/{id}`, `/sample-details`, `/sample-filter-options` | **ไม่มี limiter** | `sample:view_list_detail` |
| `GET /health` | ไม่มี | public (`Ping` timeout 2s) |

รวม 18 route (method+path) ที่ลงทะเบียนใน `mux` ได้แก่ auth 6 + samples 4 + ingestion 4 + export 1 + dashboard 1 + weather 1 + health 1 (นับจาก `Register` ทุกโมดูล) ตรงกับรายการใน [APIContract](../APIContract/README.md) (เอกสารเก่าเคยระบุ "15 Operations")

### 3.3 สถานะโมดูลและ Data adapters

- *IMPLEMENTED:* [`platform`](../../backend/internal/platform/README.md), [`rbac`](../../backend/internal/rbac/README.md), [`auth`](../../backend/internal/auth/README.md), [`samples`](../../backend/internal/samples/README.md) (41 toxins ใน `toxins.go`), [`ingestion`](../../backend/internal/ingestion/README.md), [`export`](../../backend/internal/export/README.md) (stream CSV/XLSX `"<LOD"` + `audit_logs`), [`dashboard`](../../backend/internal/dashboard/README.md), [`weather`](../../backend/internal/weather/README.md) (NASA POWER + `external_weather_cache`, fresh/stale/unavailable)
- *PLANNED:* [`snapshot`](../../backend/internal/snapshot/README.md) (suppression `< 5`, S3 publish) และ [`backup`](../../backend/internal/backup/README.md) (debounce `+5m`, `pg_dump`) รวมถึง `aws-sdk-go-v2` (ไม่อยู่ใน `go.mod`)
- *Data:* `pgx/v5` `pgxpool` ต่อ PostgreSQL 16 (9 ตาราง: `users`, `user_auth_providers`, `user_sessions`, `samples`, `mycotoxin_results`, `sample_process_logs`, `external_weather_cache`, `audit_logs`, `import_jobs` ตาม [`00001_initial_schema.sql`](../../backend/db/migrations/00001_initial_schema.sql) [`00003`](../../backend/db/migrations/00003_sample_process_logs.sql) [`00007`](../../backend/db/migrations/00007_import_jobs.sql) และ [`00008`](../../backend/db/migrations/00008_user_sessions.sql)); migration ด้วย `goose` CLI ภายนอก
- *Frontend (`app → features → shared`):* `src/app` (shell, routes) → `src/features/{auth,homepage,dashboard,samples,dev-accounts}` → `src/shared/{api,i18n,ui,assets}` ตาม [`frontend/AGENTS.md`](../../frontend/AGENTS.md) §1; access token อยู่ใน React state ของ `AuthProvider` ส่วน refresh ผ่าน cookie ([`AuthProvider.tsx`](../../frontend/src/features/auth/AuthProvider.tsx), [`client.ts`](../../frontend/src/shared/api/client.ts) `credentials: same-origin`) ไม่เจอการเก็บ token ใน `localStorage` (พบเฉพาะ column preferences ใน `SamplesPage.tsx`)

---

## 4. บันทึกการตัดสินใจสถาปัตยกรรมสำคัญ (ADRs)

ผลตรวจเทียบโค้ด: ADR-001, 003, 005 **ยังเป็นจริง**; ADR-002 และ ADR-004 ยังเป็น **PLANNED** (ไม่มีโค้ด snapshot/backup)

| รหัส | การตัดสินใจ | ผลได้และข้อแลกเปลี่ยน |
|---|---|---|
| **ADR-001** (IMPLEMENTED) | **Go Single Binary (Stdlib-first: `net/http` + `pgx/v5`)** ไม่มี `chi`/`Huma`/`sqlc`/`cmd/worker` แยก | **ได้:** dependency น้อยมาก, compile เร็ว, กิน RAM ~20–50 MB บน single EC2, ไม่มี codegen pipeline ที่ต้องคอยซิงก์ · **แลก:** เขียน DTO/SQL scan มือเล็กน้อย (~18 routes ในโค้ดปัจจุบัน) |
| **ADR-002** (PLANNED) | **Static Public Snapshot v2 (Private S3 + CloudFront OAC)** สำหรับ `Guest` | Guest เปิด snapshot ที่เผยแพร่แล้วระหว่าง EC2 ล่มได้ ข้อมูลสาธารณะอัปเดตรายชั่วโมงและแสดงเวลาของชุดที่เปิด [การสลับ v1/v2](../TechStack/Infrastructure.md#snapshot-cutover) |
| **ADR-003** (IMPLEMENTED, แก้ 25 ธันวาคม 2026) | **Stateless Preview และบันทึกเบื้องหลัง** | Browser ส่งไฟล์เดิมพร้อมการยืนยันชุดรหัสซ้ำ Backend ตรวจ token ก่อนเขียนและใช้ unique constraint จัดการการชนที่เกิดพร้อมกัน แต่ละแถวบันทึก Sample ผลตรวจ และประวัติพร้อมกัน ครั้งละ 50 แถวต่อ transaction · **เหตุที่เปลี่ยนจาก Sync Commit:** ไฟล์ 5,000 แถวใช้ราว 70 วินาที เกิน `WriteTimeout 60s` ข้อมูลถูกบันทึกแต่ผู้ใช้ไม่ได้คำตอบ จึงตอบ `202` แล้วให้ goroutine เดียวใน API ทำต่อจากตาราง `import_jobs` · **แลก:** ทำได้ครั้งละหนึ่งไฟล์ทั้งระบบ และแบ่ง CPU กับ API [สัญญา Import](../APIContract/README.md#import-confirmation) |
| **ADR-004** (PLANNED) | **2 Containers บน EC2 และ timer สำรองใน process** | ตั้งเวลา 5 นาทีหลัง commit ล่าสุด ครบกำหนดภายใน 15 นาทีจาก commit แรกของชุด หาก timer สูญหายหรือ dump ยังส่งไม่สำเร็จให้กู้จากสำเนาที่ใช้ได้ล่าสุด |
| **ADR-005** (IMPLEMENTED) | **9-Table Lean Schema** (`users.role` + Go Policy Map, `user_sessions` + `token_version`, embedded `toxins.go`) | **ได้:** ลดจาก 26 ตารางเดิมเหลือ 9 ตาราง ดูแลง่ายและไม่มี join ซับซ้อน · **แลก:** เมื่อสร้างหน้าจอ Custom Role UI ในอนาคตค่อยย้าย Policy Map ขึ้นตาราง DB |

`lab_all_samples` ใน ADR-005 อ้างอิงแล็บเดียวในฐานนั้น หากหลายแล็บจะใช้ฐานเดียวกันต้องเพิ่มความสัมพันธ์ของบัญชีและ Sample กับแล็บ และกรองแล็บในทุก Action ที่เกี่ยวข้อง การเพิ่ม Role ในแล็บเดิมทำผ่าน Action + DataScope ตาม Permission Matrix
