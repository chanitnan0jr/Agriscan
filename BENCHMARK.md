# AgriScan Pro — Local Load & Resource Cap Benchmark (`BENCHMARK.md`)

Measured **as-is** (zero application code changes) under One-Box EC2 `t3.medium` compute caps (**2.0 vCPU total**: `1.0` API + `1.0` PostgreSQL 16; `512 MiB` RAM cap per container with swap disabled; Go `GOMEMLIMIT=400MiB`, `read_only: true`, `tmpfs /tmp 64m`).

---

## 1. Test Environment & Dataset

| Component | Configuration |
|---|---|
| **Host & Runtime** | `AMD Ryzen 5 5600H` (`12` threads, `27 GiB` RAM), Linux `6.19.14-108.fc42.x86_64`, `Docker 29.4.2` |
| **Compose & Resource Caps** | [`docker-compose.bench.yml`](./docker-compose.bench.yml) (default Go stack + `--profile django` for Django V2 A/B) |
| **CPU / Memory Limits** | `api`/`django-backend`: `1.0` vCPU, `512 MiB` RAM (`memswap_limit: 512m`) · `db`/`django-db`: `1.0` vCPU, `512 MiB` RAM (`postgres:16-alpine`) |
| **Hardening & Ports (`docker-compose.bench.yml`)** | `api` (`127.0.0.1:8089:8080`, `uid 10001`, `read_only: true`, `cap_drop: [ALL]`, `no-new-privileges:true`, `tmpfs /tmp:rw,noexec,nosuid,size=128m` (`64m` when measured), `GOMEMLIMIT=400MiB`) · `db` (`127.0.0.1:5439:5432`, `cap_drop: [ALL]` + `cap_add: [CHOWN, DAC_OVERRIDE, FOWNER, SETGID, SETUID]`) · `django-backend` (`127.0.0.1:8090:8000`, `WEB_WORKERS=2`, `ASYNC_TASKS_ENABLED=False`, `--profile django`) |
| **Seeded Dataset (Identical)** | **3 users** (1 admin, 2 researchers), **3,000 samples**, **18,000 mycotoxin results** (6 toxins/sample across 10 canonical toxins, 6 regions, 12 provinces, 6 commodities) via [`seed-bench.sql`](./scripts/bench/seed-bench.sql) & [`seed-django-bench.py`](./scripts/bench/seed-django-bench.py) |
| **Load Generator & Telemetry** | `grafana/k6:latest` on isolated Docker bridge network + [`monitor-stats.sh`](./scripts/bench/monitor-stats.sh) (`docker stats`, `/tmp` `df -k`, `pg_stat_activity`) |
| **Breaking-Point Criteria** | `p95 > 500 ms` **or** error rate `> 1.0%` |

### 1.1 Container Image Footprint (Go Rewrite vs. Legacy V2)

Measured via `docker images` (containerd image store, distinguishing `CONTENT SIZE` vs. unpacked `DISK USAGE`):

| Component | Image & Build Stages | Content Size | Disk Usage | Comparison vs. Legacy V2 |
|---|---|---:|---:|---|
| **Go API (`agriscan-bench-api:latest` / `agriscan-rework-api:latest`)** | `golang:1.26.11-bookworm` (`CGO_ENABLED=0`) → `debian:bookworm-slim` + `postgresql-client-16` (`uid 10001`) | **`53.7 MB`** | **`231 MB`** | **`4.7×` smaller content** / **`4.5×` smaller disk** |
| **Legacy Django V2 Backend (`agriscan-pro-backend:latest`)** | `python:3.12-slim` (single-stage + build toolchain) | `253 MB` | `1.05 GB` | baseline |
| **Go Rewrite Frontend (`agriscan-rework-frontend:latest`)** | `oven/bun:1.4-slim` → `caddy:2.10.0-alpine` (stripped `cap_net_bind_service` xattr, `uid 10001`) | **`34.9 MB`** | **`132 MB`** | **`11.4×` smaller content** / **`11.2×` smaller disk** |
| **Legacy V2 Frontend (`agriscan-pro-frontend:latest`)** | legacy frontend build | `398 MB` | `1.48 GB` | baseline |
| **Database (`postgres:16-alpine`)** | `postgres:16-alpine` (shared by both stacks) | `117 MB` | `420 MB` | — |

---

## 2. Executive Summary (Exact Observed Metrics)

