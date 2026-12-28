# AgriScan Pro (Rewrite MVP)

ระบบบริหารจัดการและวิเคราะห์ข้อมูลการปนเปื้อนสารพิษจากเชื้อรา (Mycotoxins 41 ชนิด) บนสถาปัตยกรรม **Go 1.27 Modular Monolith + PostgreSQL 16 + React 19 / TypeScript (Vite / Bun)** ที่ปรับโครงสร้างใหม่จากระบบเดิมแบบ Greenfield

| ด้าน | รายละเอียดที่ยืนยันแล้ว | เอกสารหลัก |
|---|---|---|
| **Backend Runtime** | Go `1.27.5` (Stdlib-first `net/http` + `pgx/v5` + `excelize/v2`) | [`cmd/agriscan`](./backend/cmd/agriscan/README.md) · [Backend Tech Stack](./doc/TechStack/Backend.md) |
| **Database** | PostgreSQL 16 (10 ตารางหลัก, `goose` SQL migrations `00001`–`00010`) | [Database ERD](./doc/DatabaseERD/README.md) · [Database Tech Stack](./doc/TechStack/Database.md) |
| **Frontend** | React `19` + React Router `8` (เวอร์ชันที่เหลือดู [`frontend/package.json`](./frontend/package.json) และ [`frontend/Dockerfile`](./frontend/Dockerfile)) | [`frontend/README.md`](./frontend/README.md) · [Frontend Tech Stack](./doc/TechStack/Frontend.md) |
| **Quality gates** | Backend และ Frontend ต้องผ่าน coverage `100%`, lint และ mutation score `>= 90%` ตรวจ Go เพิ่มด้วย race detector และ govulncheck | [สคริปต์ตรวจสอบ](scripts/verify.sh) · [CI](.github/workflows/ci.yml) |
| **Load & Resource Benchmark** | จำลอง One-Box EC2 `t3.medium` (`1.0` vCPU + `512 MiB` RAM/container, no swap): Go API **567.1 RPS** (`p95 3.9 ms`, `0.00%` err — **47.3×** vs Django V2 `12.0 RPS`), CSV/XLSX upload storm `OOMKilled=false` (`RAM <= 133.0 MiB`), Go API image `53.7 MB` content / `231 MB` disk | [`BENCHMARK.md`](./BENCHMARK.md) · [`docker-compose.bench.yml`](./docker-compose.bench.yml) |

---

[การตั้งค่า CI/CD และขั้นตอน Deploy](doc/TechStack/CICD.md)

## สถานะการพัฒนา

- **Phase 1–4 (Implemented & Verified):**
  - Single-Binary Entrypoint ([`cmd/agriscan`](./backend/cmd/agriscan/README.md))
  - Core Platform, Security Middleware & `HMACSigner` ([`internal/platform`](./backend/internal/platform/README.md))
  - Action + DataScope RBAC ([`internal/rbac`](./backend/internal/rbac/README.md))
  - Auth & Invite-Only Google OIDC ([`internal/auth`](./backend/internal/auth/README.md))
  - บัญชีของตนและการจัดการผู้ใช้โดย Administrator ([`internal/users`](./backend/internal/users/README.md))
  - Activity log และเหตุการณ์เข้าสู่ระบบ ([`internal/audit`](./backend/internal/audit/README.md))
  - เอกสาร API แบบ OpenAPI 3.1 สองภาษา ([`internal/apidoc`](./backend/internal/apidoc/README.md))
  - Samples List/Detail & 41-Toxin Catalog ([`internal/samples`](./backend/internal/samples/README.md))
  - Streaming CSV/XLSX Import & Templates ([`internal/ingestion`](./backend/internal/ingestion/README.md))
  - Streaming Bulk/Filter CSV/XLSX Export & Audit Log ([`internal/export`](./backend/internal/export/README.md))
  - Internal Dashboard Analytics ([`internal/dashboard`](./backend/internal/dashboard/README.md))
  - NASA POWER Hourly Weather Client & DB Cache ([`internal/weather`](./backend/internal/weather/README.md))
  - Canonical 77-Province Catalog ([`internal/locations`](./backend/internal/locations/README.md))
  - ส่งอีเมลผ่าน SMTP สำหรับลิงก์ตั้งรหัสผ่านใหม่ ([`internal/mail`](./backend/internal/mail/README.md))
  - ย้ายข้อมูลจากสำเนาฐานเดิมด้วย `agriscan import-legacy` ([`internal/legacydata`](./backend/internal/legacydata/))
