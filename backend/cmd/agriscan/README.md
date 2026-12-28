# `cmd/agriscan` — Single-Binary API Entrypoint & Container Runtime

แพ็กเกจ `main` ของ **AgriScan Pro Backend** รวม Auth, Users, Samples, Import, Export, Dashboard และ Weather เป็นไบนารี `agriscan` สำหรับให้บริการ HTTP API และตรวจสอบการเชื่อมต่อ PostgreSQL

[API Contract](../../../doc/APIContract/README.md) · [Architecture](../../../doc/ArchitectureDiagram/README.md) · [Infrastructure](../../../doc/TechStack/Infrastructure.md)

---

## 1. โครงสร้างไฟล์ (1:1 Test Pairing)

| ไฟล์ | ไฟล์เทสคู่กัน | หน้าที่หลัก |
|---|---|---|
| [`main.go`](./main.go) | [`main_test.go`](./main_test.go) | CLI dispatch (`serve` / `healthcheck` / `snapshot` / `create-admin` / `import-legacy`), env validation, wiring HTTP handlers/limiters, `http.Server` limits และ graceful shutdown |
| [`snapshot.go`](./snapshot.go) | [`snapshot_test.go`](./snapshot_test.go) | `agriscan snapshot publish` (flags/env, wiring `dashboard.PGStore` + weather + `snapshot.Publisher`) |
| [`createadmin.go`](./createadmin.go) | [`createadmin_test.go`](./createadmin_test.go) | `agriscan create-admin` สร้าง (หรือแทนที่บัญชีที่ยังไม่มีใครรับไป) Administrator คนแรกผ่าน `users.Service` |
| [`importlegacy.go`](./importlegacy.go) | [`importlegacy_test.go`](./importlegacy_test.go) | `agriscan import-legacy` ย้ายตัวอย่าง ผลตรวจ และขั้นตอนจากสำเนาฐานเดิม |
| [`mail.go`](./mail.go) | [`mail_test.go`](./mail_test.go) | อ่านและตรวจค่า `SMTP_*`, `MAIL_FROM`, `SITE_URL` สำหรับลิงก์ตั้งรหัสผ่านใหม่ |

---

## 2. Subcommands & Configuration

| คำสั่ง | หน้าที่ | พฤติกรรมสำคัญ |
|---|---|---|
| `agriscan serve` | เปิด HTTP API Server และเชื่อมต่อ `pgxpool` | รอรับ `SIGINT` / `SIGTERM` เพื่อทำ graceful shutdown ภายใน `25s` หยุดตัวทำงานนำเข้า แล้วปิด pool อัตโนมัติ |
| `agriscan snapshot publish --stdout \| --out-dir DIR` | สร้าง Public Snapshot v2 จาก PostgreSQL | `--stdout` พิมพ์เฉพาะ payload (ใช้โดย `infra/aws/publish-snapshot`) `--out-dir` เขียน `versions/<id>.json` แล้ว `manifest.json` สำหรับ dry-run ดู [snapshot](../../internal/snapshot/README.md) |
| `agriscan healthcheck` | เรียก `GET http://127.0.0.1:<PORT>/health` | ใช้ timeout `3s` และแนบ `X-Origin-Verify` เมื่อกำหนด `ORIGIN_VERIFY_SECRET` ใช้เป็น Docker `HEALTHCHECK` |
| `agriscan create-admin -email EMAIL -name NAME` | สร้าง Administrator คนแรกของระบบ | ต้องมี `DATABASE_URL` · ปฏิเสธเมื่อมี Administrator ที่เข้าใช้งานจริงแล้ว (รันพร้อมกันเหลือบัญชีที่ใช้งานได้คนเดียว) · พิมพ์รหัสผ่านชั่วคราว (72 ชั่วโมง) ออก stdout ครั้งเดียว ข้อความอธิบายออก stderr |
| `agriscan import-legacy [-write]` | ย้ายข้อมูลจากสำเนาฐานเดิมครั้งเดียว | ต้องมี `DATABASE_URL` และ `LEGACY_DATABASE_URL` · ค่าเริ่มต้นเป็นโหมดลองที่ไม่เขียน · `-write` เขียนใน transaction เดียวและไม่ทับรหัสที่มีอยู่ · สำรองฐานปลายทางก่อน `-write` · ไม่พิมพ์ DSN ทั้งสองค่า |

### Environment Variables