| Benchmark | Sustained RPS (`p95 <= 500ms`, `err < 1%`) | Latency at Max Sustained (`p50 / p95 / p99`) | Error Rate | Peak API CPU / RAM | Peak DB CPU / RAM | First Bottleneck Observed |
|---|---:|---|---:|---|---|---|
| **Test 1A — Go Read/Filter Ramp** (`agriscan-rework`) | **567.1 RPS** *(575 target)* | `1.5 ms` / `3.9 ms` / `4.6 ms` | `0.00%` | `45.3%` / `158.3 MiB` *(peak `214.9 MiB` across sweep)* | `79.1%` / `91.6 MiB` *(hits `101.0%` at 600 target)* | **PostgreSQL 1.0 vCPU (`101.0%`) + `pgxpool` exhaustion (`13/13` PG conns)** at 600 target RPS |
| **Test 1B — Go Dashboard** (`/api/v1/dashboard`, 3k samples) | **4.1 RPS** *(4 target)* | `42.8 ms` / `45.7 ms` / `76.2 ms` | `0.00%` | `20.7%` / `138.1 MiB` | `17.9%` / `90.8 MiB` | **Intentional `IPRateLimiter(5 req/s, burst 10)`** (`43.42%` HTTP 429 at 10 RPS) |
| **Test 1B — Go Argon2id Login** (`/api/v1/auth/login`) | **1.0 RPS** *(1 target)* | `69.6 ms` / `103.4 ms` / `104.1 ms` | `0.00%` | `17.6%` / `210.2 MiB` | `2.9%` / `90.8 MiB` | **Intentional `IPRateLimiter(1 req/s, burst 5)`** (`75.00%` HTTP 429 at 5.1 RPS) + Argon2id 64 MiB scratch buffers |
| **Test 3A — Django V2 Read/Filter (Continuous Single-IP)** | **4.1 RPS** *(4 target)* | `57.9 ms` / `233.2 ms` / `249.9 ms` | `0.00%` | `54.6%` / `279.5 MiB` | `11.8%` / `36.8 MiB` | **Intentional `RateLimitMiddleware` (`100 req/min/worker × 2` Gunicorn `LocMemCache`)** (`7.38%` HTTP 429 at 6.0 RPS) |
| **Test 3C — Django V2 Read/Filter (Fresh-Window Compute)** | **12.0 RPS** *(12 target)* | `187.1 ms` / `496.3 ms` / `618.1 ms` | `0.55%` | `100.4%` / `211.4 MiB` | `27.6%` / `39.5 MiB` | **Django/Python 1.0 vCPU (`100.4%`)** serializing unpaginated `806 KB–1.09 MB` list payloads (`p95 = 2,137.2 ms` at 15 target RPS) |

---

## 3. Test 1: Breaking-Point Ramp (`agriscan-rework` Go 1.26)

Workload ([`k6-ramp-go.js`](./scripts/bench/k6-ramp-go.js), `TARGET=read`): 50% Administrator (`lab_all_samples`, 3,000 rows) / 50% Researcher (`own_samples`, 2,000 rows — the roles in effect when measured; since the 2026-12-26/27 role change `policy.go` grants `researcher` `lab_all_samples` on list/filter-options, so re-running with current code queries all 3,000 rows for that 50% share), 20s constant-arrival-rate steps across:
- **40%** `GET /api/v1/samples?page=&page_size=25&region=&status=`
- **25%** `GET /api/v1/samples?search=&food_feed_type=&from=&to=&page=1&page_size=25`
- **25%** `GET /api/v1/sample-details?sample_id=BENCH-XXXXX`
- **10%** `GET /api/v1/sample-filter-options`

### 3.1 Stepped Ramp Milestones *(tested across 50–750 RPS; intermediate 100–550 steps remained flat at p95 4.0–5.6 ms, 0.00% err)*

