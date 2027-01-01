# System Architecture ของ AgriScan Pro รุ่น Rewrite (MVP)

เอกสารนี้สรุปสถาปัตยกรรมระบบฉบับกระชับ (**Lean Modular Monolith · 2 Containers บน EC2 · 10 ตาราง PostgreSQL**) สอดคล้องกับมติ Q1–Q7, Permission Matrix และเอกสาร Tech Stack ทั้ง 4 ด้าน เปิดภาพในแต่ละหัวข้อได้ทันที หรือเปิดต้นฉบับสองหน้าใน diagrams.net เพื่อแก้ไข [ต้นฉบับแผนภาพ](./AgriScan-System-Architecture.drawio) · [บันทึกส่งต่อ](../agent.md) · [Tech Stack](../TechStack/Backend.md) · [CLI Entrypoint](../../backend/cmd/agriscan/README.md)


> **สถานะเทียบกับโค้ด (ตรวจเมื่อ 25 ธันวาคม 2026 ส่วนบทบาทผู้ใช้และ Public Snapshot ตรวจเมื่อ 27 ธันวาคม 2026):** เอกสารนี้แยก **โค้ดที่ IMPLEMENTED** ออกจาก **การ deploy บน AWS** ซึ่งใน repo มีเพียงเทมเพลต สคริปต์ และ workflow โดยไม่มีหลักฐานว่าขึ้นระบบแล้ว (`NEEDS CONFIRMATION`) ภาพ SVG/drawio ของสถาปัตยกรรมระบบรวมส่วน AWS เป้าหมายนั้นด้วย จึง **ไม่ยืนยันว่าเป็นระบบที่รันอยู่**

| ส่วนประกอบ | สถานะ | หลักฐาน |
|---|---|---|
| `auth` · `rbac` · `samples` · `ingestion` · `export` · `dashboard` · `weather` · `users` · `audit` · `apidoc` · `platform` · `locations` · `mail` · `legacydata` | IMPLEMENTED | [`main.go` `runServe` และ `newMux`](../../backend/cmd/agriscan/main.go) ต่อ handler และ route (`platform` และ `locations` เป็นแพ็กเกจที่โมดูลอื่นใช้ `main` ส่ง `mail` ให้ `auth` ผ่าน interface `Mailer` ส่วน `legacydata` ใช้โดยคำสั่ง `import-legacy`) |
| `internal/snapshot` (Public Snapshot v2, ยอดสรุปทุกขนาดกลุ่ม ไม่ปกปิดกลุ่มเล็ก) | IMPLEMENTED: คำสั่ง `agriscan snapshot publish (--stdout \| --out-dir DIR)` | [`cmd/agriscan/snapshot.go`](../../backend/cmd/agriscan/snapshot.go) `runSnapshot` · [`internal/snapshot`](../../backend/internal/snapshot/README.md) |
| `internal/backup` (debounce 5 นาที สูงสุด 15 นาที แล้วเขียน marker) | IMPLEMENTED: เปิดเมื่อตั้ง `BACKUP_REQUEST_FILE` ส่วน `pg_dump` → S3 เป็นสคริปต์บน host | [`cmd/agriscan/backup.go`](../../backend/cmd/agriscan/backup.go) `backupFromEnv` · [`backup-db`](../../infra/aws/backup-db) · [`backup-lib.sh`](../../infra/aws/backup-lib.sh) · [`systemd`](../../infra/aws/systemd) |
| CLI | `serve` · `healthcheck` · `snapshot publish` · `create-admin` · `import-legacy` (ไม่มีคำสั่ง `backup`) | [`main.go` `run`](../../backend/cmd/agriscan/main.go) |
| AWS (CloudFront ×2, S3 ×3, EC2, ECR, SSM, DLM) | ยังไม่มีหลักฐานการ deploy ใน repo (`NEEDS CONFIRMATION`): มีเทมเพลต สคริปต์ release และ workflow; README ของ infra ระบุว่าต้องเพิ่ม TLS ที่ API origin ก่อนเปิด traffic | [`infra/aws/README.md`](../../infra/aws/README.md) · [`production.yml`](../../infra/aws/production.yml) · [`dashboard-snapshot.yml`](../../.github/workflows/dashboard-snapshot.yml) |
| Local stack (Compose `db` + `api` + `frontend`/Caddy) | IMPLEMENTED | [`docker-compose.yml`](../../docker-compose.yml) |

