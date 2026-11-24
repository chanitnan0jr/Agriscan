# System Architecture ของ AgriScan Pro รุ่น Rewrite (MVP)

เอกสารนี้สรุปสถาปัตยกรรมระบบฉบับกระชับ (**Lean Modular Monolith · 2 Containers บน EC2 · 6 ตาราง PostgreSQL**) สอดคล้องกับมติ Q1–Q7, Permission Matrix และเอกสาร Tech Stack ทั้ง 4 ด้าน เปิดภาพในแต่ละหัวข้อได้ทันที หรือเปิดต้นฉบับสองหน้าใน diagrams.net เพื่อแก้ไข [ต้นฉบับแผนภาพ](./AgriScan-System-Architecture.drawio) · [บันทึกส่งต่อ](../agent.md) · [Tech Stack](../TechStack/Backend.md) · [CLI Entrypoint](../../backend/cmd/agriscan/README.md) · [Code Review & Hardening](../CODE_REVIEW.md)

---

## 1. Architectural Drivers (Functional & Non-Functional)

- **Import → Export (Q1, Q2, Q4)** Preview ลงลายเซ็นผูกกับผู้ใช้ ไฟล์ และชุดรหัสซ้ำ Commit ตรวจการยืนยันกับสิทธิ์แก้เดิมรายแถว คงเจ้าของและเวลารับ เก็บทศนิยมตามค่าที่ไฟล์ส่งมา และส่งออกค่าล่าสุดหรือ `"<LOD"` ตาม flag
- **Permission-Based RBAC (Q3):** MVP 3 Role (`Guest`, `Researcher` = `own_samples`, `Administrator` = `lab_all_samples`) แยกสิทธิ์ดูยอดสรุปออกจากสิทธิ์ส่งออกด้วย Go Policy Map (`Action + DataScope`) และพร้อมย้ายขึ้น DB เมื่อสร้าง Custom Role UI
- **Dashboard & Homepage (Q5, Q6, Q7):** หน้าแรกแบบกระชับ, เปิด Public Dashboard (ปกปิดกลุ่ม `< 5`), นับ `Positive Samples` จาก `> 0` ไม่มีตัวชี้วัดเกณฑ์ EU, และรวมกราฟสภาพอากาศ NASA POWER
- **Availability และ Backup** หน้า Guest อ่าน snapshot จาก CloudFront/S3 ได้ระหว่าง EC2 ล่ม พร้อมแสดงอายุข้อมูล EC2 รัน `api` และ `db` ในการออกแบบ MVP หนึ่งฐานข้อมูลแทนหนึ่งแล็บ ใช้ `pg_dump` On-Demand/Daily และ DLM Daily EBS Snapshot จุดกู้คืนขึ้นกับสำเนาที่กู้ได้จริง [แผน Backup](../TechStack/Infrastructure.md#backup-recovery-point)

---

## 2. System & Cloud Architecture

![สถาปัตยกรรมระบบและโครงสร้าง AWS แบบ 2 Containers ของ AgriScan Pro รุ่น Rewrite](./system-architecture.svg)

1. **เส้นทางสาธารณะ (`Guest` — Zero Load บน EC2):** หน้าแรกผ่าน **Main CloudFront → Frontend S3 (OAC)** และ Public Dashboard อ่าน `manifest.json` + `versions/<id>.json` (`schema_version: 2`, ตรวจ Zod + SHA-256) จาก **Snapshot CloudFront → Private Snapshot S3 (OAC)** โดยตรง
2. **เส้นทางงานแล็บภายใน (`Researcher` / `Administrator`):** `/api/v1/*` ผ่าน **Main CloudFront (`CachingDisabled` + `X-Origin-Verify`) → Go API (`cmd/agriscan`) → PostgreSQL 16 (6 ตาราง)** โดย Go middleware ตรวจ `X-Origin-Verify`, จำกัดไฟล์อัปโหลด `20 MB` และเผื่อ multipart metadata ที่ชั้น HTTP, บังคับ RBAC (`own`/`lab`), สตรีม Export และยิง NASA POWER พร้อม Stale Cache Fallback
3. **เส้นทาง Backup, Snapshot และ Recovery:**
   - **On-Demand Backup (+5m):** หลัง Import สำเร็จ Go ใช้ `time.AfterFunc(5m)` + `sync.Mutex` + `pg_advisory_lock` รัน `pg_dump -Fc` (ตรวจด้วย `pg_restore --list`) อัปโหลดขึ้น Private Backup S3
   - **Scheduled Snapshot & Deploy:** GitHub Actions (OIDC) build/push image ขึ้น ECR/GHCR → SSM deploy (`docker pull` + pre-migration `pg_dump` + `goose up`) และ SSM hourly cron เรียก `agriscan snapshot publish`
   - **Host Resilience:** `restart: unless-stopped`, `mem_limit`, log rotation, `systemd` auto-up, AWS DLM Daily EBS Snapshot และ CloudWatch Auto-Recovery / Auto-Reboot + Budgets Alert

---

## 3. Lean Go Modular Monolith (Single Binary)

![โครงสร้างภายในของ Go Single Binary แบบ Stdlib-first](./backend-architecture.svg)

- **HTTP Edge & Middleware (`net/http.ServeMux` Go 1.26 / [`cmd/agriscan`](../../backend/cmd/agriscan/README.md)):** Method + path param routing โดยไม่ต้องลง router framework เพิ่ม, แนบ `RequestID` + `Logger` (`slog`) + `SecurityHeaders` (`nosniff`, `DENY`, `no-referrer`) + `Recover`, ตรวจ `X-Origin-Verify`, จำกัดขนาดคำขอ (`MaxBytesReader`) + proxy-aware `IPRateLimiter` (`trustedProxyHops`), ยืนยัน Access/Refresh token ผ่าน `platform.HMACSigner` + `token_version` cookie (`ag_refresh`), และ **RBAC Policy Map Middleware** ฉีด `DataScope` เข้า `context`
- **โมดูลโดเมนใน `internal/*`:**
  - *Phase 1–2 (Implemented & Verified):* [`internal/platform`](../../backend/internal/platform/README.md), [`internal/rbac`](../../backend/internal/rbac/README.md), [`internal/auth`](../../backend/internal/auth/README.md), [`internal/samples`](../../backend/internal/samples/README.md) (embedded 41 toxins ใน `toxins.go`), [`internal/ingestion`](../../backend/internal/ingestion/README.md) (Templates + Stateless Preview + Sync Commit)
  - *Phase 3–5 (Planned):* `export` (Streaming CSV/XLSX `"<LOD"`), `dashboard/weather` (`Positive > 0` + NASA POWER DB Cache), และ `snapshot/backup` (Suppression >= 5 + Debounced `pg_dump`) — ดูรายละเอียดผลการตรวจสอบได้ที่ [Code Review & Hardening](../CODE_REVIEW.md)
- **Data & Adapters:** `pgx/v5` (`pgxpool`, `CollectRows`, `CopyFrom`) + `goose` คุยกับ **PostgreSQL 16 (6 ตาราง)** โดยตรง, `net/http` (timeout 5–10s) และ `aws-sdk-go-v2/s3`

---

## 4. บันทึกการตัดสินใจสถาปัตยกรรมสำคัญ (ADRs)

| รหัส | การตัดสินใจ | ผลได้และข้อแลกเปลี่ยน |
|---|---|---|
| **ADR-001** | **Go Single Binary (Stdlib-first: `net/http` + `pgx/v5`)** ไม่มี `chi`/`Huma`/`sqlc`/`cmd/worker` แยก | **ได้:** dependency น้อยมาก, compile เร็ว, กิน RAM ~20–50 MB บน single EC2, ไม่มี codegen pipeline ที่ต้องคอยซิงก์ · **แลก:** เขียน DTO/SQL scan มือเล็กน้อย (~15 endpoints) |
| **ADR-002** | **Static Public Snapshot v2 (Private S3 + CloudFront OAC)** สำหรับ `Guest` | Guest เปิด snapshot ที่เผยแพร่แล้วระหว่าง EC2 ล่มได้ ข้อมูลสาธารณะอัปเดตรายชั่วโมงและแสดงเวลาของชุดที่เปิด [การสลับ v1/v2](../TechStack/Infrastructure.md#snapshot-cutover) |
| **ADR-003** | **Stateless Preview และ Sync Commit รายแถว** | Browser ส่งไฟล์เดิมพร้อมการยืนยันชุดรหัสซ้ำ Backend ตรวจ token ก่อนเขียนและใช้ unique constraint จัดการการชนที่เกิดพร้อมกัน แต่ละแถวบันทึก Sample ผลตรวจ และประวัติพร้อมกัน [สัญญา Import](../APIContract/README.md#import-confirmation) |
| **ADR-004** | **2 Containers บน EC2 และ timer สำรองใน process** | ตั้งเวลา 5 นาทีหลัง commit ล่าสุด ครบกำหนดภายใน 15 นาทีจาก commit แรกของชุด หาก timer สูญหายหรือ dump ยังส่งไม่สำเร็จให้กู้จากสำเนาที่ใช้ได้ล่าสุด |
| **ADR-005** | **6-Table Lean Schema** (`users.role` + Go Policy Map, `token_version`, embedded `toxins.go`) | **ได้:** ลดจาก 26 ตารางเดิมเหลือ 6 ตาราง ดูแลง่ายและไม่มี join ซับซ้อน · **แลก:** เมื่อสร้างหน้าจอ Custom Role UI ในอนาคตค่อยย้าย Policy Map ขึ้นตาราง DB |

`lab_all_samples` ใน ADR-005 อ้างอิงแล็บเดียวในฐานนั้น หากหลายแล็บจะใช้ฐานเดียวกันต้องเพิ่มความสัมพันธ์ของบัญชีและ Sample กับแล็บ และกรองแล็บในทุก Action ที่เกี่ยวข้อง การเพิ่ม Role ในแล็บเดิมทำผ่าน Action + DataScope ตาม Permission Matrix
