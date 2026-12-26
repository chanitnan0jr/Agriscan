# AgriScan Pro (Rewrite MVP) — Agent Operating Rules (`AGENTS.md`)

ไฟล์นี้คือชุดกติกาหลักของโปรเจกต์ **AgriScan Pro (Rewrite MVP)** ที่สรุปจากการตัดสินใจร่วมกับทีมพัฒนา Agent ทุกตัวต้องยึดถืออย่างเคร่งครัดในทุกงาน

---

## 1. สถาปัตยกรรมและโครงสร้างโค้ด (Clean 3-Layer Architecture)

1. **แยก 3 Layer อย่างเด็ดขาดในทุก Feature Package (`backend/internal/<module>/`)**:
   - **`handler.go` (HTTP Controller / Transport Layer เท่านั้น)**:
     - ถือ dependency เฉพาะ `svc *Service` เท่านั้น ห้ามถือ `Store`, `*pgxpool.Pool`, `TokenManager` หรือ External Client โดยตรง
     - ทำหน้าที่เฉพาะ: อ่าน HTTP Request (JSON body, query params, headers, cookies) → เรียก `h.svc.<Method>(r.Context(), ...)` → แปลง Domain Error เป็น HTTP Status + RFC 9457 (`platform.WriteProblem`) → ตั้งค่า Cookie/Header และตอบ JSON (`platform.WriteJSON`)
     - **ห้ามมี Business Logic, SQL Query, การเข้ารหัส/ตรวจรหัสผ่าน หรือการออก Token อยู่ใน `handler.go` เด็ดขาด**
   - **`service.go` (Business Logic Layer)**:
     - รวม Business Rules, Validation, การผูกสิทธิ์ RBAC และ Orchestration ทั้งหมด โดยไม่ผูกกับ `net/http`
   - **`store.go` (Persistence / Repository Layer)**:
     - นิยาม `Store` interface และ `PGStore` implementation ที่คุยกับ PostgreSQL 16 ผ่าน `pgx/v5` (`*pgxpool.Pool`) ด้วย Parameterized SQL และ Transaction ที่ชัดเจน
   - **ไฟล์ Helper เฉพาะทาง**: แยกตามหน้าที่อย่างชัดเจน เช่น `token.go`, `password.go`, `google.go`, `toxins.go`, `parser.go`

2. **ไม่มี Legacy User Migration (Greenfield Authentication)**:
   - ระบบใหม่ **ไม่มีการย้ายรหัสผ่านผู้ใช้เก่าจาก Django**
   - ใช้ **Argon2id** (`$argon2id$v=19$m=65536,t=3,p=4$...`) เท่านั้น **ห้ามใส่โค้ด `pbkdf2_sha256`, `verifyDjangoPBKDF2` หรือ `UpgradePasswordHashCAS`**

3. **Flexible & Extensible Code (ยืดหยุ่นต่อการเปลี่ยนแปลงโดยไม่ Over-Engineer)**:
   - **Accept Interfaces, Return Structs**: `Service` ต้องรับ dependency ผ่าน Consumer-Defined Interface ขนาดเล็ก (เช่น `Store`, `GoogleExchanger`, `WeatherClient`, `SnapshotPublisher`) เพื่อให้เปลี่ยน implementation หรือขยายฟีเจอร์ได้โดยไม่ต้องรื้อ `service.go` หรือ `handler.go`
   - **Data-Driven / Catalog-Driven Rules**: กติกาโดเมนที่อาจเพิ่มหรือเปลี่ยนในอนาคตต้องรวมศูนย์เป็นตาราง/Catalog เดียว ห้ามกระจาย `if/else` หรือ `switch` ซ้ำหลายไฟล์ เช่น:
     - ตารางสิทธิ์ `Role × Action → Data Scope` ใน `internal/rbac` (พร้อมขยาย `Custom Role` หรือ Action ใหม่ได้ในจุดเดียว)
     - ตารางสารพิษ 41 ชนิด + LC-MS/MS Header Aliases ใน Catalog เดียวที่ใช้ร่วมกันทั้ง Import, Export และ Dashboard
   - **Config & Constructor Injection**: ค่าที่เปลี่ยนตามสภาพแวดล้อม (Timeouts, Limits, Endpoints, Secrets, Flags) ต้องฉีดผ่าน Config struct หรือ Constructor เสมอ ห้าม hardcode ตายตัวใน logic ภายในฟังก์ชัน
   - **Loose Coupling ระหว่าง Feature Packages**: แต่ละโมดูลใน `backend/internal/<module>/` ต้องมีขอบเขตชัดเจน สื่อสารผ่าน Domain Contract/Interface ไม่ผูกมัดโครงสร้างภายในข้ามโมดูล