---

## 1. Architectural Drivers (Functional & Non-Functional)

- **Import → Export (Q1, Q2, Q4)** Preview ลงลายเซ็นผูกกับผู้ใช้ ไฟล์ และชุดรหัสซ้ำ Commit ตรวจการยืนยันกับสิทธิ์แก้เดิมรายแถว คงเจ้าของและเวลารับ เก็บทศนิยมตามค่าที่ไฟล์ส่งมา และส่งออกค่าล่าสุดหรือ `"<LOD"` ตาม flag
- **Permission-Based RBAC (Q3 ปรับตามมติเจ้าของ 26–27 ธันวาคม 2026):** Q3 เดิม 22 พ.ย. 2026 ใช้ 3 Role (`Guest`, `Researcher` = `own_samples`, `Administrator` = `lab_all_samples`); ปัจจุบันใช้ 5 บทบาทบัญชี (`administrator`, `head_researcher`, `researcher`, `research_assistant`, `user`) บวก `guest` ผู้ที่ไม่ได้เข้าสู่ระบบ 14 Actions โดย 4 บทบาทแล็บอ่าน/ส่งออก/ดู Dashboard เป็น `lab_all_samples`, `research_assistant` แก้ไข/นำเข้าผลเป็น `own_samples` และ `user` ได้เฉพาะ `public`/`public_aggregate` แยกสิทธิ์ดูยอดสรุปออกจากสิทธิ์ส่งออกด้วย Go Policy Map (`Action + DataScope`) [Permission Matrix](../PermissionMatrix/README.md#matrix)
- **Dashboard & Homepage (Q5, Q6, Q7 ส่วนเปิด Public Dashboard):** หน้าแรกแบบกระชับ, เปิด Public Dashboard โดยไฟล์ Snapshot v2 เผยแพร่ยอดสรุปทุกขนาดกลุ่มไม่ปกปิดกลุ่มเล็ก (`suppressed_count` = 0 ตามมติเจ้าของ 27 ธันวาคม 2026 ที่แทนส่วนปกปิด `< 5` ของ Q7 เดิม), นับ `Positive Samples` จาก `> 0` ไม่มีตัวชี้วัดเกณฑ์ EU, และรวมกราฟสภาพอากาศ NASA POWER
- **Availability และ Backup (โค้ดมีแล้ว ยังไม่มีหลักฐานการ deploy)** หน้า Guest อ่าน snapshot จาก CloudFront/S3 ได้ระหว่าง EC2 ล่ม พร้อมแสดงอายุข้อมูล EC2 รัน `api` และ `db` ในการออกแบบ MVP หนึ่งฐานข้อมูลแทนหนึ่งแล็บ ใช้ `pg_dump` On-Demand/Daily/Weekly และ DLM Daily EBS Snapshot จุดกู้คืนขึ้นกับสำเนาที่กู้ได้จริง [แผน Backup](../TechStack/Infrastructure.md#backup-recovery-point)

---

## 2. System & Cloud Architecture

![สถาปัตยกรรมระบบและโครงสร้าง AWS แบบ 2 Containers ของ AgriScan Pro รุ่น Rewrite](./system-architecture.svg)

> **TARGET:** `system-architecture.svg` และ `AgriScan-System-Architecture.drawio` แสดงสถาปัตยกรรม AWS ตามเทมเพลตใน [`infra/aws`](../../infra/aws/README.md) ซึ่งยังไม่มีหลักฐานการ deploy (`NEEDS CONFIRMATION`) ลูกศร `S3 Put` จากกล่อง Go API คือไฟล์ที่ `agriscan snapshot publish` สร้าง ผู้อัปโหลดคือสคริปต์บน host

1. **เส้นทางสาธารณะ (`Guest` — Zero Load บน EC2):** หน้าแรกผ่าน **Main CloudFront → Frontend S3 (OAC)** และ Public Dashboard (ใช้ได้ทั้ง `Guest` และบัญชี `user` ที่ไม่มี `dashboard:view_internal`) อ่าน `manifest.json` + `versions/<id>.json` (`schema_version: 2`, ตรวจ SHA-256 และ Zod ฝั่งอ่าน) จาก **Snapshot CloudFront → Private Snapshot S3 (OAC)** โดยตรง
2. **เส้นทางงานแล็บภายใน (4 บทบาทแล็บ: `administrator`, `head_researcher`, `researcher`, `research_assistant`):** `/api/v1/*` ผ่าน **Main CloudFront (`CachingDisabled` + `X-Origin-Verify`) → Go API (`cmd/agriscan`) → PostgreSQL 16 (10 ตาราง)** โดย Go middleware ตรวจ `X-Origin-Verify`, จำกัดไฟล์อัปโหลด `20 MiB` และเผื่อ multipart metadata ที่ชั้น HTTP, บังคับ RBAC (`lab_all_samples` ในงานอ่าน/ส่งออก/Dashboard ของทั้ง 4 บทบาทแล็บ และ `own_samples` ตาม policy ของ Action เช่นการแก้ไขของ `research_assistant`; บัญชี `user` ไม่มีสิทธิ์งานแล็บจึงได้ `403 INSUFFICIENT_PERMISSION`), สตรีม Export และยิง NASA POWER พร้อม Stale Cache Fallback
3. **เส้นทาง Backup, Snapshot และ Recovery (ยังไม่มีหลักฐานการ deploy):**
   - **On-Demand Backup (+5m):** หลัง Import ที่เขียนแถวสำเร็จ Go debounce ด้วย `time.AfterFunc` + `sync.Mutex` แล้วเขียน marker; systemd path unit บน host เรียก [`backup-db`](../../infra/aws/backup-db) ซึ่งถือ `pg_advisory_lock` รัน `pg_dump -Fc` ตรวจด้วย `pg_restore --list` และอัปโหลดขึ้น Private Backup S3 (timer รายวันและรายสัปดาห์ใช้สคริปต์เดียวกัน)
   - **Scheduled Snapshot & Deploy:** GitHub Actions (OIDC) push image ขึ้น ECR → SSM deploy (`docker pull` + pre-migration `pg_dump` + `goose up`) และ schedule รายชั่วโมง (เมื่อ `SNAPSHOT_ENABLED == true`) สั่ง SSM ให้ [`publish-snapshot`](../../infra/aws/publish-snapshot) รัน `agriscan snapshot publish --stdout` แล้วอัปโหลดขึ้น S3
   - **Host Resilience:** `restart: unless-stopped`, `mem_limit`, log rotation, Docker ที่เทมเพลตเปิดตอนบูต, AWS DLM Daily EBS Snapshot และ CloudWatch Auto-Recovery / Auto-Reboot + Budgets Alert

### 2.1 C4 Level 1: System Context (เส้นประ = ยังไม่มีหลักฐานการ deploy)

```mermaid
flowchart LR
  guest["Guest (visitor, not signed in)"]
  labuser["4 lab account roles (Administrator, Head researcher, Researcher, Research assistant)"]
  user["General user (user)"]
  sys["AgriScan Pro"]
  google["Google OAuth and userinfo"]
  nasa["NASA POWER hourly API"]
  aws["AWS CloudFront and S3"]
  guest -->|"home, guide, public dashboard"| sys
  labuser --> sys
  user -->|"home, guide, public dashboard, own account"| sys
  sys -->|"invite-only sign-in"| google
  sys -->|"weather cache refill"| nasa
  sys -.->|"snapshot and backup, deployment not confirmed"| aws
```

- Guest และบัญชี `user` (บัญชีที่ไม่มี `dashboard:view_internal`) เปิด Public Dashboard ที่หน้าเดียวกัน ซึ่งอ่านข้อมูลผ่าน [`snapshotApi.ts`](../../frontend/src/features/dashboard/snapshotApi.ts) จาก `VITE_SNAPSHOT_URL` (ผู้ผลิตคือ [`internal/snapshot`](../../backend/internal/snapshot/README.md) ส่วนการเผยแพร่จริงขึ้น S3 ยังไม่มีหลักฐาน ดู [API Contract](../APIContract/README.md#public-privacy))
- ปลายทาง Google ใช้ `code` → token endpoint → userinfo endpoint (timeout 8s) [`google.go`](../../backend/internal/auth/google.go); NASA POWER timeout 8s จำกัด response 4 MiB [`client.go`](../../backend/internal/weather/client.go)

### 2.2 C4 Level 2: Container (Local Compose = IMPLEMENTED, AWS = ยังไม่ยืนยันการ deploy)

```mermaid
flowchart TB
  browser["Browser SPA React 19"]
  subgraph compose["docker-compose local"]
    caddy["frontend container Caddy port 8080"]
    api["api container Go single binary port 8080"]
    db[("db container PostgreSQL 16")]
  end
  browser -->|"static assets and SPA fallback"| caddy
  caddy -->|"reverse_proxy /api/* and /health"| api
  api -->|"pgx pool"| db
  api -->|"HTTPS"| nasa["NASA POWER"]
  api -->|"HTTPS"| google["Google OAuth"]
  subgraph aws["AWS target, deployment not confirmed"]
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
| `db` | `postgres:16-alpine`, bind `127.0.0.1:${DB_PORT}`, `mem_limit: 512m`; `db` ไม่รัน migration (`00001`–`00010`) เอง: ในเครื่องรัน `goose` CLI จาก host ส่วน production และ CI รัน `goose` ที่อยู่ใน image ของ `api` (ไม่ใช่ Go dependency) | [`README.md`](../../README.md#สำหรับนักพัฒนา-golden-path-quick-start) · [`deploy`](../../infra/aws/deploy) · [`ci.yml`](../../.github/workflows/ci.yml) ขั้น `Build and migrate with the runtime image` |
| Host ports | `DB_PORT=5436`, `API_PORT=8082`, `FRONTEND_PORT=5173` (Compose bind `127.0.0.1` ทั้งหมด) | [`.env.example`](../../.env.example) |

> Runtime image ของ `api` ติดตั้ง `postgresql-client-16` ให้ `deploy` และ `backup-db` ใช้รัน `pg_dump`/`pg_restore` ใน container ชั่วคราว ดู [`backend/Dockerfile`](../../backend/Dockerfile) · [`backup-lib.sh`](../../infra/aws/backup-lib.sh)

### 2.3 Cross-cutting config (ทั้งหมดอ่านใน `runServe`)

| ตัวแปร | ค่า/กติกา | ที่มา |
|---|---|---|
| `DATABASE_URL` | จำเป็น ไม่มีค่าเริ่มต้น | `main.go` `runServe` |
| `PORT` | ค่าเริ่มต้น `8080`, ช่วง 1..65535 | `resolvePort` |
| `JWT_SECRET` | ต้อง `>= 32` ตัวอักษรหลัง trim ไม่งั้น start ไม่ขึ้น (`init token signer`) | [`signer.go` `NewHMACSigner`](../../backend/internal/platform/signer.go) |
| `COOKIE_SECURE` | `true` เท่านั้นจึงตั้ง `Secure` บน cookie | `main.go` `runServe` |
| `ORIGIN_VERIFY_SECRET` | ว่าง = ปิดตรวจ; มีค่า = ตรวจทุก request และเชื่อ `X-Forwarded-For` 1 hop สำหรับ rate limit | `newMux`, `newHandler` |
| `WEATHER_MAX_WINDOW_DAYS` | ค่าเริ่มต้น 30, ช่วง 1..366, ค่าผิดทำให้คำสั่งหยุดก่อนเชื่อมต่อฐานข้อมูล | `serve` และ `snapshot publish` ใช้ `resolveWeatherWindow` ใน `main.go` |
| `SAMPLES_MAX_FILTER_VALUES` | ค่าเริ่มต้น 20, ช่วง 1..1000, ใช้ร่วม samples/export/dashboard/weather | `main.go` `runServe` |
| `SAMPLES_MAX_DELETE` | ค่าเริ่มต้น 100, ช่วง 1..250, จำนวน Sample สูงสุดต่อคำขอลบหนึ่งครั้ง | `main.go` `runServe` |
| `GOOGLE_*`, `NASA_POWER_BASE_URL` | ไม่ตั้ง = `/google/start` ตอบ `302 /?signin_error=SERVICE_UNAVAILABLE` (NASA ใช้ endpoint เริ่มต้น) | `main.go` `runServe` |
| `SMTP_*`, `MAIL_FROM`, `SITE_URL` | `SMTP_HOST` ว่าง = ปิดการตั้งรหัสผ่านใหม่ทางอีเมล; ตั้งแล้วค่าอื่นไม่ครบ = start ไม่ขึ้น | [`mail.go`](../../backend/cmd/agriscan/mail.go) |
| `BACKUP_REQUEST_FILE`, `BACKUP_DEBOUNCE`, `BACKUP_MAX_WAIT` | ไฟล์ marker ว่าง = ปิด backup request; ระยะเวลาว่าง = 5 และ 15 นาที | [`backup.go`](../../backend/cmd/agriscan/backup.go) |
| HTTP server | `ReadHeaderTimeout 10s`, `ReadTimeout 30s`, `WriteTimeout 60s`, `IdleTimeout 120s`, `MaxHeaderBytes 64 KiB`, graceful shutdown 25s · รับไฟล์นำเข้าหลังมีบัญชีและได้ที่อัปโหลด: body 75s, คำตอบ 90s นับจากเริ่มอัปโหลด | `main.go` `runServe` · `ingestion.Config` |

---

## 3. Lean Go Modular Monolith (Single Binary)

![โครงสร้างภายในของ Go Single Binary แบบ Stdlib-first](./backend-architecture.svg)

> `backend-architecture.svg` จัดกลุ่มแพ็กเกจเพื่อให้อ่านง่าย (ไม่แสดง `platform`, `mail`, `legacydata` และ `testdb`) การอัปโหลดขึ้น S3 ทำโดยสคริปต์บน host ไม่ใช่ Go (ไม่มี AWS SDK ใน [`go.mod`](../../backend/go.mod)) เส้นพึ่งพาจริงอยู่ใน Mermaid 3.1

### 3.1 Module dependency (จาก `import` จริงในไฟล์ non-test)

```mermaid
flowchart TD
  main["cmd/agriscan"]
  apidoc["apidoc"]
  audit["audit"]
  auth["auth"]
  backup["backup"]
  dashboard["dashboard"]
  export["export"]
  ingestion["ingestion"]
  legacydata["legacydata"]
  locations["locations"]
  mail["mail"]
  platform["platform"]
  rbac["rbac"]
  samples["samples"]
  snapshot["snapshot"]
  users["users"]
  weather["weather"]
  main --> apidoc
  main --> audit
  main --> auth
  main --> backup
  main --> dashboard
  main --> export
  main --> ingestion
  main --> legacydata
  main --> mail
  main --> platform
  main --> rbac
  main --> samples
  main --> snapshot
  main --> users
  main --> weather
  apidoc --> platform
  apidoc --> rbac
  audit --> platform
  audit --> rbac
  auth --> audit
  auth --> platform
  auth --> rbac
  dashboard --> platform
  dashboard --> rbac
  dashboard --> samples
  export --> audit
  export --> platform
  export --> rbac
  export --> samples
  ingestion --> audit
  ingestion --> locations
  ingestion --> platform
  ingestion --> rbac
  ingestion --> samples
  legacydata --> locations
  legacydata --> samples
  rbac --> platform
  samples --> audit
  samples --> locations
  samples --> platform
  samples --> rbac
  snapshot --> dashboard
  snapshot --> platform
  snapshot --> rbac
  snapshot --> samples
  users --> audit
  users --> auth
  users --> platform
  users --> rbac
  weather --> locations
  weather --> platform
  weather --> rbac
  weather --> samples
```

- ทิศทาง dependency เป็น DAG: `platform`, `locations` และ `mail` เป็นใบล่างสุด, `rbac` พึ่ง `platform`, `audit` เป็นจุดเดียวที่เขียน `audit_logs`, `samples` เป็นแกนของ `ingestion`/`export`/`dashboard`/`weather`/`snapshot`/`legacydata` และ `backup` ไม่พึ่งแพ็กเกจภายใน (`ingestion` เรียกผ่าน interface `BackupRequester`)
- `cmd/agriscan` เป็นจุดเดียวที่ประกอบ `Store` (`NewPGStore(pool)`) → `Service` → `Handler`; handler ไม่ถือ pool ตามกติกา [`AGENTS.md`](../../AGENTS.md) §1

### 3.2 HTTP edge (ลำดับ middleware จริง)

ลำดับจากนอกเข้าในคือ `RequestID` → `Logger` (slog JSON) → `SecurityHeaders` (`nosniff`, `DENY`, `no-referrer`) → `Recover` → `OriginVerify` → `StrictURL` (query ผิดรูปแบบ หรือข้อความใน URL ที่ไม่ใช่ UTF-8 หรือมี NUL ได้ `400 VALIDATION_ERROR`) → `auth.Middleware` (แกะ Bearer + ตรวจ session และ `token_version` กับ DB และปฏิเสธ session รหัสชั่วคราวนอก `/api/v1/auth/`) → `ServeMux` ([`main.go` `newHandler`](../../backend/cmd/agriscan/main.go)) ระดับ route ใช้ `NoStore` + `IPRateLimiter.Wrap` + `rbac.Require(action)`

| Route group | Rate limit (rps / burst, ต่อ IP) | RBAC Action |
|---|---|---|
| `POST /auth/login` | 1 / 5 | public |
| `POST /auth/refresh`, `/logout`, `/logout-all`, `GET /auth/google/*` | 10 / 20 | public (logout อ่าน Bearer ถ้ามี, logout-all ต้องมี identity) |
| `GET /auth/me`, `GET`/`PATCH /auth/account` | ไม่มี limiter | ต้องมี identity |
| `POST /auth/password` | 1 / 5 (โควตาเดียวกับ login) | ต้องมี identity |
| `POST /auth/password-reset`, `/auth/password-reset/confirm` (`GET` ไม่มี limiter) | 1 / 5 (โควตาเดียวกับ login) | public |
| `/imports/preview`, `/imports` (POST) | 2 / 5 (limiter ทำงานก่อน guard) + รับไฟล์พร้อมกันได้ 2 ไฟล์ บัญชีละ 1 (`tryStartUpload`) แล้วอ่านทีละไฟล์ (`waitToRead` รอได้ 10 วินาที) ใน `parseMultipartUpload` | guard `rbac.Require(sample:import_create หรือ sample:import_results)` ก่อนอ่าน upload (`user` `403`, Guest `401`) แล้ว service `requireModeScope` ตามโหมดและตรวจ `sample:import_results` รายแถวตอนแก้ผล/เขียนทับ |
| `/import-templates` (POST) | 2 / 5 (limiter ก่อน guard) | guard `rbac.Require(sample:import_results)` ก่อนอ่าน body แล้ว `BuildPrefilledTemplate` ตรวจ view + update scope ต่อรหัส (`research_assistant` ได้เฉพาะรหัสที่ตนบันทึก) |
| `GET /import-templates`, `GET /imports`, `GET /imports/{id}` | ไม่มี limiter | `GET /import-templates`: guard (`import_create` หรือ `import_results`) + service ตาม `mode`; `GET /imports` และ `/imports/{id}`: guard `rbac.Require(sample:import_results)` (`research_assistant` ขอบเขต `own_samples` เห็นเฉพาะงานตน, อีก 3 บทบาทแล็บเห็นทุกงาน งานนอกขอบเขต `404`) |
| `GET /samples/export` | 2 / 5 + export พร้อมกันสูงสุด 2 | `sample:export_records` |
| `GET /dashboard`, `/dashboard/weather` | 5 / 10 | `dashboard:view_internal` |
| `GET /samples`, `/samples/{id}`, `/sample-details`, `/sample-filter-options` | **ไม่มี limiter** | `sample:view_list_detail` |
| `POST /samples` · `PATCH`/`DELETE /samples/{id}` · `POST /samples/{id}/process-steps` · `POST /samples/{id}/process-step-reversals` | ไม่มี limiter | `sample:create` · `sample:edit` · `sample:delete` · `sample:advance_process` · `sample:reverse_process` |
| `POST /sample-deletions` | ไม่มี limiter | `sample:delete` |
| `/users` (6 routes) | ไม่มี limiter | `user:manage` |
| `GET /audit-logs` | ไม่มี limiter | `audit:view` |
| `GET /openapi.json` | ไม่มี limiter | ต้องมี identity |
| `GET /health` | ไม่มี | public (`Ping` timeout 2s) |

จำนวนและรายการ route (method+path) ที่ลงทะเบียนใน `mux` อยู่ใน [APIContract](../APIContract/README.md)

### 3.3 สถานะโมดูลและ Data adapters

- *IMPLEMENTED:* [`platform`](../../backend/internal/platform/README.md), [`rbac`](../../backend/internal/rbac/README.md), [`auth`](../../backend/internal/auth/README.md), [`users`](../../backend/internal/users/README.md), [`audit`](../../backend/internal/audit/README.md), [`apidoc`](../../backend/internal/apidoc/README.md), [`locations`](../../backend/internal/locations/README.md), [`samples`](../../backend/internal/samples/README.md) (41 toxins ใน `toxins.go`), [`ingestion`](../../backend/internal/ingestion/README.md), [`export`](../../backend/internal/export/README.md) (stream CSV/XLSX `"<LOD"` + `audit_logs`), [`dashboard`](../../backend/internal/dashboard/README.md), [`weather`](../../backend/internal/weather/README.md) (NASA POWER + `external_weather_cache`, fresh/stale/unavailable), [`snapshot`](../../backend/internal/snapshot/README.md) (ยอดสรุปทุกขนาดกลุ่ม ไม่ปกปิดกลุ่มเล็ก), [`backup`](../../backend/internal/backup/README.md) (debounce + marker), [`mail`](../../backend/internal/mail/README.md) (SMTP), [`legacydata`](../../backend/internal/legacydata/) (`import-legacy`)
- *Data:* `pgx/v5` `pgxpool` ต่อ PostgreSQL 16 (10 ตาราง: `users`, `user_auth_providers`, `user_sessions`, `password_resets`, `samples`, `mycotoxin_results`, `sample_process_logs`, `external_weather_cache`, `audit_logs`, `import_jobs` สร้างจาก [`00001_initial_schema.sql`](../../backend/db/migrations/00001_initial_schema.sql) [`00003`](../../backend/db/migrations/00003_sample_process_logs.sql) [`00007`](../../backend/db/migrations/00007_import_jobs.sql) [`00008`](../../backend/db/migrations/00008_user_sessions.sql) และ [`00010`](../../backend/db/migrations/00010_password_resets.sql) พร้อม migration รวม `00001`–`00010` โดย [`00009_legacy_roles.sql`](../../backend/db/migrations/00009_legacy_roles.sql) ขยาย `users.role` CHECK); migration ด้วย `goose` CLI ภายนอก
- *Frontend (`app → features → shared`):* `src/app` (shell, routes) → `src/features/{auth,account,users,audit,guide,homepage,dashboard,samples,dev-accounts}` → `src/shared/{api,i18n,ui,assets}` ตาม [`frontend/AGENTS.md`](../../frontend/AGENTS.md) §1; access token อยู่ใน React state ของ `AuthProvider` ส่วน refresh ผ่าน cookie ([`AuthProvider.tsx`](../../frontend/src/features/auth/AuthProvider.tsx), [`client.ts`](../../frontend/src/shared/api/client.ts) `credentials: same-origin`) ไม่เจอการเก็บ token ใน `localStorage` (พบเฉพาะ column preferences ใน `SamplesPage.tsx`)

---

## 4. บันทึกการตัดสินใจสถาปัตยกรรมสำคัญ (ADRs)

ผลตรวจเทียบโค้ด: ADR-001 ถึง ADR-005 ตรงกับโค้ด ยกเว้นส่วน AWS ของ ADR-002 และ ADR-004 ที่ยังไม่มีหลักฐานการ deploy

| รหัส | การตัดสินใจ | ผลได้และข้อแลกเปลี่ยน |
|---|---|---|
| **ADR-001** (IMPLEMENTED) | **Go Single Binary (Stdlib-first: `net/http` + `pgx/v5`)** ไม่มี `chi`/`Huma`/`sqlc`/`cmd/worker` แยก | **ได้:** dependency น้อยมาก, compile เร็ว, กิน RAM ~20–50 MB บน single EC2, ไม่มี codegen pipeline ที่ต้องคอยซิงก์ · **แลก:** เขียน DTO/SQL scan มือเล็กน้อย ([รายการ route](../APIContract/README.md)) |
| **ADR-002** (โค้ด IMPLEMENTED) | **Static Public Snapshot v2 (Private S3 + CloudFront OAC)** สำหรับ `Guest` | Guest เปิด snapshot ที่เผยแพร่แล้วระหว่าง EC2 ล่มได้ ข้อมูลสาธารณะอัปเดตรายชั่วโมงและแสดงเวลาของชุดที่เปิด [การเผยแพร่ครั้งแรก](../TechStack/Infrastructure.md#snapshot-cutover) |
| **ADR-003** (IMPLEMENTED, แก้ 25 ธันวาคม 2026) | **Stateless Preview และบันทึกเบื้องหลัง** | Browser ส่งไฟล์เดิมพร้อมการยืนยันชุดรหัสซ้ำ Backend ตรวจ token ก่อนเขียนและใช้ unique constraint จัดการการชนที่เกิดพร้อมกัน แต่ละแถวบันทึก Sample ผลตรวจ และประวัติพร้อมกัน ครั้งละ 50 แถวต่อ transaction · **เหตุที่เปลี่ยนจาก Sync Commit:** ไฟล์ 5,000 แถวใช้ราว 70 วินาที เกิน `WriteTimeout 60s` ข้อมูลถูกบันทึกแต่ผู้ใช้ไม่ได้คำตอบ จึงตอบ `202` แล้วให้ goroutine เดียวใน API ทำต่อจากตาราง `import_jobs` · **แลก:** ทำได้ครั้งละหนึ่งไฟล์ทั้งระบบ และแบ่ง CPU กับ API [สัญญา Import](../APIContract/README.md#import-confirmation) |
| **ADR-004** (โค้ด IMPLEMENTED) | **2 Containers บน EC2 และ timer สำรองใน process** | ตั้งเวลา 5 นาทีหลัง commit ล่าสุด ครบกำหนดภายใน 15 นาทีจาก commit แรกของชุด แล้วเขียน marker ให้ host รัน `pg_dump` หาก timer สูญหายหรือ dump ยังส่งไม่สำเร็จให้กู้จากสำเนาที่ใช้ได้ล่าสุด |
| **ADR-005** (IMPLEMENTED) | **10-Table Lean Schema** (`users.role` + Go Policy Map, `user_sessions` + `token_version`, embedded `toxins.go`) | **ได้:** ลดจาก 26 ตารางเดิมเหลือ 10 ตาราง ดูแลง่ายและไม่มี join ซับซ้อน · **แลก:** เมื่อสร้างหน้าจอ Custom Role UI ในอนาคตค่อยย้าย Policy Map ขึ้นตาราง DB |

`lab_all_samples` ใน ADR-005 อ้างอิงแล็บเดียวในฐานนั้น หากหลายแล็บจะใช้ฐานเดียวกันต้องเพิ่มความสัมพันธ์ของบัญชีและ Sample กับแล็บ และกรองแล็บในทุก Action ที่เกี่ยวข้อง การเพิ่ม Role ในแล็บเดิมทำผ่าน Action + DataScope ตาม Permission Matrix