| ตัวแปร | บังคับ | ค่าเริ่มต้น | รายละเอียด |
|---|---|---|---|
| `DATABASE_URL` | ใช่ (`serve`, `snapshot`, `create-admin`, `import-legacy`) | — | PostgreSQL 16 DSN สำหรับ `pgxpool`; พูลตั้ง `jit=off` เว้นแต่ DSN ระบุ `jit` เอง เพราะการคอมไพล์แผนใหญ่ใช้เวลานานกว่าคิวรี |
| `LEGACY_DATABASE_URL` | ใช่ (`import-legacy`) | — | DSN ของสำเนาฐานเดิม ใช้แบบอ่านอย่างเดียว คำสั่งไม่พิมพ์ค่านี้ |
| `JWT_SECRET` | ใช่ (`serve`) | — | secret อย่างน้อย `32` ไบต์หลังตัดช่องว่างรอบค่า ใช้ลงลายเซ็น HMAC ให้ token ของ [`auth`](../../internal/auth/README.md) และ Import Preview อายุ `15m` |
| `PORT` | ไม่ | `8080` | พอร์ต TCP (`1..65535`) สำหรับทั้ง `serve` และ `healthcheck` |
| `COOKIE_SECURE` | ไม่ | `false` | เมื่อเป็น `"true"` จะตั้ง flag `Secure` บน cookies (`ag_refresh`, `ag_oauth_state`) |
| `ORIGIN_VERIFY_SECRET` | ไม่ | ว่าง | ตัดช่องว่างรอบค่าก่อนใช้ หากมีแต่ช่องว่างจะไม่เริ่มทำงาน หากไม่ว่างจะบังคับ `X-Origin-Verify` และตั้ง `trustedHops = 1` ใน `IPRateLimiter` |
| `GOOGLE_CLIENT_ID` | เฉพาะ OIDC | ว่าง | Google OAuth Client ID |
| `GOOGLE_CLIENT_SECRET` | เฉพาะ OIDC | ว่าง | Google OAuth Client Secret |
| `GOOGLE_REDIRECT_URI` | เฉพาะ OIDC | ว่าง | Google OAuth Redirect URI |
| `SMTP_HOST` | ไม่ | ว่าง | เซิร์ฟเวอร์ส่งอีเมล ว่าง = ปิดการตั้งรหัสผ่านใหม่ทางอีเมล ถ้าตั้งแล้วค่าที่เหลือไม่ครบหรือผิด ระบบจะไม่เริ่มทำงาน |
| `SMTP_PORT` | ไม่ | `587` | `465` ใช้ TLS ตั้งแต่เริ่ม พอร์ตอื่นใช้ STARTTLS ([`internal/mail`](../../internal/mail/README.md)) |
| `SMTP_USERNAME`, `SMTP_PASSWORD` | ไม่ | ว่าง | ต้องตั้งคู่กัน |
| `MAIL_FROM` | เมื่อตั้ง `SMTP_HOST` | — | ผู้ส่ง เช่น `AgriScan Pro <no-reply@example.org>` ถ้าใส่แค่อีเมลจะใช้ชื่อ AgriScan Pro |
| `SITE_URL` | เมื่อตั้ง `SMTP_HOST` | — | ที่อยู่ของเว็บในลิงก์ เป็น `https://…` ไม่มี path (`http://` ได้เฉพาะเครื่องนี้) |
| `NASA_POWER_BASE_URL` | ไม่ | `https://power.larc.nasa.gov/api/temporal/hourly/point` | Endpoint ของ NASA POWER Hourly API สำหรับโมดูล [`weather`](../../internal/weather/README.md) |
| `WEATHER_MAX_WINDOW_DAYS` | ไม่ | `30` | จำนวนวันสูงสุดของช่วงสภาพอากาศ (จำนวนเต็ม `1`–`366`) ทั้ง `serve` และ `snapshot publish` ตรวจค่าก่อนเชื่อมต่อฐานข้อมูล แม้ใช้ `--weather=false` เมื่อมีข้อมูลอากาศ ค่า `data.window.max_days` จะแสดงจำนวนวันที่ตั้งไว้ |
| `SAMPLES_MAX_FILTER_VALUES` | ไม่ | `20` | จำนวนค่าไม่ซ้ำสูงสุดต่อฟิลด์ของ `region`/`province`/`sub_type` ที่ซ้ำได้ (จำนวนเต็ม `1`–`1000`) เกินได้ `400` ส่งเข้า service ของ samples (`Config.MaxFilterValues`), dashboard (`NewService`), export และ weather (`Config.MaxFilterValues`) ซึ่งเรียก `samples.ValidateFilterLimits` · เมนูตัวกรองบนหน้าเว็บจำกัดไว้ที่ 20 ค่าต่อฟิลด์แยกจากตัวแปรนี้ ตั้งสูงกว่า 20 เมนูก็ยังเลือกได้ 20 ค่า ตั้งต่ำกว่า 20 เมนูเลือกได้เกินที่ API รับจนได้ `400` |
| `SAMPLES_MAX_DELETE` | ไม่ | `100` | จำนวนรหัสตัวอย่างไม่ซ้ำสูงสุดต่อคำขอ `POST /api/v1/sample-deletions` (จำนวนเต็ม `1`–`250`) เกินได้ `400` ส่งเข้า `samples.NewService(store, samples.Config{MaxDelete})` ค่าผิดทำให้เริ่มระบบไม่ได้ |
| `SNAPSHOT_TTL` | ไม่ | `2h` | อายุของ snapshot ที่เขียนใน `expires_at` (Go duration ที่เป็นบวก) |
| `SNAPSHOT_PREFIX` | ไม่ | `v2` | prefix ของไฟล์ที่เผยแพร่ ไฟล์ compose ไม่ส่งค่านี้เข้า container เพราะ [`publish-snapshot`](../../../infra/aws/publish-snapshot) เขียน manifest ที่โฟลเดอร์ `v2` เสมอ |
| `BACKUP_DEBOUNCE` | ไม่ | `5m` | ระยะเวลารอหลัง commit ล่าสุดก่อนขอสำรองข้อมูล (Go duration ที่เป็นบวก) ใช้เมื่อตั้ง `BACKUP_REQUEST_FILE` |
| `BACKUP_MAX_WAIT` | ไม่ | `15m` | ระยะเวลารอสูงสุดนับจาก commit แรกของชุด (Go duration ที่เป็นบวก) ใช้เมื่อตั้ง `BACKUP_REQUEST_FILE` |

