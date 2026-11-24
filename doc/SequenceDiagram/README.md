# Sequence Diagrams และแผนลดความซับซ้อนจากระบบเดิม (AgriScan Pro รุ่น Rewrite)

แผนภาพลำดับการทำงานทั้ง 5 เส้นทางหลักของรุ่น MVP ออกแบบตามโครงสร้าง Clean Layered **`View (React) → Handler + RBAC (net/http) → Service → Repository (pgx) → PostgreSQL / External API`** โดยตัดชิ้นส่วนเกินจำเป็นออกทั้งหมด (Stateless Preview, Sync Commit, `token_version`, Embedded 41 Toxins, 2 Containers บน EC2) เปิดภาพในแต่ละหัวข้อได้ทันที หรือเปิดต้นฉบับ 5 หน้าใน diagrams.net เพื่อแก้ไข [ต้นฉบับแผนภาพ](./AgriScan-Sequence-Diagrams.drawio) · [API Contract](../APIContract/README.md) · [Architecture Diagram](../ArchitectureDiagram/README.md) · [บันทึกส่งต่อ](../agent.md)

---

## 1. สิ่งที่ลดความซับซ้อนจาก Platform เดิม (Legacy → Rewrite MVP)

| เส้นทางงาน | ระบบเดิม | รุ่น Rewrite MVP (Lean) |
|---|---|---|
| **Import Sample & ผลตรวจ** | 10 endpoints แตก 3 pipeline, Browser แปลง `.xlsx → .csv` (`ExcelJS`/`PapaParse`), อัปโหลด S3 presigned URL แล้วลบไฟล์ทิ้ง | **3 Endpoints (0 ตาราง staging):** `import-templates` → `POST /imports/preview` (Stateless ตรวจซ้ำ) → `POST /imports` (Sync Commit + ตรวจ `own/lab` + คืน `failed_rows[]` + ปลุก On-Demand DB Backup `+5m`) |
| **Export Sample** | สร้างไฟล์ใน Browser ขาดผลสารพิษ/ฟิลด์/BOM/RBAC/Audit | **1 Streaming Endpoint (`GET /api/v1/samples/export`):** รองรับ Bulk & Filter, สตรีม CSV UTF-8 BOM / XLSX แสดง `"<LOD"` และเขียน `audit_logs` |
| **Dashboard & NASA POWER** | 6 endpoints ทับซ้อน + EU Threshold (`positive_pct` ผิด) + LLM | **2 Parallel Endpoints:** `GET /api/v1/dashboard` (`Positive > 0` ไม่มีเกณฑ์ EU) ยิงขนานกับ `GET /api/v1/dashboard/weather` (DB Cache + Stale Fallback) |
| **Public Snapshot** | Suppression มีจุด fallback หลุด `count >= 1` และปิดเป็น default | ใช้ SQL aggregation ชุดเดียวกับภายในเปิด `enforcePrivacy=true` (suppression ≥ 5 ห้าม fallback), ใช้เฉพาะแคช NASA, อัปโหลด version-first ก่อน `manifest.json` (`schema_version: 2`) |
| **Auth & RBAC** | 6 Role weight ตายตัว + 2 ตาราง SimpleJWT + FE เดาสิทธิ์เอง | **6 Auth Endpoints + `users.token_version`:** ล็อกอิน Email/Google OIDC → Go RBAC Policy Map คืน `permissions[]` ให้ FE ใช้ `can(action)` โดยไม่ต้องมีตาราง `refresh_tokens` |

---

## 2. Sequence 1: Stateless Preview, Sync Import & On-Demand Backup (+5m)

ใน `create` เซิร์ฟเวอร์ตรวจไฟล์เดิมกับ `preview_token` และ `confirmed_duplicate_ids` เฉพาะรหัสที่ยืนยันจึงเขียนทับได้หลังตรวจสิทธิ์ใน transaction ของแถว หากเพิ่งชนให้คืน `DUPLICATE_REQUIRES_CONFIRMATION` แล้วบันทึกแถวอื่นต่อ `update` ตรวจสิทธิ์ผลรายแถวและคงเจ้าของกับเวลารับเดิม เมื่องานเขียนสำเร็จให้ตั้ง timer สำรอง 5 นาทีซึ่งเลื่อนได้ถึง 15 นาทีหลัง commit แรกของชุด [US-IMP-01..03](../UserStory/Import.md) · [สัญญา Import](../APIContract/README.md#import-confirmation) · [จุดกู้คืน](../TechStack/Infrastructure.md#backup-recovery-point)

![ลำดับการนำเข้า Sample แบบ Stateless Preview + Sync Commit และการสำรองฐานข้อมูล +5 นาที](./seq-import-backup.svg)

---

## 3. Sequence 2: Server-Side Streaming Export (Bulk & Filter)

รองรับ [US-EXP-01..02](../UserStory/Export.md) · มติ Q1, Q3, Q4

![ลำดับการส่งออกข้อมูล Sample แบบ Streaming พร้อมตรวจสิทธิ์และ AuditLog](./seq-export.svg)

---

## 4. Sequence 3: Internal Dashboard & Parallel NASA POWER

เริ่มจาก Sample ทั้งหมดในขอบเขตและตัวกรองของบัญชี `total_samples` นับหนึ่งครั้งต่อ Sample ส่วน `positive_samples` ใช้ `EXISTS` ตรวจผล `> 0` ภายใน Sample นั้น กรณีพบสองสารใน Sample แรกและมีแต่ `<LOD` ใน Sample ที่สองต้องได้ 2 ทั้งหมด 1 บวก 50% [US-DASH-01..02](../UserStory/Dashboard.md) · [สูตร KPI](../APIContract/README.md#dashboard-counts)

![ลำดับการโหลด Dashboard ภายในแบบแยกสาย KPI กับสภาพอากาศ NASA POWER](./seq-dashboard-weather.svg)

---

## 5. Sequence 4: Public Dashboard Snapshot v2 & Guest Delivery

สร้าง v2 หลังปกปิดข้อมูลทุก section รวม `filter_options` และป้ายกราฟ ให้ publisher เขียนไฟล์ข้อมูลก่อน manifest บน prefix v2 แล้วตรวจทั้งสองผ่าน CloudFront ก่อนปล่อยตัวอ่านรุ่นใหม่ [US-DASH-04](../UserStory/Dashboard.md#us-dash-04) · [ลำดับการปล่อยและย้อนกลับ](../TechStack/Infrastructure.md#snapshot-cutover)

![ลำดับการเผยแพร่ Public Snapshot v2 และการเปิดดูจาก CloudFront/S3 โดยตรง](./seq-public-snapshot.svg)

---

## 6. Sequence 5: Auth, `token_version` Refresh & Permission UI

บัญชีรหัสผ่านเดิมใช้ email และ Django PBKDF2-SHA256 ในการยืนยันครั้งแรกแล้วอัปเกรดเป็น Argon2id บัญชี Google-only ใช้ OIDC ทั้งสองช่องทางตรวจ `is_active` ก่อนเปิดสิทธิ์ [US-HOME-01..02](../UserStory/Homepage.md) · [แผนย้ายบัญชี](../DatabaseERD/README.md#account-migration)

![ลำดับการเข้าสู่ระบบ การตรวจ token_version และส่งรายการ Action Permission ให้ Frontend](./seq-auth-rbac.svg)

> รายการ API ทั้ง 15 Operations, JSON DTOs, Error Catalog และสเปกคอลัมน์ CSV/XLSX อยู่ใน [APIContract/README.md](../APIContract/README.md)
