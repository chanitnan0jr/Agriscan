# Testing & QA — AgriScan Pro (Rewrite MVP)

เอกสารนี้สรุปแนวทางทดสอบจริงของ repo (อ้างอิงจากโค้ดและสคริปต์ ไม่ใช่แผน) สถานะ **IMPLEMENTED / TESTED** ยกเว้นระบุไว้เป็นอย่างอื่น กติกาต้นทางอยู่ใน [`AGENTS.md`](../../AGENTS.md) หัวข้อ 2

> [Root README](../../README.md) · [Benchmark](../../BENCHMARK.md) · [CI](../../.github/workflows/ci.yml)

---

## 1. ผลการรันล่าสุด (บันทึกจริง)

รันล่าสุดเมื่อ **25 ธันวาคม 2026** บน commit `91f113d` (หลังรวมทุก feature branch และ layout ใหม่ของ `dev`) ด้วย `scripts/verify.sh` ทั้งสองฝั่ง โดยใช้ฐานข้อมูลเปล่าที่ migrate ถึง `00008` บน `postgres:16-alpine` (พอร์ต `5436`)

| คำสั่ง | ผล | รายละเอียดที่บันทึกได้ |
|---|---|---|
| `scripts/verify.sh backend` | **PASS** | pairing ผ่าน, `gofmt` ไม่มีไฟล์ค้าง, `go test -race` ผ่าน `15/15` packages, `total coverage: 100.0%`, `golangci-lint` `0 issues`, `govulncheck` `No vulnerabilities found` |
| `scripts/verify.sh frontend` | **PASS** | pairing, `tsc`, `oxlint`, vitest `Test Files 152 passed (152)` · `Tests 1546 passed (1546)` · `151 files fully covered` (per-file 100%), `vite build` สำเร็จ |
| `--full` (mutation) | **ไม่ได้รัน** (CI รันรายสัปดาห์ใน `mutation.yml`) | ใช้เวลานาน ไม่มีผลใหม่ให้บันทึก |

หมายเหตุ: ใช้ Go 1.27.5 และ migrate ด้วย `goose` ก่อนรัน (ปัจจุบันเทสสร้าง schema เองจาก migration จึงไม่ต้อง migrate ก่อนแล้ว ดู "เทสละหนึ่ง schema" ด้านล่าง)

ขนาดชุดโค้ด ณ `91f113d`: backend `70` ไฟล์ `.go` (ไม่รวมเทส) คู่กับ `70` ไฟล์ `_test.go` (`main.tsx` กับ `testSetup.ts` ของ frontend ได้รับยกเว้นจาก pairing)

---

## 2. `scripts/verify.sh` — ประตูคุณภาพเดียว

[`scripts/verify.sh`](../../scripts/verify.sh) `[backend|frontend] [--full]` ใช้ร่วมกันโดยนักพัฒนา, agent และ CI โหลด `.env` อัตโนมัติถ้าไม่ได้ตั้ง `DATABASE_URL`

> **ข้อกำหนดเครื่องมือ (backend):** ใช้ Go 1.27.5 ตาม `go.mod` ทั้งสำหรับ `go` ใน PATH และไบนารี `golangci-lint`/`govulncheck` (CI pin `v2.16.0`/`v1.11.0`) — ไบนารี lint ที่ build ด้วย Go เก่าจะโหลด `go.mod` ไม่ผ่าน และ `govulncheck` ต้องการ `go` 1.27.5 ใน PATH จริง (toolchain switch ผ่าน GOTOOLCHAIN เพียงอย่างเดียวไม่พอ)