| Target RPS | Observed RPS | Requests | Dropped | p50 | p95 | p99 | Error Rate | API Peak CPU / RAM | DB Peak CPU / RAM | PG Active / Total | Status |
|---:|---:|---:|---:|---:|---:|---:|---:|---|---|---:|---|
| 50 | 49.7 | 1,002 | 0 | 2.2 ms | 5.7 ms | 7.4 ms | 0.00% | 23.6% / 147.3 MiB | 12.3% / 53.6 MiB | 1 / 2 | PASS |
| 250 | 246.7 | 5,003 | 0 | 1.7 ms | 4.2 ms | 5.1 ms | 0.00% | 11.6% / 200.5 MiB | 38.2% / 67.1 MiB | 2 / 5 | PASS |
| 500 | 492.1 | 10,002 | 0 | 1.5 ms | 4.0 ms | 4.7 ms | 0.00% | 44.3% / 146.5 MiB | 77.0% / 71.1 MiB | 2 / 7 | PASS |
| **575** | **567.1** | **11,503** | **0** | **1.5 ms** | **3.9 ms** | **4.6 ms** | **0.00%** | **45.3% / 158.3 MiB** | **79.1% / 91.6 MiB** | **3 / 13** | **MAX SUSTAINED** |
| **600** | **373.5** | **8,762** | **3,241** | **3,077.0 ms** | **3,281.8 ms** | **3,341.3 ms** | **0.00%** | **47.0% / 136.0 MiB** | **101.0% / 95.7 MiB** | **13 / 13** | **BROKE (`p95 > 500ms`)** |
| 750 | 383.6 | 9,000 | 6,002 | 3,158.5 ms | 3,276.8 ms | 3,299.0 ms | 0.00% | 44.5% / 214.9 MiB | 100.7% / 94.9 MiB | 11 / 13 | BROKE |

**Bottleneck Analysis (Test 1A):**
- **First bottleneck:** **PostgreSQL 1.0 vCPU (`101.0%`)** followed immediately by **`pgxpool` saturation** (`12/12` app connections + `1` monitor connection = `13/13` active). Every authenticated request executes `GetUserByID` (`token_version` verification) plus the endpoint query (including `LEFT JOIN LATERAL` positive/tested toxin counts on list calls). Once demand passes ~575 RPS, PostgreSQL saturates its 1.0 vCPU quota and queues all 12 pool connections, pushing `p95` from `3.9 ms` to `3,281.8 ms`.
- **Go API headroom:** API CPU never exceeded **`47.0%`** during the read ramp; steady-state RAM dropped to `27.4–31.1 MiB` after Go's GC scavenged the `setup()` Argon2id buffers (`m=65536`, 64 MiB per login).

### 3.2 Rate-Limited & CPU-Heavy Endpoints ([`k6-ramp-go.js`](./scripts/bench/k6-ramp-go.js), `TARGET=dashboard|login`, 15s runs)

| Target | Observed RPS | Requests | Status Breakdown | p50 | p95 | p99 | API Peak CPU / RAM | DB Peak CPU / RAM |
|---|---:|---:|---|---:|---:|---:|---|---|
| `GET /api/v1/dashboard` @ 4 RPS | 4.1 | 62 | `200=61, 429=0` | 42.8 ms | 45.7 ms | 76.2 ms | 20.7% / 138.1 MiB | 17.9% / 90.8 MiB |
| `GET /api/v1/dashboard` @ 10 RPS | 10.0 | 152 | `200=85, 429=66` (`43.42%`) | 39.8 ms | 44.1 ms | 45.2 ms | 24.1% / 104.6 MiB | 21.9% / 91.3 MiB |
| `POST /api/v1/auth/login` @ 1 RPS | 1.0 | 15 | `200=15, 429=0` | 69.6 ms | 103.4 ms | 104.1 ms | 17.6% / 210.2 MiB | 2.9% / 90.8 MiB |
| `POST /api/v1/auth/login` @ 5 RPS | 5.1 | 76 | `200=19, 429=57` (`75.00%`) | 0.4 ms | 61.8 ms | 75.2 ms | 44.8% / 210.6 MiB | 3.5% / 90.6 MiB |

---

## 4. Test 2: Concurrent Streaming Import (`agriscan-rework` Go 1.26)

Fixtures generated via [`generate-import-files.py`](./scripts/bench/generate-import-files.py) (exact 53-column canonical create header) and uploaded via [`k6-import-go.js`](./scripts/bench/k6-import-go.js) with 0.5s telemetry polling:

