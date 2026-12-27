# AgriScan Pro — บันทึกส่งต่องาน Rewrite

**ความคืบหน้า 26–27 ธันวาคม 2026** ปรับบทบาทตามมติเจ้าของ 26–27 ธันวาคม 2026 จาก 3 Role เป็น 5 บทบาทบัญชี (`administrator`, `head_researcher`, `researcher`, `research_assistant`, `user`) บวก `guest` ผู้ที่ไม่ได้เข้าสู่ระบบ รวม 13 actions ใน `internal/rbac/policy.go` (ตารางอ้างอิงที่ [Permission Matrix](PermissionMatrix/README.md#matrix)): ทั้ง 4 บทบาทแล็บอ่าน/ส่งออก/ดู Dashboard ภายในได้ `lab_all_samples` นักวิจัยกับหัวหน้านักวิจัยแก้และนำเข้าผลได้ทั้งแล็บ ผู้ช่วยวิจัยแก้/นำเข้าผลได้เฉพาะ `own_samples` ของตน (`403 SCOPE_FORBIDDEN` หรือ `SCOPE_FORBIDDEN` ใน `failed_rows`) และ `user` ได้เฉพาะหน้าแรก คู่มือ Public Dashboard และบัญชีของตน (role ที่ผ่าน guard แต่ไม่มีสิทธิ์ได้ `403 INSUFFICIENT_PERMISSION` โดย Import guard ตอบก่อนอ่าน upload) migration `00009_legacy_roles.sql` ขยาย `users_role_check` เป็น 5 ค่า (migrations อยู่ที่ `00001`–`00009`, บัญชี `researcher` เดิมคงเดิม, ไม่มีสมัครเอง) · Public Snapshot v2 ตามมติ 27 ธันวาคม 2026 เผยแพร่ยอดสรุปทุกขนาดกลุ่ม ไม่ปกปิดกลุ่ม `< 5` และไม่มี complementary suppression (`suppressed_count` = 0, heatmap มี `positive_count`, เก็บเฉพาะยอดสรุปไม่มีข้อมูลรายตัวอย่าง/บัญชี; การทำกลุ่ม `n<5` ให้จางลงบน Dashboard ทั้งสองหน้าเป็นการแสดงผลเท่านั้น) [API Contract](APIContract/README.md#public-privacy)

**ความคืบหน้า 28 ธันวาคม 2026** ตั้งรหัสผ่านใหม่ด้วยลิงก์ทางอีเมล: ตาราง [`password_resets`](DatabaseERD/DataDictionary.md) (migration `00010`), หน้า `/forgot-password` กับ `/reset-password`, ปิดอยู่จนกว่าจะตั้ง `SMTP_HOST` [สัญญา](APIContract/README.md#password-reset)

**ความคืบหน้า 25 ธันวาคม 2026** นำเข้าไฟล์ทำงานเบื้องหลัง: ตาราง [`import_jobs`](DatabaseERD/DataDictionary.md) (migration `00007`), `POST /imports` ตอบ `202`, `GET /imports` กับ `GET /imports/{id}` สำหรับประวัติและผล, หน้า Import แสดงความคืบหน้าและรายการล่าสุด [สัญญา](APIContract/README.md#import-jobs) บันทึกทีละ 50 แถวต่อ transaction · ออกจากระบบทีละอุปกรณ์: ตาราง [`user_sessions`](DatabaseERD/DataDictionary.md) (migration `00008`), `POST /auth/logout-all` และปุ่ม "ออกจากระบบทุกอุปกรณ์" ในหน้าบัญชี token ที่ออกก่อนหน้านี้ต้องเข้าสู่ระบบใหม่หนึ่งครั้ง

**ความคืบหน้า 24 ธันวาคม 2026** เพิ่ม activity log ([`internal/audit`](../backend/internal/audit/README.md), `GET /api/v1/audit-logs`, action `audit:view`) บันทึกการเข้าสู่ระบบ ออกจากระบบ และการผูก Google เพิ่ม migration `00005` (รวม 13 actions) [สัญญา API](APIContract/README.md#audit-log)

**ความคืบหน้า 19 ธันวาคม 2026** ตัวกรอง `region`/`province`/`sub_type` ส่งซ้ำได้ (OR ในฟิลด์ AND ข้ามฟิลด์ AND `own_samples`, จำกัดด้วย `SAMPLES_MAX_FILTER_VALUES`) ครอบ samples, export, dashboard และ weather; ช่วงสภาพอากาศกำหนดด้วย `WEATHER_MAX_WINDOW_DAYS` (`data.window`); Dashboard ปรับ layout ให้ตรง legacy พร้อม `positive_count` ใน heatmap; `scripts/verify.sh` ผ่านทั้ง backend/frontend ([Testing](Testing/README.md))

**ความคืบหน้า 18 ธันวาคม 2026** เพิ่ม CloudFormation, production Compose และ [CI/CD บน GitHub Actions](TechStack/CICD.md) รอทดสอบสร้าง stack และกู้ข้อมูลจริง [คู่มือ AWS](../infra/aws/README.md)

**แผนตั้งต้น 22 พฤศจิกายน 2026** เอกสาร MVP พร้อมใช้ขึ้นโครง React + Go + PostgreSQL ครอบคลุม 12 User Story (10 เรื่องในรุ่นแรก) จับคู่กับ Use Case, Permission Matrix, Tech Stack, Architecture, Sequence, ERD/SQL และ API Contract งานแรกคือเดิน Sample เดียวให้ผ่านการนำเข้า แก้ผล ส่งออก และนับบน Dashboard ตาม [กรณีตรวจรับด้านล่าง](#first-flow)

## ขอบเขตรุ่นแรก (MVP) ที่ทีมยืนยันแล้ว

| งาน | สิ่งที่ผู้ใช้ต้องทำได้ | เอกสารสำหรับรับช่วง |
|---|---|---|
| Import → Export Sample | นำเข้า Sample (ถามก่อนเขียนทับหรือข้ามเมื่อพบรหัสซ้ำ, ช่องสารพิษว่าง = `<LOD`) และส่งออกข้อมูลที่บันทึกไว้ล่าสุดทั้งชุด (Bulk) หรือตามตัวกรองเป็น CSV/XLSX โดยแสดงค่าต่ำกว่า LOD เป็น `"<LOD"` และเทียบกลับด้วย Sample ID เดียวกันได้ | [Import](UserStory/Import.md) · [Export](UserStory/Export.md) |
| Dashboard | ดูยอดสรุปบน Dashboard ภายในพร้อมตัวกรองและกราฟสภาพอากาศ NASA POWER และเปิด Public Dashboard ให้ Guest ดูยอดรวมทุกขนาดกลุ่มโดยไม่ปกปิดกลุ่มเล็ก (มติ 27 ธันวาคม 2026 แทนการปกปิดกลุ่ม `< 5` เดิม) นับ `Positive Samples` จากค่าสารพิษ `> 0` โดยตัดตัวชี้วัดเกณฑ์ EU และ Threshold Simulation ออกจากรุ่นแรก | [Dashboard](UserStory/Dashboard.md) |
| Homepage | หน้าแรกแบบกระชับสำหรับ Guest และบุคลากร แนะนำระบบ สลับภาษา TH/EN มีปุ่มไป Dashboard ปุ่มเข้าสู่ระบบ และทางลัดงานแล็บตามสิทธิ์ (ไม่รวมหน้าประชาสัมพันธ์ CoE-GFS และระบบแก้เนื้อหาหน้าแรก) | [Homepage](UserStory/Homepage.md) |

**สิทธิ์รุ่นแรก (MVP):** ตามมติเจ้าของ 26–27 ธันวาคม 2026 (ปรับจาก Q3 เดิม 22 พฤศจิกายน 2026 ที่ใช้ 3 Role) ใช้ 5 บทบาทบัญชีคือ `administrator` (ผู้ดูแลระบบ / Administrator) ทำได้ทุกงานรวมลบ Sample อนุมัติขั้นตอน ถอยขั้นล่าสุด จัดการบัญชี และดู activity log, `head_researcher` (หัวหน้านักวิจัย / Head researcher) กับ `researcher` (นักวิจัย / Researcher) ที่มีสิทธิ์เท่ากัน (สร้าง/นำเข้าตัวอย่างใหม่ในชื่อตน แก้และนำเข้าผลได้ทั้งแล็บ เห็น/ส่งออก/ดูกราฟได้ทั้งแล็บ), `research_assistant` (ผู้ช่วยวิจัย / Research assistant) เห็น/ส่งออก/ดูกราฟได้ทั้งแล็บและสร้าง/นำเข้าตัวอย่างใหม่ในชื่อตน แต่แก้และนำเข้าผลเฉพาะ Sample ที่ตนบันทึก (`own_samples` นอกนั้น `403 SCOPE_FORBIDDEN` หรือแถว `SCOPE_FORBIDDEN` ใน `failed_rows`) และ `user` (ผู้ใช้ทั่วไป / General user) เข้าสู่ระบบแล้วใช้ได้เฉพาะหน้าแรก คู่มือ Public Dashboard และบัญชีของตน บวก `guest` (ผู้เยี่ยมชม / Guest ที่ไม่ได้เข้าสู่ระบบ ใช้หน้าแรก คู่มือ และ Public Dashboard ไม่ใช่บทบาทบัญชี) รวม 14 Actions (`lab_all_samples` ใช้ใน list, detail, export, Dashboard ภายใน และ weather ของทั้ง 4 บทบาทแล็บ; โค้ดยังกรอง `recorded_by_id` เมื่อ policy เป็น `own_samples`) ระบบยังออกแบบด้วย Action + Data Scope เพื่อให้เพิ่ม `Custom Role (Future)` ได้หลังรุ่นแรก และแยกสิทธิ์ดูยอดสรุป (`dashboard:view_internal`) ออกจากสิทธิ์ส่งออกรายตัวอย่าง (`sample:export_records`) [Permission Matrix](PermissionMatrix/README.md#matrix)

**นอกขอบเขตรุ่นแรก:** ระบบคาดการณ์ความเสี่ยงด้วย ML, การแจ้งเตือนเชิงลึก, การแก้ข้อมูลรายช่องแบบเต็มรูปแบบ, หน้าประชาสัมพันธ์ CoE-GFS และ CMS หน้าแรก (`US-HOME-03`), Threshold Simulation (`US-DASH-03`), ตัวชี้วัดเกณฑ์ความปลอดภัย EU บน Dashboard, การจัดเก็บไฟล์นำเข้าดิบต้นฉบับ และ Custom Role ในรุ่น MVP [ขอบเขตและ Actor](UserStory/USER_STORIES.md)

## อ่านเอกสารตามงานที่รับต่อ

| เมื่อจะทำอะไร | เปิดเอกสารใด |
|---|---|
| ตรวจเป้าหมาย เกณฑ์รับงาน และมติ Q1–Q7 | เริ่มที่สารบัญ 12 User Story (10 เรื่องในรุ่นแรก + 2 เรื่องที่เลื่อนไปหลังรุ่นแรก) แล้วเปิด Story ของงานนั้น เก็บป้าย `[ทีมยืนยัน]`, `[พบในระบบเดิม]`, `[ข้อเสนอรอยืนยัน]` และ `[เลื่อนไปหลังรุ่นแรก]` ไว้เมื่ออ้างกติกา [สารบัญ User Story](UserStory/USER_STORIES.md) |
| ดูว่าใครทำอะไรและเงื่อนไขใดเป็นทางเลือก | Use Case ทั้ง 12 กรณีแบ่งเป็นสามภาพและจับคู่กับ Story ตามรหัส เช่น `UC-EXP-01` คู่กับ `US-EXP-01` วงรีสีฟ้าคืองานรุ่นแรก วงรีเส้นประคืองานที่เลื่อนไปหลังรุ่นแรก มีไฟล์สำหรับแก้แผนภาพทั้งสามหน้า [Use Case และภาพ SVG](UseCaseDiagram/README.md) · [ต้นฉบับ draw.io](UseCaseDiagram/AgriScan-Use-Cases.drawio) |
| ตรวจว่าใครมีสิทธิ์ใช้ข้อมูลชุดไหน | ตารางสิทธิ์ฉบับยืนยัน MVP ประกอบด้วย 14 Action สำหรับ 5 บทบาทบัญชี (`administrator`, `head_researcher`, `researcher`, `research_assistant`, `user`) และ `guest` และรายการ 2 Action + `Custom Role (Future)` ที่เลื่อนไปหลังรุ่นแรก [Permission Matrix และกรณีตรวจรับ](PermissionMatrix/README.md#matrix) |
| ดูการตัดสินใจ Tech Stack | React 19 + TypeScript + Bun/Vite, Go 1.27.5 + Excelize v2.11.1, PostgreSQL 16 และ `postgresql-client-16` สำหรับสำรอง/กู้คืน ระบบภายในรัน 2 containers บน EC2 ส่วนหน้า Guest อยู่บน S3/CloudFront [Frontend](TechStack/Frontend.md) · [Backend](TechStack/Backend.md) · [Database](TechStack/Database.md) · [Infrastructure](TechStack/Infrastructure.md) |
| ดูสถาปัตยกรรมระบบและ ADRs | ภาพรวม Lean System & Cloud Architecture (2 Containers) และ Go Single Binary Modular Monolith พร้อม ADR-001..005 [Architecture Diagram และ ADRs](ArchitectureDiagram/README.md) · [ต้นฉบับ draw.io](ArchitectureDiagram/AgriScan-System-Architecture.drawio) |
| เตรียม deploy บน AWS | ตรวจสถานะ Infrastructure และงานที่ต้องเชื่อมกับแอป เตรียมค่าของ stack แล้วตรวจ CloudFormation change set [สถานะการนำขึ้น AWS](TechStack/Infrastructure.md#สถานะการนำขึ้น-aws) · [คู่มือ AWS](../infra/aws/README.md) |
| ดูลำดับการทำงาน | Sequence Diagram 5 เส้นทางหลักแบบ Clean Layered (`View → Handler → Service → Repo`) [Sequence Diagrams](SequenceDiagram/README.md) · [ต้นฉบับ draw.io](SequenceDiagram/AgriScan-Sequence-Diagrams.drawio) |
| ดูโครงสร้างฐานข้อมูลและ SQL Schema | Lean Database ERD 10 ตารางหลัก (ลดจาก 26 ตารางเดิม) พร้อมไฟล์ PostgreSQL 16 `goose` migration [Database ERD](DatabaseERD/README.md) · [PostgreSQL Schema](DatabaseERD/schema.sql) · [ต้นฉบับ draw.io](DatabaseERD/AgriScan-Database-ERD.drawio) |
| ดูสัญญา API และรูปแบบไฟล์ Import/Export | API Contract (route ที่ลงทะเบียนใน `main.go`; Public Snapshot เป็น CLI `agriscan snapshot publish` ไม่มี route HTTP) (`/api/v1`, `snake_case`, RFC 9457, Public Snapshot v2) และสเปกคอลัมน์ CSV/XLSX มาตรฐานเดียว [API Contract & File Spec](APIContract/README.md) |
| ตรวจผล Load Benchmark และขีดจำกัด `t3.medium` | ผลทดสอบ `k6` ภายใต้ cgroup `1.0` vCPU / `512 MiB` RAM (Go `567.1 RPS` vs Django V2 `12.0 RPS`), concurrent CSV/XLSX OOM/tmpfs bounds และขนาด container image [Benchmark](../BENCHMARK.md) · [Bench Compose](../docker-compose.bench.yml) |

## สรุปการตัดสินใจของทีม (Q1–Q7)

| รหัส | ข้อสรุปที่ยืนยัน (22 พ.ย. 2026) |
|---|---|
| Q1 · ไฟล์ส่งออก | ส่งออกข้อมูลที่ระบบบันทึกไว้ (Structured CSV/XLSX) ใช้ **ค่าล่าสุด** รองรับทั้ง **Bulk Export ทั้งหมด** และ **Filter Export ตามตัวกรอง** (ไม่เก็บไฟล์ดิบต้นฉบับและไม่ต้องเลือกรอบนำเข้า) |
| Q2 · Sample ID ซ้ำ | แยกตามโหมดและแยกความล้มเหลวรายแถว: โหมดลงทะเบียนใหม่เมื่อพบ `Sample ID` ซ้ำให้ **ถามผู้ใช้ก่อนว่าจะเขียนทับหรือข้าม** (การเขียนทับต้องตรวจสิทธิ์ขอบเขตของ Sample เดิมก่อน) ส่วนโหมดอัปเดตผลตรวจเขียนทับเฉพาะสารพิษที่ส่งมาในไฟล์ |
| Q3 · สิทธิ์และ Role รุ่นแรก | ตอบ 22 พ.ย. 2026 เดิมกำหนด 3 Role: `Administrator` (ขอบเขตทั้งแล็บ), `Researcher` (ขอบเขตเฉพาะ Sample ของตนทั้ง 4 งาน), และ `Guest` (ผู้เยี่ยมชมที่ไม่ได้เข้าสู่ระบบ เปลี่ยนชื่อจาก `Public Visitor`) คง Action + Data Scope · **แทนที่โดยมติเจ้าของ 26–27 ธันวาคม 2026:** ใช้ 5 บทบาทบัญชี (`administrator`, `head_researcher`, `researcher`, `research_assistant`, `user`) บวก `guest` ตามรายละเอียดในย่อหน้าสิทธิ์ด้านบน (`researcher` เปลี่ยนจาก `own_samples` เป็น `lab_all_samples` ในส่วนแก้ไข/นำเข้าผลและงานอ่าน/ส่งออก/Dashboard ส่วน `own_samples` เหลือที่การแก้และนำเข้าผลของ `research_assistant`) ยังคง Action + Data Scope |
| Q4 · ช่องผลตรวจว่างและ `<LOD` | ช่องว่างในคอลัมน์สารพิษตีความเป็น `<LOD` (`0.0`, `is_below_lod=True`) ตามรูปแบบไฟล์ Excel ของแล็บ และในไฟล์ Export แสดงค่าต่ำกว่า LOD เป็นข้อความ `"<LOD"` |
| Q5 · Positive Samples และเกณฑ์ EU | นับ `Positive Samples` จากค่าสารพิษ `> 0` และ **ตัดการ์ด/ตัวชี้วัดที่อิงเกณฑ์ EU (`Above Safety Threshold`, `Risk Level`) ออกจาก Dashboard รุ่นแรกทั้งหมด** |
| Q6 · หน้าที่ของ Homepage | หน้าแรกแบบกระชับ: แนะนำระบบ + ปุ่มไป Dashboard + ปุ่มเข้าสู่ระบบ + ทางลัดงานแล็บตามสิทธิ์ ไม่รวมหน้าประชาสัมพันธ์ CoE-GFS และเลื่อนระบบแก้ไขเนื้อหาหน้าแรก (`US-HOME-03`) ไปหลังรุ่นแรก |
| Q7 · ขอบเขต Dashboard | ตอบ 22 พ.ย. 2026 กำหนด (1) **เปิด Public Dashboard** ให้ Guest (ตอนนั้นระบุให้ปกปิดกลุ่มเล็ก `< 5` แต่ **ส่วนการปกปิดถูกแทนที่ด้วยมติเจ้าของ 27 ธันวาคม 2026** ให้ไฟล์ Snapshot v2 แสดงยอดสรุปทุกขนาดกลุ่ม ไม่มี complementary suppression, `suppressed_count` = 0, heatmap มี `positive_count` และเก็บเฉพาะยอดสรุป) (2) **เลื่อน Threshold Simulation** (`US-DASH-03`) ไปหลังรุ่นแรก (3) **รวมกราฟสภาพอากาศ NASA POWER** ในรุ่นแรก |

รายละเอียดคำตอบและประเด็นย่อยที่ยังรอยืนยัน (เช่น การระบุเจ้าของ Sample เก่าที่ไม่มี `recorded_by`, ปุ่มดาวน์โหลดรายงานแถวผิด, Audit Log ของการส่งออก) อยู่ใน [สรุป Q1–Q7 และประเด็นย่อย](UserStory/USER_STORIES.md#open-decisions)

## จุดอ้างอิงในระบบเดิม

ส่วนหน้าเดิมใช้ React และ TypeScript ส่วน API ใช้ Django REST Framework ข้อสังเกตด้านล่างใช้ติดตามที่มาของเกณฑ์รับงาน (อ้างอิง `CLAUDE.md` ใน repository เดิม) · [บันทึกการตรวจ User Story](UseCaseDiagram/README.md#review)

- **Import** หัวตารางในแม่แบบลงทะเบียนกับชื่อคอลัมน์ที่ตัวอ่านรู้จักต่างกัน แถวที่กรอกในแม่แบบจึงถูกข้ามจนหน้าจอรายงานว่านำเข้า 0 Sample ได้ ส่วนการตีความช่องว่างเป็น `<LOD` ตรงกับที่ระบบเดิมทำและทีมยืนยันใน Q4 (อ้างอิง repository เดิม: `frontend/src/features/samples/components/UnifiedImportForm.tsx` · `frontend/src/lib/dataImport.ts` · `backend/samples/services/ingestion_service.py`)
- **Export** หน้ารายการเดิมสร้าง CSV/XLSX ฝั่ง Client โดยขาดผลตรวจรายสารและไม่มีการตรวจสิทธิ์ฝั่งเซิร์ฟเวอร์ รุ่นใหม่ต้องย้ายการตรวจสิทธิ์และขอบเขตไปฝั่งเซิร์ฟเวอร์และส่งออกผลตรวจรายสารด้วย `"<LOD"` ตาม Q1/Q3/Q4 (อ้างอิง repository เดิม: `frontend/src/features/samples/components/SampleList.tsx` · `backend/samples/tasks.py`)
- **Dashboard** สูตรเดิมใช้ยอดเกินเกณฑ์ EU เป็น `positive_pct` ส่วน NASA POWER มีบริการและแคชพร้อมใช้งานแล้วในระบบเดิม (อ้างอิง repository เดิม: `backend/samples/services/analytics_service.py` · `backend/samples/services/dashboard_payload_service.py` · `backend/samples/services/nasa_power_service.py` · `frontend/src/components/surveillance/EnvironmentalKinetics.tsx`)
- **Homepage** ลิงก์ประชาสัมพันธ์เดิมพังทั้งหมดและมีปุ่มพาผู้เยี่ยมชมไปหน้าต้องล็อกอิน ในรุ่นแรกตัดหน้าประชาสัมพันธ์ออกเหลือเฉพาะทางเข้าหลักและทางลัดตามสิทธิ์ (Q6) (อ้างอิง repository เดิม: `frontend/src/App.tsx` · `frontend/src/pages/Homepage.tsx`)

<a id="first-flow"></a>

## กรณีตรวจรับแรกจากแม่แบบถึง Dashboard

| ขั้น | สิ่งที่ต้องตรวจได้ |
|---|---|
| 1. นักวิจัย A ลงทะเบียน | `LAB-2026-001` เป็น Rice, `region=Central`, `province=Bangkok`, `district=Chatuchak`, `AFB1=7.5`, `DON=500` µg/kg (แม่แบบมีเฉพาะรายละเอียดตัวอย่าง ผู้ใช้เพิ่มคอลัมน์ `AFB1` และ `DON` เอง) คอลัมน์สารพิษที่เพิ่มแต่เว้นว่างเป็น `<LOD` ให้บันทึกเจ้าของ A และเวลารับแรกไว้เทียบ [แถวแม่แบบ](UserStory/Import.md#us-imp-01) |
| 2. Admin แก้เฉพาะ `AFB1` | ไฟล์ `update` มีเพียง `sample_id,AFB1` และค่าใหม่ `8` ค่า `DON` ยังเป็น `500` เจ้าของและเวลารับเดิม ส่วน `updated_by_id` เป็น Admin [การอัปเดตผล](UserStory/Import.md#us-imp-02) |
| 3. A และ B ส่งออก | ทั้ง CSV และ XLSX ของ A มีรหัสเดิม `AFB1=8`, `DON=500` และ `<LOD` ตรงกับ flag และเมื่อ A กับ B เป็นนักวิจัยที่มี scope `lab_all_samples` ใน `sample:export_records` B ส่งออกทั้งหมดก็ได้แถวของ A ด้วย (ส่วนผู้ช่วยวิจัยก็ส่งออกได้ทั้งแล็บ แต่แก้ผลได้เฉพาะของตน) [การตรวจไฟล์ส่งออก](UserStory/Export.md#us-exp-01) |
| 4. เปิด Dashboard | ให้ B มีอีก 1 Sample ที่มีแต่ `<LOD` Dashboard ภายในของ A, B และ Admin นับรวมทั้งชุดตาม `lab_all_samples` จึงได้ `1/2 = 50%` เท่ากัน จำนวนผลรายสารไม่เปลี่ยนตัวหาร Guest บน Public Dashboard เห็นยอดสรุปจาก Snapshot v2 ครบทุกขนาดกลุ่มโดยไม่ปกปิด (`suppressed_count` = 0) [สูตร KPI](APIContract/README.md#dashboard-counts) · [สัญญา Public Snapshot](APIContract/README.md#public-privacy) |
| 5. ทดสอบขอบเขตของไฟล์ | ใช้ชุดข้อมูลแยกที่มีผลบวกเดียว `0.00001` ต้องอ่านกลับจาก CSV/XLSX ได้ค่าเดิมและยังนับเป็น Positive หากรหัสใหม่ชนหลัง Preview ให้รายงานเฉพาะแถวนั้นและคงข้อมูลเดิมไว้ [กติกา Preview/Commit](APIContract/README.md#import-confirmation) |

**สมมติฐานสำหรับเริ่มพัฒนา** ใช้หนึ่งฐานข้อมูลต่อหนึ่งแล็บ ผู้กรอกระบุ `region` และ `province` ในโหมดลงทะเบียน เก็บทศนิยมตามความละเอียดที่ไฟล์ให้มา หากเปลี่ยนมาใช้ฐานเดียวกันหลายแล็บ ให้ทบทวนขอบเขต `lab_all_samples` และความเป็นเอกลักษณ์ของ `sample_id` ก่อน [Permission Matrix](PermissionMatrix/README.md#matrix) · [Database ERD](DatabaseERD/README.md)

**ก่อนสลับระบบ** ทดสอบบัญชีผู้ใช้ใหม่ (Argon2id + Google OIDC โดยไม่ต้องทำ legacy Django PBKDF2 migration เพราะไม่มีผู้ใช้เก่าที่ต้องย้ายรหัสผ่าน) เผยแพร่ Snapshot v2 ครั้งแรกตามลำดับ และซ้อมกู้ dump ลง PostgreSQL 16 จุดกู้คืนอ้างอิงสำเนาที่กู้ได้จริง ส่วน 5 นาทีเป็นเวลาตั้งงานสำรอง [ย้ายบัญชี](DatabaseERD/README.md#account-migration) · [เผยแพร่ Snapshot](TechStack/Infrastructure.md#snapshot-cutover) · [จุดกู้คืน](TechStack/Infrastructure.md#backup-recovery-point)

---

## กติกาวิศวกรรมที่ยืนยันระหว่างพัฒนา (Engineering Rules)

รายละเอียดฉบับเต็มอยู่ใน [AGENTS.md](../AGENTS.md), [backend/AGENTS.md](../backend/AGENTS.md) และ [`.agents/rules/`](../.agents/rules/):

1. **Clean 3-Layer Go Architecture (`Handler → Service → Store`)**:
   - `handler.go` ทำหน้าที่ HTTP Controller เท่านั้น (ถือแค่ `svc *Service` ห้ามมี Business Logic, SQL หรือ Crypto/Token logic)
   - `service.go` ถือ Business Logic ทั้งหมดโดยไม่ผูกกับ `net/http`
   - `store.go` ถือ `Store` interface และ `PGStore` (`pgx/v5`)
2. **1:1 Test Files (`<file>.go` ↔ `<file>_test.go`)**:
   - แยกไฟล์เทสคู่กับไฟล์โค้ดแบบ 1:1 เสมอ ห้ามยุบรวมเทสทั้ง package ไว้ในไฟล์เดียว
3. **100.0% Statement Coverage & No Lazy Testing**:
   - ทุกไฟล์และทุกฟังก์ชันใน `backend/` ต้องได้ Statement Coverage **100.0%** (`go test -race -coverprofile=coverage.out ./...`) และ `golangci-lint run ./...` = **0 issues**
   - `store_test.go` ต้องทดสอบกับ PostgreSQL 16 จริงครบทุก transaction/constraint error branch ห้ามใช้ mock DB ปั่น coverage
4. **Greenfield Password Auth (Argon2id เท่านั้น)**:
   - ไม่มีผู้ใช้เก่าจากระบบเดิมให้ migrate รหัสผ่าน จึงใช้ Argon2id ล้วน (ตัด `pbkdf2_sha256` และ auto-upgrade ออก)
5. **Flexible & Data-Driven Design + Stdlib-First (`/ponytail`)**:
   - ออกแบบให้ยืดหยุ่นด้วย **Accept Interfaces, Return Structs** (Dependency Injection ผ่าน Consumer Interface ขนาดเล็ก), **Data-Driven Catalogs** (รวมตารางสิทธิ์ RBAC, รายชื่อ 41 สารพิษ + aliases และพิกัดภูมิภาคไว้จุดเดียว ไม่กระจาย `if/else` หลายไฟล์) และ **Config Injection**
   - ใช้ Go 1.27 Standard Library ก่อนเสมอ (เช่น HMAC-SHA256 tokens ด้วย `crypto/hmac` แทน external JWT library) และตัด dead branch ที่ไม่เกิดจริงออกทั้งหมด

---

## สถานะการพัฒนาและเอกสารรายฟีเจอร์

> ดูมาตรการความปลอดภัยและ Quality Gate ได้ที่ [Security](Security/README.md) · [Testing](Testing/README.md)

**100% cov** คือโค้ดใน `backend/` และ `frontend/src/` ที่ [verify.sh](../scripts/verify.sh) วัด ส่วนสคริปต์ใน `infra/aws` และ `scripts/ci` ไม่วัด coverage แต่ [CI](../.github/workflows/ci.yml) รันชุดทดสอบแยกและ ShellCheck

| Phase | ฟีเจอร์ / โมดูล | สถานะ | เอกสารรายละเอียด |
|---|---|---|---|
| **Phase 1–2** | Single-Binary Entrypoint, Wiring, Timeouts & Docker Runtime | **เสร็จสมบูรณ์ (100% cov)** | [`backend/cmd/agriscan/README.md`](../backend/cmd/agriscan/README.md) |
| **Phase 1** | Core HTTP Platform, Security Headers, Rate Limiter & `HMACSigner` | **เสร็จสมบูรณ์ (100% cov)** | [`backend/internal/platform/README.md`](../backend/internal/platform/README.md) |
| **Phase 1** | RBAC Action × DataScope Policy & Middleware | **เสร็จสมบูรณ์ (100% cov)** | [`backend/internal/rbac/README.md`](../backend/internal/rbac/README.md) |
| **Phase 1** | Argon2id Auth, Refresh Cookie, Session ต่ออุปกรณ์ (`user_sessions`) & Google OIDC | **เสร็จสมบูรณ์ (100% cov)** | [`backend/internal/auth/README.md`](../backend/internal/auth/README.md) |
| **Phase 2** | Sample List/Detail & 41-Mycotoxin Catalog | **เสร็จสมบูรณ์ (100% cov)** | [`backend/internal/samples/README.md`](../backend/internal/samples/README.md) |
| **Phase 2** | Templates, Stateless Preview & Streaming CSV/XLSX Import | **เสร็จสมบูรณ์ (100% cov)** | [`backend/internal/ingestion/README.md`](../backend/internal/ingestion/README.md) |
| **Frontend** | React 19 + TypeScript + Vite + Tailwind CSS v4 + Caddy | **เสร็จสมบูรณ์ (100% cov) — ยังไม่ยืนยันการ deploy** | [`frontend/README.md`](../frontend/README.md) · [Frontend Tech Stack](TechStack/Frontend.md) |
| **Phase 3** | Streaming Export CSV (UTF-8 BOM) & XLSX + Audit Log | **เสร็จสมบูรณ์ (100% cov)** | [`backend/internal/export/README.md`](../backend/internal/export/README.md) |
| **Phase 4** | Internal Dashboard, NASA POWER Cache & Public Snapshot v2 | **เสร็จสมบูรณ์ (100% cov) — ยังไม่ยืนยันการ deploy** | [Dashboard Story](UserStory/Dashboard.md) · [API Contract](APIContract/README.md#31-internal-dashboard--public-snapshot-schema_version-2-ตัด-eu-threshold--llm-ออกตาม-q5) |
| **Phase 5** | Debounced On-Demand, Daily & Weekly `pg_dump` S3 Backup | **เสร็จสมบูรณ์ (100% cov) — ยังไม่ยืนยันการ deploy** | [Infrastructure](TechStack/Infrastructure.md) |