- **Frontend (Implemented & Verified):** Single App Shell & Router ([`src/app`](./frontend/src/app/README.md)), Memory-Only Auth & Sign-In Modal ([`src/features/auth`](./frontend/src/features/auth/README.md)), Bilingual TH/EN Homepage ([`src/features/homepage`](./frontend/src/features/homepage/README.md)), Scoped Samples List/Detail/Filters ([`src/features/samples`](./frontend/src/features/samples/README.md)) และ Shared API/i18n/UI ([`src/shared`](./frontend/src/shared/README.md)) Internal Dashboard (`/dashboard`, [`src/features/dashboard`](./frontend/src/features/dashboard/README.md)), Export (`/samples/export`) และ Import (`/samples/import`) เป็น pop-up บนหน้า Samples, ตัวสลับบัญชี dev ([`src/features/dev-accounts`](./frontend/src/features/dev-accounts/README.md)) พร้อม Hardened Caddyfile ผู้ที่ไม่ได้เข้าสู่ระบบเห็น Public Dashboard ที่ `/dashboard` ซึ่งอ่านชุดข้อมูลจาก `VITE_SNAPSHOT_URL`
- **Backup (Implemented):** `internal/backup` ตั้ง On-Demand Backup หลัง Import และสคริปต์ host `infra/aws/backup-db` กับ systemd timer รายวัน/รายสัปดาห์ ([README](./backend/internal/backup/README.md))
- **Public Snapshot v2 (โค้ดพร้อม ยังไม่ยืนยันการ deploy):** `agriscan snapshot publish` สร้างชุดข้อมูลด้วย [`internal/snapshot`](./backend/internal/snapshot/README.md) (ยอดสรุปทุกขนาดกลุ่ม ไม่ปกปิดกลุ่มเล็ก ตามมติ 27 ธันวาคม 2026) และสคริปต์ host [`publish-snapshot`](./infra/aws/publish-snapshot) อัปโหลดขึ้น S3
- **ตัวกรองซ้ำได้ (19 ธ.ค. 2026):** `region`/`province`/`sub_type` ส่งซ้ำได้ (OR ในฟิลด์, AND ข้ามฟิลด์, AND กับ data scope) จำกัดด้วย `SAMPLES_MAX_FILTER_VALUES` (ค่าเริ่มต้น `20`, `1`–`1000`) และช่วงสภาพอากาศจำกัดด้วย `WEATHER_MAX_WINDOW_DAYS` (ค่าเริ่มต้น `30`, `1`–`366`) ตั้งผ่าน environment ของ API (ดู [`cmd/agriscan`](./backend/cmd/agriscan/README.md#environment-variables))

> เอกสารเพิ่มเติม: [ดัชนีเอกสาร](./doc/README.md) · [Testing & QA](./doc/Testing/README.md) · [Security](./doc/Security/README.md) · [Business Workflow](./doc/BusinessWorkflow/README.md) · [Data Dictionary](./doc/DatabaseERD/DataDictionary.md)

---

## เริ่มต้นใช้งานตามบทบาท

### สำหรับผู้ตรวจสเปกและทีม QA (Product & Verification)
- **ภาพรวมและเงื่อนไขรับงาน (Q1–Q7):** [บันทึกส่งต่อ (Agent Handoff)](./doc/agent.md) · [User Stories (12 Stories)](./doc/UserStory/USER_STORIES.md)
- **สัญญาข้อมูลและสิทธิ์:** [API Contract & File Spec](./doc/APIContract/README.md) · [Permission Matrix](./doc/PermissionMatrix/README.md)
- **สถานะ Hardening & Security Gates:** [Testing & Quality Gates](./doc/Testing/README.md) · [Security](./doc/Security/README.md)
- **Load & Resource-Cap Benchmark:** [`BENCHMARK.md`](./BENCHMARK.md) · [`docker-compose.bench.yml`](./docker-compose.bench.yml) · [`scripts/bench/`](./scripts/bench/)

### สำหรับนักพัฒนา (Golden Path Quick Start)

1. คัดลอกไฟล์ environment และตั้งค่า `JWT_SECRET` (อย่างน้อย `32` ตัวอักษร):

   ```bash
   cp .env.example .env
   ```

2. รันฐานข้อมูล PostgreSQL 16, API และหน้าเว็บ (อ้างอิง [docker-compose.yml](./docker-compose.yml) และ [.env.example](./.env.example)):

   ```bash
   docker compose up -d --build db api frontend
   ```

3. รัน SQL migrations (`00001`–`00010`) ด้วย `goose`:

   ```bash
   set -a && source .env && set +a
   goose -dir backend/db/migrations postgres "$DATABASE_URL" up
   ```

4. ตรวจสอบสุขภาพระบบ API:

   ```bash
   curl -i http://127.0.0.1:${API_PORT:-8082}/health
   ```

5. <a id="frontend-dev-server"></a>*(ทางเลือก)* รัน Frontend dev server (HMR และตัวสลับบัญชี dev) แทน container `frontend` ที่ใช้พอร์ต `5173` อยู่:

   ```bash
   docker compose stop frontend
   cd frontend && bun install --frozen-lockfile && bun run dev
   ```

   กลับไปใช้ production build ด้วย `docker compose start frontend` หลังหยุด dev server

6. สร้าง Administrator คนแรก (ระบบเป็นแบบเชิญเท่านั้น ไม่มีการสมัครเอง) คำสั่งพิมพ์รหัสผ่านชั่วคราวครั้งเดียว และปฏิเสธเมื่อมี Administrator ที่เข้าใช้งานจริงแล้ว:

   ```bash
   docker compose exec -T api agriscan create-admin -email admin@lab.example -name "Lab Admin"
   ```

   บนเครื่อง EC2:

   ```bash
   sudo sh -c 'cd /opt/agriscan && docker compose --env-file .env.ec2 -f docker-compose.ec2.yml \
     exec -T api agriscan create-admin -email admin@lab.example -name "Lab Admin"'
   ```

   หากรหัสหายหรือหมดอายุ ให้รันคำสั่งเดิมอีกครั้ง หากพิมพ์อีเมลผิด ให้รันด้วยอีเมลที่ถูก (บัญชีค้างเดิมถูกปิด และกลับไปใช้อีเมลเดิมได้) ทำได้จนกว่า Administrator จะตั้งรหัสของตนเองหรือผูก Google ([รายละเอียด](./backend/cmd/agriscan/README.md))

   จากนั้นเข้าสู่ระบบ ตั้งรหัสของตนเอง แล้วสร้างบัญชีอื่นจากหน้า Users

#### บัญชีและข้อมูลจำลองสำหรับ dev

ตั้ง `VITE_DEV_ACCOUNTS=true` ใน `.env` ก่อน (ค่าเริ่มต้นใน `.env.example` คือ `false`) แล้วหลังรัน migration ให้รัน [seed-dev.sh](./scripts/seed-dev.sh) เพื่อเพิ่มข้อมูลใน PostgreSQL ของ Docker Compose บนเครื่อง

```bash
./scripts/seed-dev.sh
```

| อีเมล | สิทธิ์และตัวอย่างที่สร้าง |
|---|---|
| `dev-admin@agriscan.invalid` | Administrator (`administrator`) เห็นตัวอย่างจำลองทั้ง 33 รายการ |
| `dev-researcher-a@agriscan.invalid` | Researcher (`researcher`) เห็นทั้ง 33 รายการ เป็นผู้บันทึก 26 รายการ (`DEV-MOCK-A-001`–`025` และ `DEV-MOCK-A-026+QA`) |
| `dev-researcher-b@agriscan.invalid` | Researcher (`researcher`) เห็นทั้ง 33 รายการ เป็นผู้บันทึก 4 รายการ (`DEV-MOCK-B-001`–`004`) |
| `dev-head-researcher@agriscan.invalid` | Head researcher (`head_researcher`, หัวหน้านักวิจัย) เห็นและแก้ผลได้ทั้ง 33 รายการ ไม่มีตัวอย่างที่ตนบันทึก |
| `dev-research-assistant@agriscan.invalid` | Research assistant (`research_assistant`, ผู้ช่วยวิจัย) เห็นและส่งออกได้ทั้ง 33 รายการ แก้ไขและนำเข้าผลได้เฉพาะ 3 รายการที่ตนบันทึก (`DEV-MOCK-C-001`–`003`) |
| `dev-user@agriscan.invalid` | General user (`user`, ผู้ใช้ทั่วไป) ใช้หน้าแรก คู่มือ Public Dashboard และบัญชีของตน ไม่มีสิทธิ์งาน Sample |

บัญชีใหม่ที่สคริปต์สร้างใช้รหัสผ่าน `AgriScan-dev-only-2026!` สำหรับทดสอบบนเครื่อง เปิด `DEV-MOCK-A-026+QA` เพื่อดูผล `0.00001`, `0` และ `<LOD` ในตัวอย่างเดียว สคริปต์ทำงานใน transaction และข้ามบัญชีหรือตัวอย่างที่มีรหัสเดิมเมื่อรันซ้ำ

เมื่อ `VITE_DEV_ACCOUNTS=true` บน dev server (`bun run dev`) จะมีปุ่ม `View as …` (ภาษาไทยเป็น `มุมมอง: …`) ที่ header ใช้สลับบัญชี dev ทั้ง 6 บัญชีและ Guest ได้ทันทีโดยไม่ต้องกรอกอีเมลหรือรหัสผ่าน ตัวสลับนี้อยู่ในโมดูล [`features/dev-accounts`](./frontend/src/features/dev-accounts/README.md) และไม่ถูก build ลง production จึงไม่ขึ้นใน container `frontend`

### สำหรับผู้ร่วมพัฒนาและตรวจสอบสถาปัตยกรรม (Contributors)
- **กติกาวิศวกรรมของโปรเจกต์:** [Root AGENTS.md](./AGENTS.md) · [Backend AGENTS.md](./backend/AGENTS.md) · [Frontend AGENTS.md](./frontend/AGENTS.md)
- **สถาปัตยกรรมและลำดับการทำงาน:** [System Architecture & ADRs](./doc/ArchitectureDiagram/README.md) · [Sequence Diagrams](./doc/SequenceDiagram/README.md) · [Infrastructure Tech Stack](./doc/TechStack/Infrastructure.md)

### ตรวจโค้ดและแผนหลัง commit

รันคำสั่งนี้ใน worktree ที่ต้องการเปิด hook ใช้ Git และ Python 3 สำหรับการตรวจในเครื่อง

```bash
git config --local extensions.worktreeConfig true
git config --worktree core.hooksPath .githooks
```

เมื่อ commit สำเร็จ [post-commit](./.githooks/post-commit) จะตรวจ whitespace ของ diff และลิงก์ไปไฟล์ที่อ้างใน `doc/plans/` จาก commit นั้นโดยตรง เปิดรายงานได้ที่ `$(git rev-parse --absolute-git-dir)/commit-audits/` โดย `commit.txt` มี SHA, เวลา commit พร้อมเขตเวลา และหัวข้อ ส่วน `local-checks` สรุปผลและ `plan-links.txt` ระบุบรรทัดของลิงก์ที่ตรวจพบปัญหา

ใช้ [audit-commit.sh](./scripts/audit-commit.sh) พร้อม `--review` เมื่อต้องการให้ Codex CLI ทำ Code Review, ตรวจความสอดคล้องของแผน และทำ Ponytail Audit พร้อมแก้ใน clone ชั่วคราว คำสั่งนี้ใช้ Codex CLI ที่เข้าสู่ระบบและส่งโค้ดที่ตรวจให้ Codex ประมวลผล ผลการตรวจและการแก้อยู่ใน `report.md` และ `fixes.patch` ของรอบนั้น

```bash
./scripts/audit-commit.sh --review HEAD
git apply --check /path/to/fixes.patch
git apply /path/to/fixes.patch
```

ใช้สองคำสั่ง `git apply` เมื่อแพตช์มีการแก้ไขและตรวจเนื้อหาแล้ว ปิด hook ใน worktree นี้ด้วย `git config --worktree --unset core.hooksPath`

---

## เอกสารรายโมดูลในโค้ด (`backend/`)

| แพ็กเกจ | ขอบเขตหน้าที่ |
|---|---|
| [`cmd/agriscan`](./backend/cmd/agriscan/README.md) | CLI entrypoint (`serve` / `healthcheck` / `snapshot` / `create-admin` / `import-legacy`), wiring routes, timeouts, rate limiters, Docker runtime |
| [`internal/platform`](./backend/internal/platform/README.md) | RFC 9457 `WriteProblem`, `SecurityHeaders`, `OriginVerify`, `IPRateLimiter`, `HMACSigner` |
| [`internal/rbac`](./backend/internal/rbac/README.md) | Policy Table 5 บทบาทบัญชี + `guest` × 14 Actions, `ScopeFilter`, Middleware `Require(action)` |
| [`internal/auth`](./backend/internal/auth/README.md) | Argon2id login, `ag_refresh`, session ต่ออุปกรณ์ (`user_sessions`), Bearer middleware, Google OIDC |
| [`internal/mail`](./backend/internal/mail/README.md) | ส่งอีเมลผ่าน SMTP สำหรับลิงก์ตั้งรหัสผ่านใหม่ |
| [`internal/legacydata`](./backend/internal/legacydata/) | ย้ายตัวอย่าง ผลตรวจ และขั้นตอนจากสำเนาฐานเดิม (`agriscan import-legacy`) |
| [`internal/users`](./backend/internal/users/README.md) | จัดการบัญชีโดย Administrator (`user:manage`), รหัสผ่านชั่วคราว, Administrator คนแรก, `audit_logs` |
| [`internal/audit`](./backend/internal/audit/README.md) | Activity log: catalog ของ action, ตัวเขียน `audit_logs` ตัวเดียว, `GET /api/v1/audit-logs` (`audit:view`) |
| [`internal/apidoc`](./backend/internal/apidoc/README.md) | `GET /api/v1/openapi.json` (OpenAPI 3.1) สำหรับผู้ใช้ที่เข้าสู่ระบบ |
| [`internal/samples`](./backend/internal/samples/README.md) | Sample list/detail (`lab_all_samples` ทั้ง 4 บทบาทแล็บ; โค้ดคงตัวกรอง `recorded_by_id` เมื่อ policy เป็น `own_samples`), single-pass lateral counts, 41 toxins |
| [`internal/ingestion`](./backend/internal/ingestion/README.md) | Templates CSV/XLSX, Stateless Preview, Signed Token, Streaming Parser, Exact Decimal & `<LOD` |
| [`internal/export`](./backend/internal/export/README.md) | Streaming Bulk/Filter CSV (UTF-8 BOM) & XLSX, `REPEATABLE READ` snapshot, Exact Decimal/`<LOD` & `audit_logs` |
| [`internal/dashboard`](./backend/internal/dashboard/README.md) | Internal Dashboard (`schema_version: 2`), Scoped `filter_options`, KPIs, Regional/Commodity/Toxin/Heatmap & Co-Contamination |
| [`internal/weather`](./backend/internal/weather/README.md) | NASA POWER Hourly API Client, พิกัดจังหวัดจาก `locations`, `external_weather_cache` (`fresh \| stale \| unavailable`) |
| [`internal/locations`](./backend/internal/locations/README.md) | Catalog 77 จังหวัด (ชื่ออังกฤษ/ไทย, 6 ภูมิภาค, พิกัด, อำเภอแนะนำ), `Lookup`, `Validate` ที่ฟอร์มและ Import ใช้ร่วมกัน |

---

## เอกสารรายโมดูลในโค้ด (`frontend/`)

| โมดูล | ขอบเขตหน้าที่ |
|---|---|
| [`frontend/README.md`](./frontend/README.md) | สถาปัตยกรรม `app → features → shared`, Tech Stack, Quality Gates และ Caddyfile / Docker hardening |
| [`src/app`](./frontend/src/app/README.md) | Single App Shell & Router (`AppRoutes`, `AppLayout`, `AppHeader`, `AppFooter`) และ `useTheme` (`.app-dark`) |
| [`src/features/auth`](./frontend/src/features/auth/README.md) | Memory-only `AuthProvider` (`forgetSession`, `O(1)` `can()`), `parseAuthSession` และ `SignInDialog` (Email/Password + Google OIDC) |
| [`src/features/homepage`](./frontend/src/features/homepage/README.md) | หน้าแรก TH/EN (`HomePage`, `HeroBanner`, `Highlights`, `Stories`, `PartnerNetwork`), `HomePage.css` และสินทรัพย์ `.webp` |
| [`src/features/samples`](./frontend/src/features/samples/README.md) | รายการ/รายละเอียด Sample (`/samples`, `/samples/detail`), `SamplesBoundary`, ตัวกรอง URL-synced, exact decimal & `<LOD` |
| [`src/features/dashboard`](./frontend/src/features/dashboard/README.md) | Internal Dashboard `/dashboard` (legacy layout, แผนที่ความเสี่ยง, heatmap, co-contamination, สภาพอากาศ) และ Public Dashboard ที่ `/dashboard` (Guest และบัญชีที่ไม่มีสิทธิ์ internal อ่าน Snapshot v2 จาก `VITE_SNAPSHOT_URL`) |
| [`src/features/dev-accounts`](./frontend/src/features/dev-accounts/README.md) | ตัวสลับบัญชี dev (`VITE_DEV_ACCOUNTS=true`, เฉพาะ dev server) |
| [`src/shared`](./frontend/src/shared/README.md) | Typed `apiRequest` + RFC 9457 `ApiError`, `LocaleProvider` / `appCopy`, `LanguageSwitch` และโลโก้ `.webp` |

---

## Engineering & Quality Gates

คำสั่งเดียวที่ทั้งนักพัฒนา, agent และ [CI](./.github/workflows/ci.yml) ใช้ร่วมกัน ([verify.sh](./scripts/verify.sh)):

```bash
scripts/verify.sh                  # backend + frontend
scripts/verify.sh backend          # 1:1 pairing, gofmt, go test -race (100.0%), golangci-lint, govulncheck
scripts/verify.sh frontend         # 1:1 pairing, typecheck, lint, vitest (100.0% per file), build
scripts/verify.sh backend --full   # + mutation testing (gremlins / Stryker >= 90%)
# รายละเอียดทุกโหมดและแผนที่เทส: doc/Testing/README.md
```

### Load & Resource-Cap Benchmark (One-Box EC2 `t3.medium`)

ชุดทดสอบจำลองขีดจำกัด `1.0` vCPU + `512 MiB` RAM (ปิด swap) ต่อ container ด้วย `k6` และ [`scripts/bench/`](./scripts/bench/) (ดูคำสั่งทำซ้ำครบทุกขั้นตอนใน [`BENCHMARK.md`](./BENCHMARK.md#6-reproducing-these-benchmarks)):

```bash
docker compose -p agriscan-bench -f docker-compose.bench.yml up -d --build --wait
```