---

## 3. HTTP Middleware Pipeline, Limits & Rate Limiting

```mermaid
flowchart LR
    REQ["HTTP Request"] --> RID["RequestID (X-Request-ID)"]
    RID --> LOG["Logger (slog JSON)"]
    LOG --> SEC["SecurityHeaders (nosniff / DENY / no-referrer)"]
    SEC --> REC["Recover (500 INTERNAL_ERROR)"]
    REC --> ORG["OriginVerify (X-Origin-Verify)"]
    ORG --> QUERY["StrictURL (400 VALIDATION_ERROR)"]
    QUERY --> AUTH["auth.Middleware (Bearer Token)"]
    AUTH --> MUX["http.ServeMux (/health + Feature Routes)"]
```

- **`http.Server` timeouts และขนาด header**
  - `ReadHeaderTimeout: 10s`, `ReadTimeout: 30s`, `WriteTimeout: 60s`, `IdleTimeout: 120s`, `MaxHeaderBytes: 64 KiB` เส้นทางรับไฟล์นำเข้าขยายเป็น `UploadReadTimeout 75s` และ `UploadWriteTimeout 90s` หลังบัญชีได้ที่อัปโหลดแล้ว คำขอถัดไปบนการเชื่อมต่อเดิมกลับไปใช้เพดานของเซิร์ฟเวอร์
  - `GET /health` ใช้ query timeout `2s` ต่อ `pool.Ping` และตั้ง `Cache-Control: no-store` (`200 {"status":"ok"}` หรือ `503 SERVICE_UNAVAILABLE`)
- **ตัวจำกัดคำขอต่อ IP** ใช้ `trustedHops = 1` เมื่อกำหนด `ORIGIN_VERIFY_SECRET` และ `0` สำหรับการเชื่อมต่อโดยตรง
  - `POST /api/v1/auth/login`, `POST /api/v1/auth/password`, `POST /api/v1/auth/password-reset` และ `POST /api/v1/auth/password-reset/confirm` ใช้ bucket ร่วมกันที่ `1 req/s` และ burst `5`
  - Refresh, Logout (รวม `logout-all`) และ Google OAuth start/callback ใช้ bucket ร่วมกันที่ `10 req/s` และ burst `20`
  - Import Preview และ `POST /imports` ใช้ bucket ร่วมกันที่ `2 req/s` และ burst `5` ตัวจำกัดงานอัปโหลดของทั้งสองเส้นทางรับพร้อมกันได้สองไฟล์ บัญชีละหนึ่ง และอ่านทีละไฟล์ เมื่อเต็ม API คืน `429` พร้อม `Retry-After`
  - `GET /api/v1/samples/export` ใช้ rate limiter `2 req/s` และ burst `5` ร่วมกับ semaphore `MaxConcurrentExports` (`2`) และเพดาน `MaxXLSXRows` (`10,000`) คืน `429` พร้อม `Retry-After` หรือ `400` เมื่อเกินแถว XLSX
  - `GET /api/v1/dashboard` และ `GET /api/v1/dashboard/weather` ใช้ rate limiter `5 req/s` และ burst `10` พร้อม DB Cache (`external_weather_cache`) และ fallback `fresh | stale | unavailable`