| Scenario | Payload | VUs / Duration | Outcomes | Admitted Latency (`p50 / p95 / max`) | Peak API CPU | Peak API RAM (`<512 MiB`) | Peak `/tmp` (`<64 MiB`) | Peak DB CPU / RAM |
|---|---|---:|---|---|---:|---:|---:|---|
| **Valid Large CSV Storm** (`POST /imports/preview`) | `11.65 MiB` (`25,000` rows × 53 cols) | 5 VUs / 25s | `200=33` (`0` failed rows), `429=496`, `err=0` | `492.9 ms` / `534.3 ms` / `560.1 ms` | `99.7%` | **`81.7 MiB`** | **`11.65 MiB`** | `6.4%` / `109.0 MiB` |
| **Oversized-Cell CSV Storm** (`POST /imports/preview`) | `18.37 MiB` (`90,000` rows × 53 cols = `4.77M` cells) | 5 VUs / 25s | `413=17` (`MaxReportCost` guard), `429=462` | *(rejected before diagnostic OOM)* | `100.9%` | **`111.2 MiB`** | **`18.37 MiB`** | `7.5%` / `91.8 MiB` |
| **Large XLSX Storm** (`POST /imports/preview`) | `1.19 MiB` zip (`15,000` rows, `15.52 MiB` XML) | 5 VUs / 25s | `200=18` (`0` failed rows), `429=505`, `err=0` | `1,064.6 ms` / `1,097.4 ms` / `1,146.8 ms` | `99.4%` | **`87.9 MiB`** | **`0.00 MiB`** | `2.9%` / `91.9 MiB` |
| **Two-Phase CSV Atomic Commit** (`preview` → `commit`) | `0.40 MiB` (`2,000` rows → +80,000 toxin rows) | 1 VU | `200=1` (`2,000` created, `0` failed) | `7,590.5 ms` *(~263 samples/s)* | `20.8%` | **`133.0 MiB`** | **`0.00 MiB`** | `60.1%` / `101.7 MiB` |
| **Two-Phase XLSX Atomic Commit** (`preview` → `commit`) | `0.08 MiB` (`1,000` rows → +40,000 toxin rows) | 1 VU | `200=1` (`1,000` created, `0` failed) | `3,962.6 ms` *(~252 samples/s)* | `10.0%` | **`25.8 MiB`** | **`0.00 MiB`** | `61.2%` / `108.4 MiB` |

**The two `Two-Phase` rows are older than the background import:** `POST /api/v1/imports` still saved every row before it answered `200`, so the latency is that of the whole import. It now answers `202` and saves in the background; [`k6-import-go.js`](./scripts/bench/k6-import-go.js) reports both times (`import_admitted_duration`, `import_job_duration`). They have not been measured again.

**The three storm rows are older than the second upload slot:** they were measured with `MaxConcurrentUploads = 1` and a `/tmp` of `64 MiB`. Since 2026-12-27 two accounts can upload at the same time (`MaxConcurrentUploads = 2`, one file per account, read one after the other), and `/tmp` is `128 MiB` in every compose file. `/tmp` can therefore hold two waiting files at once, or one waiting file beside what the workbook being read unpacks there. The storms have not been measured again.

**Verified Invariants:**
- **Zero OOM / Restarts:** `OOMKilled=false`, `RestartCount=0` on both `api` and `db` after 1,500+ upload requests and committing 3,000 new samples (`6,000` total samples, `138,000` mycotoxin results, `3,000` audit logs).
- **Exact 1.0× `/tmp` Cap Under Concurrency (as measured, one upload slot):** `MaxConcurrentUploads = 1` rejected overlapping uploads with HTTP `429` **before** `ParseMultipartForm`, holding `/tmp` strictly at `11.65 MiB` (for the `11.65 MiB` CSV) and `18.37 MiB` (for the `18.37 MiB` CSV) — never multiplying across 5 concurrent VUs and leaving `0.00 MiB` behind after completion.
- **Flat RAM:** Peak Go API RAM stayed between `25.8 MiB` and `133.0 MiB` across all streaming CSV/XLSX previews and commits (26% of the `512 MiB` cap).

---

## 5. Test 3: Optional A/B Comparison (`agriscan-pro` Django 5.1 / V2)

Identical hardware cap (`1.0` vCPU / `512 MiB` RAM for `django-backend` running Gunicorn `WEB_WORKERS=2` + `1.0` vCPU / `512 MiB` RAM for `django-db`), identical 3,000-sample / 18,000-result dataset, equivalent 4-endpoint authenticated read/filter mix ([`k6-ramp-django.js`](./scripts/bench/k6-ramp-django.js)):
- **40%** `GET /api/samples/?region=&status=` *(unpaginated as-is: ~806 KB response)*
- **25%** `GET /api/samples/?search=&date_from=&date_to=` *(unpaginated as-is: ~1.09 MB response)*
- **25%** `GET /api/samples/BENCH-XXXXX/` *(~2.9 KB)*
- **10%** `GET /api/samples/statistics/` *(~88 B)*