| โหมด | ตรวจอะไร (ตามลำดับ) | ล้มเหลวเมื่อ |
|---|---|---|
| `backend` | 1) Go 1:1 pairing 2) `gofmt -l .` 3) `go test -race -coverprofile` 4) `golangci-lint run ./...` 5) `govulncheck ./...` | ไฟล์ `.go` ไม่มี `_test.go`, ไฟล์ไม่ผ่าน gofmt, เทสล้ม, `total` coverage ไม่ใช่ `100.0%`, lint มี issue, พบช่องโหว่ที่โค้ดเรียกใช้ |
| `frontend` | 1) TS 1:1 pairing 2) `bun run typecheck` 3) `bun run lint` (`oxlint --deny-warnings`) 4) `bun run test` (`vitest run --coverage`) 5) `bun run build` | ไฟล์ `.ts/.tsx` ไม่มี `.test.ts(x)`, type/lint error, coverage ต่ำกว่า 100% รายไฟล์, build ล้ม |
| ไม่ระบุ | รันทั้ง backend และ frontend | ข้อใดข้อหนึ่งล้ม |
| `--full` | เพิ่ม mutation testing: backend `gremlins unleash --threshold-efficacy 90`, frontend `bun run test:mutation` (Stryker) | efficacy/score ต่ำกว่า `90` |

ข้อยกเว้นของ TS pairing: `*.d.ts`, `src/main.tsx`, `src/testSetup.ts`

---

## 3. CI (`.github/workflows/ci.yml`, อ่านอย่างเดียว)

ทริกเกอร์ที่ `push` เข้า `main` และ `pull_request` สิทธิ์ `contents: read` ใช้ `concurrency` ยกเลิกรอบเก่า

| Job | สิ่งที่ทำ |
|---|---|
| `backend` | service `postgres:16-alpine` (map พอร์ต `5436:5432`, `DATABASE_URL` ชี้ `127.0.0.1:5436` บน runner) ติดตั้ง `golangci-lint v2.16.0` และ `govulncheck v1.11.0` (build ด้วย Go จาก `go.mod`) → migrate ด้วย `goose` จาก image ที่ build ใน job → `scripts/verify.sh backend` |
| `frontend` | `bun install --frozen-lockfile` → `scripts/verify.sh frontend` |

CI รายคอมมิตและ release gate **ไม่รัน** `--full` (mutation) และไม่รัน k6 benchmark mutation รันรายสัปดาห์และสั่งเองได้ที่ `.github/workflows/mutation.yml` (ดูหัวข้อ 5) ผลลัพธ์ของ job ไม่ได้ถูกตรวจจากเครื่องนี้ (UNVERIFIED ว่ารอบล่าสุดบน GitHub ผ่านหรือไม่)

---

## 4. กติกาการทดสอบ

| หัวข้อ | กติกา | ตัวบังคับ |
|---|---|---|
| 1:1 pairing | ทุก `<file>.go` มี `<file>_test.go`; ทุก `.ts/.tsx` มี `.test.ts(x)` คู่กัน ห้ามรวมเทสทั้งแพ็กเกจในไฟล์เดียว | `check_go_pairing`, `check_ts_pairing` ใน `verify.sh` |
| Backend coverage | statement coverage รวม `100.0%` | `verify.sh` เทียบ `go tool cover -func` `total:` กับ `100.0%` |
| Frontend coverage | `statements/branches/functions/lines = 100` แบบ `perFile: true` (v8 provider) | [`frontend/vitest.config.ts`](../../frontend/vitest.config.ts) |
| Store ใช้ PostgreSQL จริง | `store_test.go` เชื่อม PG16 ผ่าน `DATABASE_URL` (ค่าสำรอง `postgres://agriscan:agriscan@127.0.0.1:5436/agriscan`) ไม่ใช้ fake DB | `store_test.go` ในแต่ละแพ็กเกจ |
| เทสละหนึ่ง schema | เทสที่ใช้ฐานข้อมูลเรียก `testdb.New(t)` ซึ่งสร้าง schema ใหม่จาก migration ทุกไฟล์และลบทิ้งเมื่อเทสจบ เทสจึงรันพร้อมกันหลายชุดได้ (gremlins ทำแบบนั้น) และไม่แตะข้อมูลของนักพัฒนา | [`internal/testdb`](../../backend/internal/testdb/testdb.go) (ตรวจโดย review) |
| ไม่มี DB = ไม่ผ่าน | ถ้าเชื่อม DB ไม่ได้ เทส store จะ `t.Skipf` แต่ coverage จะต่ำกว่า 100% และ `verify.sh` ล้ม จึงไม่มีทางผ่านโดยไม่มี DB | `t.Skipf` + gate coverage |
| ไม่ทดสอบเพื่อปั่นตัวเลข | ต้องมี assertion จริงทั้ง happy path, `ErrNoRows`, constraint, UTF-8, rollback, commit failure; service/handler ครอบคลุม `401/403/400/422` | [`AGENTS.md`](../../AGENTS.md) §2.3 (ตรวจโดย review ไม่ใช่เครื่องมือ) |