- **โมดูลที่เปิดใช้งาน** [Auth](../../internal/auth/README.md) · [Users](../../internal/users/README.md) · [Audit](../../internal/audit/README.md) · [Samples](../../internal/samples/README.md) · [Import](../../internal/ingestion/README.md) · [Export](../../internal/export/README.md) · [Dashboard](../../internal/dashboard/README.md) · [Weather](../../internal/weather/README.md) · [Platform](../../internal/platform/README.md) · [RBAC](../../internal/rbac/README.md)
- **เส้นทางที่ลงทะเบียนใน `newHandler`** `GET /health` + 40 เส้นทาง `/api/v1` (auth 13, users 6, audit 1, samples 10, import/templates 6, export 1, dashboard 1, weather 1, openapi 1)
- **คำสั่ง CLI** [Public Snapshot](../../internal/snapshot/README.md) (`agriscan snapshot publish`, ไม่มี route HTTP)
- **ตัวทำงานนำเข้า** `runServe` เริ่ม [`ingestion.Service.RunJobs`](../../internal/ingestion/runner.go) ผ่าน `startWorker` ตอนปิดระบบจะรอให้หยุดก่อนเขียน marker สำรองข้อมูลและปิด pool งานที่ค้างทำต่อเมื่อเปิดใหม่
- **On-Demand Backup** [Backup](../../internal/backup/README.md) `runServe` ต่อ `ingestion.Config.Backup` กับ debouncer เมื่อตั้ง `BACKUP_REQUEST_FILE` (ว่าง = ปิด) ปรับเวลาได้ด้วย `BACKUP_DEBOUNCE` (ค่าเริ่มต้น `5m`) และ `BACKUP_MAX_WAIT` (ค่าเริ่มต้น `15m`) เป็น Go duration ที่เป็นบวก ปิดระบบแล้วจะเขียน marker ทันทีหากยังมีคำขอค้าง

---

## 4. Docker Runtime & Migrations

- **Builder** ใช้ `golang:1.27.5-bookworm` และ `CGO_ENABLED=0` เพื่อสร้างไบนารี `/usr/local/bin/agriscan`
- **Runtime** ใช้ `debian:bookworm-slim` พร้อม `postgresql-client-16` และ `goose` สำหรับ migration โดยเก็บ SQL migrations ที่ `/app/db/migrations` บริการ API รันด้วย UID `10001` ภายใต้ `no-new-privileges:true`, `cap_drop: [ALL]`, `read_only: true`, พื้นที่ชั่วคราว `/tmp:rw,noexec,nosuid,size=128m` และ `GOMEMLIMIT=400MiB` (ภายใน `mem_limit: 512m`) [Dockerfile](../../Dockerfile) · [Compose](../../../docker-compose.yml)
- **Image Footprint & Load Cap Benchmark:** Image `agriscan-rework-api:latest` มีขนาด `53.7 MB` content / `231 MB` disk (เทียบกับ `253 MB` / `1.05 GB` ของ Django V2) และผ่านการทดสอบโหลดแบบจำกัด `1.0` vCPU / `512 MiB` no-swap ที่ **567.1 RPS** (`p95 3.9 ms`, `OOMKilled=false`) ดูรายละเอียดใน [`docker-compose.bench.yml`](../../../docker-compose.bench.yml) และ [`BENCHMARK.md`](../../../BENCHMARK.md)
- **Local ports** กำหนด `DB_PORT=5436`, `API_PORT=8082` และ `FRONTEND_PORT=5173` ใน `.env` ที่ root ของ repo ให้ `DATABASE_URL` บน host ชี้พอร์ต `5436` ส่วน API ใน Compose ฟังพอร์ต `8080` ภายใน container [ตัวอย่างตัวแปร](../../../.env.example)