### 5.1 Continuous Single-IP Ramp (20s steps — hits `RateLimitMiddleware` first)

| Target RPS | Observed RPS | Requests | p50 | p95 | p99 | Error Rate | API Peak CPU / RAM | DB Peak CPU / RAM | PG Active / Total | Status |
|---:|---:|---:|---:|---:|---:|---:|---|---|---:|---|
| 2 | 2.1 | 42 | 56.9 ms | 223.9 ms | 241.3 ms | 0.00% | 33.9% / 276.0 MiB | 7.5% / 35.4 MiB | 1 / 1 | PASS |
| **4** | **4.1** | **83** | **57.9 ms** | **233.2 ms** | **249.9 ms** | **0.00%** | **54.6% / 279.5 MiB** | **11.8% / 36.8 MiB** | **1 / 2** | **MAX CONTINUOUS** |
| **6** | **6.0** | **122** | **43.0 ms** | **239.4 ms** | **264.6 ms** | **7.38% (`429=9`)** | **68.8% / 285.0 MiB** | **15.5% / 38.2 MiB** | **1 / 2** | **BROKE (`err > 1%`)** |

### 5.2 Compute Ceiling Isolation (15s fresh `LocMemCache` window per tier, `< 200` reqs/min)

| Target RPS | Observed RPS | Requests | p50 | p95 | p99 | Error Rate | API Peak CPU / RAM | DB Peak CPU / RAM | PG Active / Total | Status |
|---:|---:|---:|---:|---:|---:|---:|---|---|---:|---|
| 6 | 6.1 | 91 | 55.9 ms | 284.7 ms | 550.5 ms | 0.00% | 70.0% / 207.6 MiB | 14.4% / 38.3 MiB | 2 / 3 | PASS |
| 8 | 8.1 | 121 | 64.2 ms | 289.2 ms | 512.3 ms | 0.00% | 70.4% / 204.9 MiB | 18.8% / 38.3 MiB | 1 / 2 | PASS |
| 10 | 9.8 | 150 | 78.9 ms | 404.1 ms | 489.3 ms | 0.00% | 96.6% / 209.9 MiB | 21.4% / 38.8 MiB | 1 / 3 | PASS |
| **12** | **12.0** | **181** | **187.1 ms** | **496.3 ms** | **618.1 ms** | **0.55% (`429=1`)** | **100.4% / 211.4 MiB** | **27.6% / 39.5 MiB** | **1 / 2** | **MAX COMPUTE** |
| **15** | **13.0** | **226** | **1,423.2 ms** | **2,137.2 ms** | **2,368.1 ms** | **0.00%** | **100.2% / 222.5 MiB** | **29.9% / 38.8 MiB** | **1 / 3** | **BROKE (`p95 > 500ms`)** |

**A/B Bottleneck Shift:**
- **Django V2 (`agriscan-pro`):** App-bound — Gunicorn/Python hit **`100.4%` CPU** at **12.0 RPS** while PostgreSQL remained mostly idle (**`27.6%` CPU**), driven by unpaginated `GET /api/samples/` (`806 KB–1.09 MB` JSON per request) and ORM `prefetch_related` serialization. Under continuous single-IP load, `RateLimitMiddleware` (`100 req/min/worker × 2`) tripped first at **6.0 RPS**.
- **Go Rewrite (`agriscan-rework`):** DB-bound — server-side pagination + `LEFT JOIN LATERAL` + compiled Go handlers sustained **567.1 RPS** at **`3.9 ms` p95** (`45.3%` API CPU), shifting the first bottleneck entirely to **PostgreSQL 1.0 vCPU (`101.0%`)** and **`pgxpool` (`13/13`)** at **600 target RPS** (**47.3× higher compute throughput** under identical 2 vCPU / 512 MiB caps).

### 5.3 Scope & Runtime Caveats