4. **ปรัชญา `/ponytail` (Stdlib-First & Zero Bloat)**:
   - ใช้ Go 1.27 Standard Library ก่อนเสมอ (`net/http` `ServeMux` routing, `crypto/hmac` + `crypto/sha256` + `encoding/base64` สำหรับ HMAC tokens แทน external JWT library, `log/slog`, `context`)
   - ใช้ External Library เฉพาะที่จำเป็นจริงตามสเปก: `pgx/v5`, `golang.org/x/crypto` (Argon2id), `golang.org/x/time/rate`, `excelize/v2` (XLSX streaming), `aws-sdk-go-v2` (S3)
   - ยืดหยุ่นด้วย Interface และ Data Table ที่ใช้งานจริง แต่ห้ามเขียน Dead Code หรือ Unreachable Error Branch (เช่น `crypto/rand.Read` ใน Go 1.27 ไม่คืน error ให้ใช้ `_, _ = rand.Read(...)`)

5. **Flat Control Flow, Tidiness & Hot-Path Performance** ([รายละเอียดเต็ม](./.agents/rules/code-quality-and-performance.md)):
   - ใช้ early return / guard clauses คุมความลึก nesting (`<= 3`, ห้ามซ้อนลึก `>= 6` หรือ nested ternary) และแยกฟังก์ชันยาว (> ~50 บรรทัด) เป็น private helpers **ในไฟล์เจ้าของเดิม** เพื่อรักษา `1:1` test pairing
   - หลีกเลี่ยง allocation ที่ไม่จำเป็นบน hot path (Go: struct map keys, stack accumulators, hoist static tables, zero-alloc `switch`, cache `time.Parse`; Frontend: แยก feature CSS จาก `index.css`, hoist static arrays/maps, คำนวณเฉพาะเมื่อเปิดใช้งาน, `O(1)` `Set` lookup, `.webp` + `decoding="async"`, ลบ dead classes ทันที)

---

## 2. มาตรฐานการเขียน Test (1:1 Test Files · 100% Coverage · No Lazy Testing)

1. **แยกไฟล์ Test แบบ 1:1 (`<file>.go` ↔ `<file>_test.go`)**:
   - **ห้ามรวมเทสทั้งหมดของ Package ไว้ในไฟล์ `<package>_test.go` ไฟล์เดียวเด็ดขาด**
   - ทุกไฟล์ `<file>.go` ต้องมีไฟล์ `<file>_test.go` คู่กันเสมอ เช่น:
     - `handler.go` ↔ `handler_test.go`
     - `service.go` ↔ `service_test.go`
     - `store.go` ↔ `store_test.go`
     - `token.go` ↔ `token_test.go`
     - `password.go` ↔ `password_test.go`
     - `google.go` ↔ `google_test.go`

2. **Statement Coverage ต้องครบ 100.0% ทุก Package และทุกฟังก์ชัน**:
   - ก่อนจบทุกงานต้องรัน [`scripts/verify.sh`](./scripts/verify.sh) `[backend|frontend] [--full]` ให้ขึ้น `PASS` (ตั้ง PATH/`.env` ให้เอง; ตรวจ 1:1 pairing, gofmt, `go test -race` coverage **100.0%**, `golangci-lint` **0 issues**, `govulncheck`, และฝั่ง frontend typecheck/lint/test/build; `--full` เพิ่ม mutation testing) — CI ([ci.yml](./.github/workflows/ci.yml)) รันสคริปต์เดียวกันโดยไม่มี `--full` ส่วน `--full` รันรายสัปดาห์และสั่งเองได้ใน [mutation.yml](./.github/workflows/mutation.yml)

3. **ห้าม Lazy Testing เด็ดขาด**:
   - ห้ามเขียนเทสแค่ให้บรรทัดโค้ดถูกรันผ่านๆ โดยไม่ตรวจผลลัพธ์ (assertion) ที่แท้จริง
   - **`store_test.go` ต้องทดสอบกับ PostgreSQL 16 จริง** (ห้ามใช้ Fake/Mock DB ใน `store_test.go` เพื่อปั่น coverage) และต้องครอบคลุมทั้ง Happy Path, `ErrNoRows`, Constraint Violations, Invalid Input/UTF-8, Transaction Rollback และ Commit Failure
   - ใน `service_test.go` และ `handler_test.go` ต้องทดสอบครบทุก Error Branch, Boundary Case, Permission/Scope Denial (`401`/`403`) และ Malformed Payload (`400`/`422`)

