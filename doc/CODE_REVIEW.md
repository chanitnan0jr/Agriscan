# AgriScan Pro — Code Review & Hardening Ledger (Phase 1–3)

เอกสารแหล่งความจริงกลาง (Source of Truth) สำหรับสถานะการปรับปรุงความปลอดภัย, ประสิทธิภาพ, คุณภาพโค้ด และผลการตรวจสอบ Gates ของ **AgriScan Pro (Rewrite MVP)** ใน Phase 1–3

> **เอกสารที่เกี่ยวข้อง:** [Root README](../README.md) · [บันทึกส่งต่อ](./agent.md) · [Architecture & ADRs](./ArchitectureDiagram/README.md) · [API Contract](./APIContract/README.md) · [CLI Entrypoint](../backend/cmd/agriscan/README.md) · [Load & Resource Benchmark](../BENCHMARK.md) · [Bench Compose](../docker-compose.bench.yml)

---

## 1. Hardening Summary (Implemented & Verified)

| ด้านความปลอดภัย / วิศวกรรม | มาตรการที่ใช้งานจริงในโค้ด | แหล่งอ้างอิงในโค้ด |
|---|---|---|
| **HTTP Security Headers & `no-store`** | `SecurityHeaders` แนบ `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer` ทุก response; `Recover` ส่งต่อ `http.ErrAbortHandler` โดยไม่ปน JSON; `WriteProblem`, `/health`, auth, samples, import และ export endpoints ทั้งหมดตั้ง `Cache-Control: no-store` | [`internal/platform`](../backend/internal/platform/README.md) · [`cmd/agriscan`](../backend/cmd/agriscan/README.md) |
| **Origin Verification & Proxy-Safe Rate Limiting** | `OriginVerify` ตรวจ header `X-Origin-Verify` ด้วย `subtle.ConstantTimeCompare` (`403 ORIGIN_VERIFY_FAILED`); `IPRateLimiter` อ่าน IP จากขวาเมื่อ `trustedProxyHops = 1` (เปิดเฉพาะเมื่อตั้ง `ORIGIN_VERIFY_SECRET`), จำกัด bucket สูงสุด `4096` IPs และคืน `429 RATE_LIMIT_EXCEEDED` พร้อม `Retry-After` (ขั้นต่ำ `1s`) | [`platform.go`](../backend/internal/platform/platform.go) |
| **HMAC-SHA256 Signing & Secret Fail-Fast** | `HMACSigner` ร่วมระหว่าง auth tokens และ import preview tokens (`strings.TrimSpace`, ขั้นต่ำ `32` ตัวอักษร, `hmac.Equal`); `docker-compose.yml` บังคับ `JWT_SECRET` โดยไม่มี fallback ค่าอ่อนแอ | [`signer.go`](../backend/internal/platform/signer.go) · [`docker-compose.yml`](../docker-compose.yml) |
| **Greenfield Auth & Enumeration Defense** | Argon2id (`m=65536, t=3, p=4`) พร้อม concurrency semaphore (`2`), เทียบ `dummyArgon2Hash` เมื่อไม่พบบัญชี/บัญชีปิดใช้งาน, เพิกถอน session ด้วย `users.token_version`, `ag_refresh` (`HttpOnly`, `SameSite=Lax`, configurable `COOKIE_SECURE`), Invite-only Google OIDC (`state` cookie + subject lock + `1 MiB` response cap) และจำกัด login JSON body `16 KiB` (`DisallowUnknownFields`) | [`internal/auth`](../backend/internal/auth/README.md) |
| **Fail-Closed RBAC (`Action × DataScope`)** | Policy table `3 Roles × 7 Actions × 4 DataScopes`; `Require(action)` แยก `401 MISSING_TOKEN` (Guest) จาก `403 INSUFFICIENT_PERMISSION` (Authenticated); `ScopeFilter.CanAccessOwner` ปฏิเสธทุก scope ที่ไม่รู้จักเป็นค่าเริ่มต้น | [`internal/rbac`](../backend/internal/rbac/README.md) |
| **Scoped Queries & Exact Precision** | บังคับ `own_samples` / `lab_all_samples` ใน SQL, escape `\`, `%`, `_` ใน `ILIKE`, จำกัด `page_size <= 100`, นับ `tested_toxin_count` และ `positive_toxin_count` (`value > 0 AND NOT is_below_lod`) ด้วย `LEFT JOIN LATERAL` pass เดียว, คืน `NUMERIC::text` โดยไม่ผ่าน `float64`, เสริม index `idx_samples_owner_received` และ `idx_samples_received_desc` | [`internal/samples`](../backend/internal/samples/README.md) · [`00002 migration`](../backend/db/migrations/00002_samples_received_at_indexes.sql) |
| **Streaming Ingestion & Decimal Hardening** | อ่าน CSV (`encoding/csv`) / XLSX (`excelize` `Rows()` + `UnzipSizeLimit 50 MiB` + `UnzipXMLSizeLimit 32 MiB`) แบบสตรีม, จำกัดไฟล์ `20 MiB` + `2 MiB` multipart metadata (`MaxBytesReader`), normalized base-10 decimal (`maxDecimalExponent = 200`, `<= 100` digits, idempotent ผ่าน fuzz test), แยก `<LOD` กับ `0`, ห้าม `TEST-*`, ผูก `preview_token` กับ `uid + mode + file_sha256 + dup_ids`, commit atomic รายแถวพร้อม `FOR UPDATE` | [`internal/ingestion`](../backend/internal/ingestion/README.md) |
| **Streaming Export, OOM Guard & Audit Durability** | บังคับ `sample:export_records` (`own_samples` / `lab_all_samples`, `ActorID > 0`) + cross-owner guard (`403 SCOPE_FORBIDDEN`), คิวรีใน `REPEATABLE READ READ ONLY` tx (แยก `EXISTS` + `ARRAY_AGG(DISTINCT UPPER(BTRIM(mr.toxin_code)))` แล้ว stream ตรงผ่าน `pgx.ForEachRow` + `json_object_agg`), ตรวจ `sw.Flush()` ก่อน `openSink` และ `panic(http.ErrAbortHandler)` เมื่อ stream ขาดกลางทาง, `MaxXLSXRows = 10000`, `MaxConcurrentExports = 2`, `excelNumericOrText` กัน `-0`/subnormal, CSV คง RFC 4180 ดิบตามสัญญา round-trip (แนะนำ `.xlsx` สำหรับ Excel, ใช้ `inlineStr`), บันทึก `audit_logs` ด้วย `context.WithoutCancel` (รวม `aborted: true`) | [`internal/export`](../backend/internal/export/README.md) · [`toxins.go`](../backend/internal/samples/toxins.go) |
| **Container & Runtime Hardening** | `api` และ `frontend` รันแบบ non-root (`uid 10001`), `no-new-privileges:true`, `cap_drop: [ALL]`, `read_only: true` (`tmpfs: /tmp:rw,noexec,nosuid,size=64m` + `GOMEMLIMIT=400MiB` บน `api`), `db` คงเฉพาะ capability ขั้นต่ำของ Postgres, bind เฉพาะ `127.0.0.1`, `mem_limit` และ Go graceful shutdown `25s` | [`docker-compose.yml`](../docker-compose.yml) · [`backend/Dockerfile`](../backend/Dockerfile) · [`frontend/Dockerfile`](../frontend/Dockerfile) |

---

## 2. Verified Security & Quality Gates (Phase 1–3)

ผลตรวจล่าสุดใน `backend/` หลังปรับปรุงตามผล `/code-reviewer` + `/ponytail-review`:

| การตรวจสอบ (Gate) | คำสั่งอ้างอิง | ผลลัพธ์ที่ยืนยันแล้ว |
|---|---|---|
| **Formatting** | `gofmt -l .` | ผ่านทั้งหมด (`0` ไฟล์ที่ต้องจัดรูป) |
| **Race & Unit/PG16 Tests** | `go test -race -count=1 -coverprofile=coverage.out ./...` | **PASS `7/7` packages** (`cmd/agriscan`, `internal/platform`, `internal/rbac`, `internal/auth`, `internal/samples`, `internal/ingestion`, `internal/export`), DB ทดสอบกับ PostgreSQL 16 จริง |
| **Statement Coverage** | `go tool cover -func=coverage.out` | `cmd/agriscan`, `platform`, `rbac`, `auth`, `samples`, `export`: **100.0%** ทุกฟังก์ชัน (`total` รวมทั้ง repo `99.7%` เนื่องจาก `internal/ingestion` อยู่ที่ `99.3%` หลังแก้ `xlsx.go`/`handler.go`) |
| **Static Analysis & `gosec`** | `golangci-lint run ./...` | **0 issues** |
| **Vulnerability Scan** | `govulncheck ./...` | **0 vulnerabilities affecting code** (`1` uncalled entry in required modules) |
| **Fuzz Testing** | `FuzzExcelNumericOrText` (Phase 3, 10s + `math/big.Rat` oracle) · `FuzzParseToxinCell` / `FuzzCSVImportParser` (Phase 2) | **PASS** (`220,607` execs สำหรับ `FuzzExcelNumericOrText`; `246,474` / `84,048` execs ใน Phase 2) |
| **Streaming Benchmarks** | `BenchmarkExportCSV` / `BenchmarkExportXLSX` (`internal/export`) · `BenchmarkParseCSV20MB` (`internal/ingestion`) | `BenchmarkExportCSV-12`: **`411,403 ns/op` (`5,011 B/op`, `6 allocs/op`)** · `BenchmarkExportXLSX-12`: **`17,067,231 ns/op` (`8,729,323 B/op`, `139,570 allocs/op`)** · `BenchmarkParseCSV20MB-12`: `762.27 ms/op` (`4,772.37 kB`) |
| **Mutation Testing (`gremlins`)** | `gremlins unleash --timeout-coefficient=5 --workers=4 --threshold-efficacy=90 ./internal/<pkg>` | `export`: **95.00%** (`76/4`, mutator cov `97.56%`), `samples`: **100.00%** (`55/0`), `platform`: **90.91%** (`30/3`, mutator cov `100.00%`), `rbac`: **100.00%** (`5/0`), `auth`: **92.93%** (`92/7`), `ingestion` (Phase 2): `96.35%` (`185/7`) |
| **Live Container Smoke** | `docker compose up -d --build --wait api` + `GET /health` + `GET /api/v1/samples/export?format=csv` | `api` Healthy (`tmpfs` `64m`, `GOMEMLIMIT=400MiB`) · `/health`: `200 OK` · `/api/v1/samples/export?format=csv`: `401 MISSING_TOKEN` พร้อม `Cache-Control: no-store` และ Security Headers ครบ |
| **One-Box Load & Resource-Cap Benchmark (`t3.medium`)** | `docker-compose.bench.yml` (`1.0` vCPU, `512m` no-swap, `GOMEMLIMIT=400MiB`) + `k6` + `monitor-stats.sh` | Go Read/Filter **567.1 RPS** (`p95 3.9 ms`, `0.00%` err — **47.3×** vs Django V2 `12.0 RPS`), CSV/XLSX storm `Peak API RAM <= 133.0 MiB` (`111.2 MiB` on oversized CSV), `/tmp <= 18.37 MiB`, `OOMKilled=false`; Go API image `53.7 MB` content / `231 MB` disk (vs legacy `253 MB` / `1.05 GB`) · [BENCHMARK.md](../BENCHMARK.md) · [docker-compose.bench.yml](../docker-compose.bench.yml) |

---

## 3. Re-Run Verification Commands

```bash
export PATH="$HOME/.bun/bin:$HOME/go/bin:$PATH"
set -a && source .env && set +a
cd backend
gofmt -l .
go test -race -count=1 -coverprofile=coverage.out ./...
go tool cover -func=coverage.out && rm -f coverage.out
golangci-lint run ./...
govulncheck ./...
```