- **`pgxpool` Default Sizing:** `pgxpool.New(ctx, dsn)` uses the driver default `MaxConns = max(4, runtime.NumCPU())`, which resolves to `12` connections on the `12`-thread host despite `cpus: 1.0` on `api`; combined with `1` telemetry query from `monitor-stats.sh`, PostgreSQL hits `13/13` active connections at 600 target RPS.
- **`tmpfs` vs. `GOMEMLIMIT` Cgroup Accounting:** Multipart uploads larger than `4 MiB` spill into `/tmp` (`tmpfs`), whose page cache counts against the `512 MiB` container cgroup memory cap outside Go's `GOMEMLIMIT=400MiB` heap target, while `loadImportFile` also buffers `<= 20 MiB` in heap for SHA-256 verification and two-pass commit; `MaxConcurrentUploads=1` and the `64m` `tmpfs` cap of that run kept peak observed API memory `<= 133.0 MiB`.
- **Local Network Scope:** Benchmarks run over an isolated local Docker bridge network without CloudFront TLS/WAN RTT or AWS EBS IOPS throttling.

---

## 6. Reproducing These Benchmarks

```bash
# 1. Start capped Go benchmark stack (1.0 vCPU + 512m api, 1.0 vCPU + 512m db)
docker compose -p agriscan-bench -f docker-compose.bench.yml up -d --build --wait
BENCH_DSN="postgres://agriscan:agriscan_bench_pw@127.0.0.1:5439/agriscan_bench?sslmode=disable"
goose -dir backend/db/migrations postgres "$BENCH_DSN" up
psql "$BENCH_DSN" -v ON_ERROR_STOP=1 -f scripts/bench/seed-bench.sql

# 2. Run Go step test (TARGET=read|dashboard|login)
docker run --rm --user "$(id -u):$(id -g)" --network agriscan-bench_default \
  -v "$PWD/scripts/bench:/scripts:ro,z" \
  -e TARGET="read" -e TARGET_RPS="575" -e DURATION="20s" -e PRE_VUS="550" -e MAX_VUS="1200" \
  grafana/k6:latest run --summary-trend-stats="avg,min,med,max,p(90),p(95),p(99)" /scripts/k6-ramp-go.js

# 3. Generate large CSV/XLSX fixtures and run concurrent streaming import test
python3 scripts/bench/generate-import-files.py /tmp/agriscan-bench-files
docker run --rm --user "$(id -u):$(id -g)" --network agriscan-bench_default \
  -v "$PWD/scripts/bench:/scripts:ro,z" -v "/tmp/agriscan-bench-files:/data:ro,z" \
  -e IMPORT_MODE="preview_csv" -e FILE_PATH="/data/bench-valid-12mb.csv" -e VUS="5" -e DURATION="25s" \
  grafana/k6:latest run /scripts/k6-import-go.js

# 4. Optional Django V2 A/B stack (identical 1.0 vCPU + 512m caps)
docker compose -p agriscan-django-bench --profile django -f docker-compose.bench.yml up -d --wait django-db django-backend
docker exec -i agriscan-django-bench-django-backend-1 python manage.py shell < scripts/bench/seed-django-bench.py
docker run --rm --user "$(id -u):$(id -g)" --network agriscan-django-bench_default \
  -v "$PWD/scripts/bench:/scripts:ro,z" -e TARGET_RPS="12" -e DURATION="15s" \
  grafana/k6:latest run --summary-trend-stats="avg,min,med,max,p(90),p(95),p(99)" /scripts/k6-ramp-django.js

# 5. Tear down isolated benchmark stacks
docker compose -p agriscan-bench -f docker-compose.bench.yml down -v --remove-orphans
docker compose -p agriscan-django-bench --profile django -f docker-compose.bench.yml down -v --remove-orphans
```

### Saved Artifacts
- [`docker-compose.bench.yml`](./docker-compose.bench.yml)
- [`scripts/bench/seed-bench.sql`](./scripts/bench/seed-bench.sql)
- [`scripts/bench/monitor-stats.sh`](./scripts/bench/monitor-stats.sh)
- [`scripts/bench/k6-ramp-go.js`](./scripts/bench/k6-ramp-go.js)
- [`scripts/bench/k6-import-go.js`](./scripts/bench/k6-import-go.js)
- [`scripts/bench/generate-import-files.py`](./scripts/bench/generate-import-files.py)
- [`scripts/bench/seed-django-bench.py`](./scripts/bench/seed-django-bench.py)
- [`scripts/bench/k6-ramp-django.js`](./scripts/bench/k6-ramp-django.js)