---

## 3. กติกาโดเมนและข้อมูล (Domain Invariants จาก `doc/`)

- **RBAC & Data Scope (`internal/rbac`)**:
  - 5 Roles ของบัญชี (`administrator`, `head_researcher`, `researcher`, `research_assistant`, `user`) และ `guest` ที่ยังไม่เข้าสู่ระบบ × 13 Actions
  - บัญชีห้องปฏิบัติการทั้ง 4 (ทุก Role ยกเว้น `user`) เห็น Samples List/Detail, Export และ Internal Dashboard ของทั้งแล็บ (`lab_all_samples`)
  - `research_assistant` ถูกจำกัดด้วย `own_samples` (`recorded_by_id = actor.UserID`) ใน 2 งาน: Edit และ Import Overwrite/Update
  - `administrator` เท่านั้นที่ลบตัวอย่าง อนุมัติขั้นตอน จัดการบัญชี และดู Audit ได้
- **ความแม่นยำตัวเลขและ `<LOD`**:
  - ห้ามแปลงความเข้มข้นสารพิษผ่าน `float64` ระหว่างอ่าน/เขียนไฟล์ (ต้องรักษาค่าทศนิยมแม่นยำ เช่น `0.00001` µg/kg)
  - ช่องสารพิษว่าง, `LOD`, `<LOD`, `ND`, `BDL`, `<x` → `concentration_ug_kg = 0, is_below_lod = true`
  - เลข `0` หรือ `0.0` ที่กรอกมาตรงๆ → `concentration_ug_kg = 0, is_below_lod = false`
  - เวลา Export ต้องแสดงแถวที่ `is_below_lod = true` เป็นข้อความ `"<LOD"`
  - ห้ามเติม `collection_date` อัตโนมัติจากวันที่นำเข้าหรือรหัสตัวอย่าง และห้ามรับ `sample_id` ที่ขึ้นต้นด้วย `TEST-` (case-insensitive)
- **Dashboard & Public Snapshot v2**:
  - นับ `Positive Samples` ด้วย `EXISTS (... concentration_ug_kg > 0 AND is_below_lod = FALSE)` และตัดเกณฑ์ EU ออกจาก MVP ทั้งหมด
  - Public Snapshot v2 ต้องปกปิดกลุ่มที่มี `sample_count < 5` (รวม Complementary Suppression เมื่อมีเพียง 1 กลุ่มที่ถูกซ่อน)

---

## 4. สภาพแวดล้อม, Docker และการสื่อสาร

- **Port Mapping บนเครื่อง Host (`.env`)**:
  - ใช้ `DB_PORT=5436`, `API_PORT=8082`, `FRONTEND_PORT=5173` เพื่อไม่ชนกับ Container ของโปรเจกต์อื่นบนเครื่อง (`5432`, `5433`, `8080`) **ห้ามหยุดหรือแก้ไข Container ของโปรเจกต์อื่นเด็ดขาด**
- **Container Hardening**:
  - ทุกบริการใน `docker-compose.yml` ต้องรันแบบ non-root (`uid 10001`), `no-new-privileges:true`, `cap_drop: [ALL]` และ `read_only: true` บน `api` และ `frontend`
- **Git & การตอบกลับ**:
  - **ห้ามรัน `git push` เด็ดขาด**
  - ตอบกลับเป็น **ภาษาไทย** กระชับ ตรงประเด็น (สไตล์ `/ponytail`) พร้อมแนบลิงก์ไฟล์แบบคลิกได้ (`[filename](file:///abs/path#L1-L10)`) เสมอ


---

## 5. Frontend — การวางไฟล์และ Shared UI

กติกาสำหรับงานใน `frontend/` อยู่ใน [Frontend AGENTS.md](./frontend/AGENTS.md) วางไฟล์ตาม feature ใช้ `src/shared/ui/` สำหรับ UI ที่ใช้ร่วมกัน และตรวจด้วย `bun run build` กับ `bun run lint` จาก `frontend/` ก่อนส่งงาน