เทส backend ต้องการแค่ PostgreSQL 16 ที่ user สร้าง schema ได้ ไม่ต้องรัน `goose up` ก่อน (ส่วนการรันแอปยังต้องรัน ดู [Root README](../../README.md))

### Fuzz และ Benchmark ระดับ Go

| ชื่อ | ไฟล์ |
|---|---|
| `FuzzParseToxinCell` | [`samples/decimal_test.go`](../../backend/internal/samples/decimal_test.go) |
| `FuzzCSVImportParser` | [`ingestion/parser_test.go`](../../backend/internal/ingestion/parser_test.go) |
| `FuzzExcelNumericOrText`, `BenchmarkExportCSV`, `BenchmarkExportXLSX` | [`export/writer_test.go`](../../backend/internal/export/writer_test.go) |
| `BenchmarkPreviewCSV20MB` | [`ingestion/service_test.go`](../../backend/internal/ingestion/service_test.go) |

`go test` ปกติรัน seed corpus ของ fuzz เท่านั้น การ fuzz ต่อเนื่องต้องรันด้วย `-fuzz` เอง

---

## 5. Mutation Testing (`--full`)

| ฝั่ง | เครื่องมือ | เกณฑ์ | ที่มาของค่า |
|---|---|---|---|
| Backend | `gremlins unleash --timeout-coefficient=5 --threshold-efficacy=90 ./...` รุ่น `v0.8.0` เท่ากับ CI (รุ่น `0.6.0` ไม่รู้จัก `./...` จึงจบแบบผ่านโดยไม่ทดสอบอะไร) | efficacy `>= 90%` | อาร์กิวเมนต์ใน `verify.sh` (ไม่พบไฟล์ `.gremlins.yaml` ใน repo) |
| Frontend | StrykerJS (`vitest` runner, `coverageAnalysis: perTest`) | `high 90`, `low 80`, `break 90` | [`frontend/stryker.config.mjs`](../../frontend/stryker.config.mjs); ยกเว้น `*.test.*`, `main.tsx`, `testSetup.ts`, `features/*/copy.ts`, `homepage/storyData.ts` |

Mutation ไม่อยู่ใน CI รายคอมมิตและ release gate (ใช้เวลาหลายชั่วโมง) รันรายสัปดาห์และสั่งเองได้ด้วย workflow [`mutation.yml`](../../.github/workflows/mutation.yml) ผล backend วันที่ 2026-12-26: efficacy `93.30%` (จับได้ 1,268 หลุด 91 หมดเวลา 44) ส่วน frontend ยังไม่ได้ยืนยันใหม่ ให้รัน `scripts/verify.sh <backend|frontend> --full` เพื่อดูผลปัจจุบัน

---

## 6. Load Benchmark (k6)