เมื่อ PostgreSQL 16 สำหรับโปรเจกต์พร้อม ให้รัน migration จาก `backend/` ด้วย `goose` ก่อนใช้งาน API คำสั่ง `serve` เปิดบริการ HTTP และ `/health` ตรวจการเชื่อมต่อฐานข้อมูล ส่วน migration รันจากคำสั่งด้านล่าง [Initial schema](../../db/migrations/00001_initial_schema.sql) · [Sample indexes](../../db/migrations/00002_samples_received_at_indexes.sql) · [Process logs](../../db/migrations/00003_sample_process_logs.sql) · [Temporary password](../../db/migrations/00004_users_temporary_password.sql) · [Activity log indexes](../../db/migrations/00005_audit_log_indexes.sql) · [Process performer](../../db/migrations/00006_process_log_performed_by.sql) · [Import jobs](../../db/migrations/00007_import_jobs.sql) · [Sessions](../../db/migrations/00008_user_sessions.sql) · [Roles](../../db/migrations/00009_legacy_roles.sql) · [Password resets](../../db/migrations/00010_password_resets.sql)

```bash
set -a
source ../.env
set +a
GOOSE_DRIVER=postgres GOOSE_DBSTRING="$DATABASE_URL" goose -dir db/migrations up
```

### Administrator คนแรก

รันหลัง migration ส่งรหัสที่ได้ให้เจ้าของบัญชีผ่านช่องทางที่ปลอดภัย รหัสจะไม่แสดงอีก

Administrator ถือว่า **เข้าใช้งานจริงแล้ว** เมื่อบัญชียังใช้งานอยู่ และตั้งรหัสผ่านของตนเองแล้ว (ไม่มีรหัสชั่วคราวค้าง) หรือผูก Google แล้ว ถ้ามีแม้คนเดียว คำสั่งจะปฏิเสธ ถ้ายังไม่มี รันซ้ำเพื่อกู้ได้:

| ปัญหา | วิธีแก้ | ผล |
|---|---|---|
| รหัสชั่วคราวหายหรือหมดอายุ | รันอีกครั้งด้วยอีเมลเดิม | บัญชีเดิมได้รหัสใหม่ อายุใหม่ และชื่อตาม `-name` · รหัสเก่าใช้ไม่ได้ |
| พิมพ์อีเมลผิด | รันอีกครั้งด้วยอีเมลที่ถูก | สร้างบัญชีใหม่ และปิดใช้งานบัญชีค้างเดิม |
| ต้องการกลับไปใช้อีเมลที่เคยรันก่อนหน้า | รันอีกครั้งด้วยอีเมลนั้น | บัญชีค้างที่ถูกปิดเปิดใช้งานอีกครั้งพร้อมรหัสใหม่ และปิดบัญชีค้างอื่น |
| อีเมลเป็นของบัญชีอื่น (เช่น researcher หรือ Administrator ที่เคยเข้าใช้งานจริงแล้วถูกปิด) | ใช้อีเมลอื่น | คำสั่งแจ้ง `email is already used` และไม่เปลี่ยนอะไร |
| Administrator เข้าใช้งานจริงแล้วแต่ลืมรหัส | ให้ Administrator คนอื่น reset จากหน้า Users | CLI ปฏิเสธเสมอ |

เมื่อแทนที่บัญชีค้าง คำสั่งบอกทาง stderr และบันทึก `audit_logs` ด้วย `source: "cli"`

```bash
# Docker Compose ในเครื่อง (จาก root ของ repo)
docker compose exec -T api agriscan create-admin -email admin@lab.example -name "Lab Admin"

# บน EC2 (ผ่าน SSM Session Manager)
sudo sh -c 'cd /opt/agriscan && docker compose --env-file .env.ec2 -f docker-compose.ec2.yml \
  exec -T api agriscan create-admin -email admin@lab.example -name "Lab Admin"'
```

หาก Session Manager เก็บ log ของ terminal รหัสชั่วคราวจะอยู่ใน log นั้นด้วย ให้เข้าสู่ระบบและเปลี่ยนรหัสทันที

---

## 5. การทดสอบและการตรวจสอบ

รันจาก `backend/` ด้วย Go `1.27.5` เทส CLI และ HTTP healthcheck เปิดพอร์ต loopback ชั่วคราว

```bash
go test -race -count=1 -coverprofile=/tmp/agriscan-cmd-coverage.out ./cmd/agriscan
go tool cover -func=/tmp/agriscan-cmd-coverage.out
golangci-lint run ./cmd/agriscan
```