สคริปต์อยู่ใน [`scripts/bench/`](../../scripts/bench/) (`k6-ramp-go.js`, `k6-ramp-django.js`, `k6-import-go.js`, `monitor-stats.sh`, seed) รันบน [`docker-compose.bench.yml`](../../docker-compose.bench.yml) ที่จำกัด `1.0` vCPU / `512 MiB` ตัวเลขและขั้นตอนทำซ้ำอยู่ใน [`BENCHMARK.md`](../../BENCHMARK.md) เท่านั้น ผลเป็นการวัดย้อนหลังในเครื่องเดียว ไม่ใช่ค่ารับประกัน และไม่ถูกรันในรอบตรวจนี้

---

## 7. แผนที่ Module → ไฟล์เทส

Backend (`backend/`) ทุกแพ็กเกจมีคู่ 1:1 ตามไฟล์ต้นทาง

| Module | ไฟล์เทส | แหล่งข้อมูลหลัก |
|---|---|---|
| `cmd/agriscan` | `main_test.go` | wiring, env validation, healthcheck |
| `internal/platform` | `platform_test.go`, `signer_test.go` | middleware, rate limiter, HMAC |
| `internal/rbac` | `policy_test.go` | policy table, `Require` |
| `internal/auth` | `google_test.go`, `handler_test.go`, `password_test.go`, `service_test.go`, `store_test.go` (PG), `token_test.go` | login, refresh, OIDC |
| `internal/samples` | `handler_test.go`, `query_test.go`, `service_test.go`, `store_test.go` (PG), `toxins_test.go` | filter, scope, catalog |
| `internal/ingestion` | `decimal_test.go`, `handler_test.go`, `parser_test.go`, `service_test.go`, `store_test.go` (PG), `token_test.go`, `xlsx_test.go` | parser, `<LOD`, preview/commit |
| `internal/export` | `handler_test.go`, `service_test.go`, `store_test.go` (PG), `writer_test.go` | CSV/XLSX stream, audit |
| `internal/dashboard` | `aggregator_test.go`, `handler_test.go`, `service_test.go`, `store_test.go` (PG) | KPI, heatmap, co-contamination |
| `internal/weather` | `client_test.go`, `coords_test.go`, `handler_test.go`, `service_test.go`, `store_test.go` (PG) | NASA POWER, cache, window |
| `internal/snapshot` | `builder_test.go`, `cocontamination_test.go`, `payload_test.go`, `privacy_test.go`, `publisher_test.go`, `service_test.go` | Public Snapshot v2, suppression <5 + complementary, publisher |
| `internal/backup` | `debouncer_test.go` | On-Demand Backup debounce +5m / สูงสุด 15m, marker file (`testing/synctest`) |

Frontend (`frontend/src/`) จำนวนไฟล์เทสตามโฟลเดอร์ ณ วันที่รัน (รวม `152`)

| โฟลเดอร์ | ไฟล์เทส | โฟลเดอร์ | ไฟล์เทส |
|---|---|---|---|
| `app` | 8 | `features/homepage` | 8 |
| `shared` | 19 | `features/samples` (รวม Import/Export) | 32 |
| `features/account` | 11 | `features/dashboard` (รวม Public components) | 29 |
| `features/audit` | 8 | `features/users` | 15 |
| `features/auth` | 4 | `features/guide` | 15 |
| `features/dev-accounts` | 2 | ราก `src/` | 1 |

เทสอยู่ข้างไฟล์ต้นทาง (`Foo.tsx` ↔ `Foo.test.tsx`) ไม่มีโฟลเดอร์ `__tests__` แยก ยกเว้น fixture ใน `features/dashboard/__fixtures__`

---

## 8. คำสั่งรันซ้ำ

```bash
scripts/verify.sh backend
scripts/verify.sh frontend
scripts/verify.sh backend --full    # ช้า: gremlins
scripts/verify.sh frontend --full   # ช้า: Stryker
```

ต้องมี PostgreSQL 16 พอร์ต `5436` (จาก `docker compose up -d db`) และ migration ครบก่อนรัน backend
