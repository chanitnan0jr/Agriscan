# User Stories สำหรับ AgriScan Pro รุ่น Rewrite (เอกสารภาพรวมและสารบัญ)

> **สถานะเอกสาร**: ฉบับปรับปรุงตามข้อสรุป Q1–Q7 (22 พฤศจิกายน 2026) พร้อมใช้ต่อในระยะออกแบบ  
> **ขอบเขตการตรวจสอบหลักฐาน**: อ้างอิงจากการไล่อ่านโค้ด เส้นทางใช้งานจริง และไฟล์เทสต์ใน repository ณ ปัจจุบัน (ยังไม่ได้รันชุดทดสอบจริง)  
> รหัส Story เชื่อมกับแผนภาพและตารางสิทธิ์ฉบับ MVP [Use Case Diagram และผลตรวจ User Story](../UseCaseDiagram/README.md) · [Permission Matrix](../PermissionMatrix/README.md#matrix)

---

## 1. เป้าหมายและขอบเขตรุ่นแรก

### 1.1 เป้าหมายของเอกสาร
เอกสารชุดนี้จัดทำขึ้นเพื่อให้ **คนในแล็บ เจ้าของผลิตภัณฑ์ (Product Owner) และทีมพัฒนา** ใช้ยึดเป็นความต้องการและขอบเขตมาตรฐานของระบบ **AgriScan Pro รุ่น Rewrite (MVP)** ก่อนเข้าสู่ขั้นตอนออกแบบและพัฒนา โดยยึดพฤติกรรมจากเส้นทางใช้งานจริงของระบบเดิมเป็นหลักฐาน ระบุจุดที่เอกสาร โค้ด และเทสต์ทำงานไม่ตรงกัน และบันทึกข้อสรุปการตัดสินใจ Q1–Q7 ไว้อย่างชัดเจน

### 1.2 ขอบเขตที่ยืนยันในรุ่นแรก (MVP)
ตามข้อตกลงของทีมและมติ Q1–Q7 (`[ทีมยืนยัน]`):
1. **การนำเข้าและส่งออกข้อมูลตัวอย่าง (Import & Export)**:
   - นำเข้า Sample และผลตรวจจาก CSV/XLSX โดยเมื่อพบ `Sample ID` ซ้ำในโหมดลงทะเบียนใหม่ ระบบจะถามผู้ใช้ก่อนว่าจะเขียนทับหรือข้าม (Q2) และตีความช่องว่างในคอลัมน์สารพิษเป็น `<LOD` ตามไฟล์ Excel ของแล็บ (Q4) → [Import.md](./Import.md)
   - ส่งออกข้อมูลที่ระบบบันทึกไว้ล่าสุดแบบ Bulk ทั้งหมด (ตามขอบเขตสิทธิ์) หรือแบบ Filter เฉพาะบางส่วนเป็น CSV/XLSX โดยแสดงค่าต่ำกว่า LOD เป็น `"<LOD"` และเทียบย้อนกลับด้วย `Sample ID` เดียวกันได้ (Q1, Q4) → [Export.md](./Export.md)
2. **แดชบอร์ดสรุปผล (Dashboard)**:
   - Dashboard ภายในสำหรับผู้ใช้ที่เข้าสู่ระบบ พร้อมตัวกรองและ **กราฟสภาพอากาศ NASA POWER** (Q7)
   - **Public Dashboard** สำหรับ `Guest` แบบไม่ต้องเข้าสู่ระบบ โดยปกปิดกลุ่มขนาดเล็ก (`min_group_size = 5`) และไม่เปิดเผยข้อมูลรายตัวอย่าง (Q7)
   - นิยาม `Positive Samples` นับจากค่าสารพิษ `> 0` และ **ไม่รวมการ์ดหรือตัวชี้วัดที่อิงเกณฑ์ EU Safety Threshold** ในรุ่นแรก (Q5) → [Dashboard.md](./Dashboard.md)
3. **หน้าแรกของระบบ (Homepage)**:
   - หน้าแรกแบบกระชับ: แนะนำระบบ, สลับภาษา TH/EN, ปุ่มไป Dashboard, ปุ่มเข้าสู่ระบบ และทางลัดไปยังพื้นที่ทำงานตามสิทธิ์ (Q6) → [Homepage.md](./Homepage.md)
4. **การควบคุมสิทธิ์แบบจัดชุดสิทธิ์ (Permission-Based RBAC)**:
   - รุ่น MVP ใช้ 3 Role คือ **`Administrator`**, **`Researcher`** และ **`Guest`** โดย `Researcher` ทำงานกับ Sample ของตน (`own_samples`) ทั้ง 4 งาน และ `Administrator` ทำงานกับ Sample ทั้งแล็บ (`lab_all_samples`) (Q3)
   - ระบบยังแยกสิทธิ์ตาม **Action + Data Scope** โดยแยกสิทธิ์ดูยอดสรุปออกจากสิทธิ์ส่งออกรายตัวอย่าง เพื่อให้เพิ่ม `Custom Role (Future)` ได้หลังรุ่นแรก → [Permission Matrix](../PermissionMatrix/README.md#matrix)

กรณีตรวจรับร่วมใช้ `LAB-2026-001` ที่นักวิจัย A ลงทะเบียนจาก Central/Bangkok ให้ Admin แก้ผลหนึ่งสาร แล้วตรวจ Export ของ A กับยอด Dashboard ทั้งของ A และของแล็บ [กรณีตรวจรับ](../agent.md#first-flow)

### 1.3 นอกขอบเขตของรุ่นแรก

- **ฟีเจอร์ที่ทีมเลื่อนไปหลังรุ่นแรกตามมติ Q1, Q3, Q6, Q7**:
  - การแก้ไขและเผยแพร่เนื้อหาหน้าแรกผ่าน CMS (`US-HOME-03` / `homepage:edit`) และหน้าประชาสัมพันธ์ CoE-GFS (`/about`, `/projects`, `/publications`, `/news`, `/partners`, `/contact`) (Q6)
  - การจำลองเกณฑ์ความปลอดภัยสารพิษ (`US-DASH-03` / `dashboard:simulate_threshold`) (Q7)
  - การ์ดและตัวชี้วัดที่อิงเกณฑ์ความปลอดภัย EU (`Above Safety Threshold`, `Risk Level`) บน Dashboard (Q5)
  - การจัดเก็บและดาวน์โหลดไฟล์ดิบต้นฉบับที่อัปโหลด (Q1)
  - การสร้างและกำหนดสิทธิ์ `Custom Role (Future)` ในหน้าจอ MVP (Q3 — ออกแบบสถาปัตยกรรมรองรับไว้)
- **โมดูลเดิมที่อยู่นอกขอบเขตหลักรุ่นแรก**: ระบบคาดการณ์ความเสี่ยงด้วย ML (`/prediction`), การจัดการบัญชีผู้ใช้ (`/users`), การแจ้งเตือนเชิงลึก (`/notifications`) และการแก้ไขข้อมูลรายช่องแบบ manual เต็มรูปแบบ

### 1.4 รหัสมาตรฐานและป้ายกำกับที่มาของกติกา
- **รหัสและชื่อมาตรฐาน**: รหัส Story และชื่อ Actor ในเอกสารชุดนี้เป็นค่ามาตรฐานคงที่ ใช้ร่วมกับ `MigrateDoc/UseCaseDiagram/` และ `MigrateDoc/PermissionMatrix/`
- **ป้ายกำกับที่มาของกติกาที่ใช้ตลอดเอกสาร**:
  - `[ทีมยืนยัน]`: ข้อกำหนดที่ทีมยืนยันแล้วตามขอบเขตรุ่นแรกในข้อ 1.2 และมติ Q1–Q7 (22 พฤศจิกายน 2026)
  - `[พบในระบบเดิม]`: พฤติกรรมจริงที่ตรวจสอบจากการอ่านโค้ดและไฟล์เทสต์ใน repository
  - `[ข้อเสนอรอยืนยัน]`: ข้อเสนอของ Business Analyst ในรายละเอียดปลีกย่อยที่ยังรอการยืนยันเพิ่มเติม
  - `[เลื่อนไปหลังรุ่นแรก]`: ความสามารถที่ทีมตัดสินใจยังไม่รวมในรุ่นแรกตาม Q6/Q7 (เก็บรายละเอียดไว้ใช้อ้างอิงในรุ่นถัดไป)

---

## 2. Actor ที่เกี่ยวข้องและแนวคิดการจัดชุดสิทธิ์

<a id="actors"></a>

### 2.1 รายชื่อ Actor มาตรฐาน (คงที่สำหรับ Use Case Diagram และ Permission Matrix)

| รหัส/ชื่อ Actor (EN) | ชื่อเรียก (TH) | คำอธิบายบทบาทในรุ่น Rewrite | สถานะและที่มา |
|---|---|---|---|
| `Guest` | ผู้เยี่ยมชมภายนอก | ผู้ใช้ที่ยังไม่ได้เข้าสู่ระบบ *(เดิมเรียก `Public Visitor`)* เปิดดูหน้าแรก และดู Public Dashboard แบบยอดสรุปรวมที่ไม่เปิดเผยข้อมูลรายตัวอย่าง | **MVP** · `[ทีมยืนยัน]` (Q3, Q7) |
| `Researcher` | นักวิจัย / เจ้าหน้าที่แล็บ | บุคลากรในแล็บที่นำเข้า Sample และผลตรวจ, ดูข้อมูลสรุปบน Dashboard ภายใน, ดูรายการ และส่งออกข้อมูล **เฉพาะ Sample ที่ตนเป็นเจ้าของ (`own_samples`)** | **MVP** · `[ทีมยืนยัน]` (Q3) |
| `Administrator` | ผู้ดูแลระบบ | ผู้ดูแลระบบที่นำเข้า, อัปเดตผลตรวจ, ดูรายการ, ดู Dashboard ภายใน และส่งออกข้อมูลได้ **ทั้งแล็บ (`lab_all_samples`)** | **MVP** · `[ทีมยืนยัน]` (Q3) |
| `Custom Role (Future)` | บทบาทใหม่ในอนาคต | Role ที่ทีมสามารถสร้างเพิ่มได้หลังรุ่นแรกโดยประกอบจากชุดสิทธิ์ย่อย (เช่น *Lab Viewer* ที่ดูเฉพาะยอดสรุปแต่ส่งออกไม่ได้ หรือ *Data Entry* ที่นำเข้าได้อย่างเดียว) | **หลัง MVP** · `[ทีมยืนยัน]` (Q3) |

> **ข้อสังเกตจากระบบเดิม (`[พบในระบบเดิม]`)**: ระบบเดิมใช้ Role แบบลำดับขั้นตายตัว 6 ระดับใน `backend/accounts/constants.py` (`ROLE_CHOICES`, `USER_ROLE_WEIGHTS`) และ `frontend/src/types/user.ts` (`USER_ROLE_WEIGHT`) ได้แก่ `admin` (100), `head_researcher` (80), `researcher` (60), `research_assistant` (40), `user` (20) และ `guest` (0) โดยตรวจสิทธิ์ผ่าน `backend/core/permissions.py` (`IsAdmin`, `IsAdminOrHeadResearcher`, `IsAdminOrResearchRole`, `IsOwnerOrAdmin`) รุ่น Rewrite เปลี่ยนเป็นการตรวจตาม **Action Permission + Data Scope** โดยเริ่มที่ 3 Role ใน MVP (`Administrator`, `Researcher`, `Guest`) เพื่อไม่ให้ซับซ้อนเกินจำเป็นและพร้อมขยายเพิ่ม Role ใหม่ได้ในอนาคต

### 2.2 การแยกสิทธิ์ตามการกระทำ (Action) และขอบเขตข้อมูล (Data Scope)

ระบบแยกสิทธิ์ตามการกระทำและขอบเขตข้อมูลเพื่อให้สิทธิ์ดูยอดสรุปกับสิทธิ์ส่งออกรายตัวอย่างเป็นอิสระต่อกัน (`[ทีมยืนยัน]`):

| หมวดงาน | รหัส Action | การกระทำของผู้ใช้ | ขอบเขตข้อมูลใน MVP (Q3) | สถานะรุ่นแรก |
|---|---|---|---|---|
| Homepage | `homepage:view_public` | เข้าชมหน้าแรกและทางเข้าสาธารณะ | `Guest`, `Researcher`, `Administrator` = `public` | **MVP** |
| Dashboard | `dashboard:view_public` | ดูยอดสรุปสาธารณะที่ซ่อนกลุ่มเล็ก (`< 5`) และตัดข้อมูลระบุตัวอย่าง | `Guest`, `Researcher`, `Administrator` = `public_aggregate` | **MVP** (Q7) |
| Import | `sample:import_create` | ดาวน์โหลดแม่แบบและนำเข้า Sample ใหม่แบบกลุ่ม | `Researcher`, `Administrator` = สร้างในชื่อตน (`recorded_by`) | **MVP** |
| Import | `sample:import_results` | นำเข้า/อัปเดตผลตรวจสารพิษ หรือเขียนทับ Sample ที่มีอยู่ | `Researcher` = `own_samples` · `Administrator` = `lab_all_samples` | **MVP** |
| Import/View | `sample:view_list_detail` | ดูตารางและรายละเอียด Sample รายตัวอย่าง | `Researcher` = `own_samples` · `Administrator` = `lab_all_samples` | **MVP** |
| Export | `sample:export_records` | **ส่งออกข้อมูล Sample และผลตรวจรายตัวอย่าง** *(แยกจากสิทธิ์ดูยอดสรุป)* | `Researcher` = `own_samples` · `Administrator` = `lab_all_samples` | **MVP** |
| Dashboard | `dashboard:view_internal` | ดูยอดสรุปบน Dashboard ภายในพร้อมตัวกรองและกราฟ NASA POWER | `Researcher` = `own_samples` · `Administrator` = `lab_all_samples` | **MVP** |
| Homepage | `homepage:edit` | แก้ไข/คืนค่าข้อความบนหน้าแรก | เสนอให้ `Administrator` เมื่อเปิดใช้ | **เลื่อนไปหลังรุ่นแรก** (Q6) |
| Dashboard | `dashboard:simulate_threshold` | ทดลองจำลองเกณฑ์ความปลอดภัยบน Dashboard | ต้องใช้ร่วมกับ `dashboard:view_internal` เมื่อเปิดใช้ | **เลื่อนไปหลังรุ่นแรก** (Q7) |

---

## 3. สารบัญ User Stories แยกตามไฟล์

รายละเอียดประโยค **"ในฐานะ… ฉันต้องการ… เพื่อ…"**, Acceptance Criteria แบบ **Given / When / Then** และหลักฐานจากระบบเดิมของแต่ละ Story อยู่ในไฟล์แยกตามกลุ่มด้านล่าง:

| กลุ่มงาน | รหัส Story | ชื่อ Story (คำกริยา) | Actor หลัก | สถานะและที่มา | เอกสารรายละเอียด |
|---|---|---|---|---|---|
| Homepage | `US-HOME-01` | เข้าชมหน้าแรกและเข้าถึงข้อมูลภาพรวมของแพลตฟอร์ม | `Guest` | **MVP** · `[ทีมยืนยัน]` | [Homepage.md](./Homepage.md#us-home-01) |
| Homepage | `US-HOME-02` | เข้าสู่ระบบและเปิดทางลัดไปยังพื้นที่ทำงานตามสิทธิ์จากหน้าแรก | `Researcher`, `Administrator` | **MVP** · `[ทีมยืนยัน]` + `[พบในระบบเดิม]` | [Homepage.md](./Homepage.md#us-home-02) |
| Homepage | `US-HOME-03` | แก้ไขและเผยแพร่เนื้อหาข้อความบนหน้าแรก | `Administrator` | `[เลื่อนไปหลังรุ่นแรก]` (Q6) | [Homepage.md](./Homepage.md#us-home-03) |
| Import | `US-IMP-01` | ดาวน์โหลดแม่แบบและนำเข้าข้อมูล Sample ใหม่แบบกลุ่ม | `Researcher`, `Administrator` | **MVP** · `[ทีมยืนยัน]` + `[พบในระบบเดิม]` | [Import.md](./Import.md#us-imp-01) |
| Import | `US-IMP-02` | นำเข้าและอัปเดตผลตรวจสารพิษให้ Sample ที่มีอยู่ในระบบ | `Researcher`, `Administrator` | **MVP** · `[ทีมยืนยัน]` + `[พบในระบบเดิม]` + `[ข้อเสนอรอยืนยัน]` | [Import.md](./Import.md#us-imp-02) |
| Import | `US-IMP-03` | จัดการรหัส Sample ซ้ำและดาวน์โหลดรายงานแถวที่นำเข้าไม่สำเร็จ | `Researcher`, `Administrator` | **MVP** · `[ทีมยืนยัน]` + `[พบในระบบเดิม]` + `[ข้อเสนอรอยืนยัน]` | [Import.md](./Import.md#us-imp-03) |
| Export | `US-EXP-01` | ส่งออกข้อมูล Sample และผลตรวจที่นำเข้าเป็นไฟล์ CSV/XLSX ที่เทียบย้อนกลับได้ | `Researcher`, `Administrator` | **MVP** · `[ทีมยืนยัน]` | [Export.md](./Export.md#us-exp-01) |
| Export | `US-EXP-02` | ควบคุมสิทธิ์และขอบเขตข้อมูลในการส่งออกรายตัวอย่างแยกจากการดูยอดสรุป | `Administrator`, `Custom Role (Future)` | **MVP** · `[ทีมยืนยัน]` + `[ข้อเสนอรอยืนยัน]` | [Export.md](./Export.md#us-exp-02) |
| Dashboard | `US-DASH-01` | ดูยอดสรุปภาพรวมของ Sample และกราฟสภาพอากาศ NASA POWER บน Dashboard ภายใน | `Researcher`, `Administrator` | **MVP** · `[ทีมยืนยัน]` + `[พบในระบบเดิม]` + `[ข้อเสนอรอยืนยัน]` | [Dashboard.md](./Dashboard.md#us-dash-01) |
| Dashboard | `US-DASH-02` | กรองและเจาะดูข้อมูลสรุปบน Dashboard ตามช่วงเวลา พื้นที่ และชนิดสินค้า | `Researcher`, `Administrator` | **MVP** · `[ทีมยืนยัน]` + `[พบในระบบเดิม]` | [Dashboard.md](./Dashboard.md#us-dash-02) |
| Dashboard | `US-DASH-03` | จำลองเกณฑ์ความปลอดภัยสารพิษบน Dashboard (What-If Threshold Simulation) | `Administrator` (และ Role ที่ได้รับ `dashboard:simulate_threshold`) | `[เลื่อนไปหลังรุ่นแรก]` (Q7) | [Dashboard.md](./Dashboard.md#us-dash-03) |
| Dashboard | `US-DASH-04` | ดูข้อมูลสรุปบน Public Dashboard โดยปกป้องข้อมูลส่วนบุคคลและรายตัวอย่าง | `Guest` | **MVP** · `[ทีมยืนยัน]` + `[พบในระบบเดิม]` | [Dashboard.md](./Dashboard.md#us-dash-04) |

<a id="implementation-status"></a>

### 3.1 สถานะการพัฒนาตามโค้ด (Implementation Status)

สถานะตรวจจากโค้ด ณ HEAD `8929e77` (เส้นทาง backend ใน `backend/internal/*/handler.go`, เส้นทาง frontend ใน [`AppRoutes.tsx`](../../frontend/src/app/AppRoutes.tsx)) ไม่ได้เปลี่ยนความต้องการหรือมติ Q1–Q7 ค่าสถานะ: `IMPLEMENTED` มีโค้ดและเทสต์คู่ครบทั้งสองฝั่งที่ Story ต้องใช้, `IN_PROGRESS` ทำแล้วบางส่วน, `PLANNED` ยังไม่มีโค้ด, `DEFERRED` ทีมเลื่อนออกนอก MVP (ไม่มีโค้ดโดยตั้งใจ) ยังไม่ได้รันชุดทดสอบในการตรวจครั้งนี้

| Story | สถานะ | หลักฐาน (โค้ด) | หมายเหตุ |
|---|---|---|---|
| `US-HOME-01` | `IMPLEMENTED` | route `/` → [`HomePage`](../../frontend/src/features/homepage/HomePage.tsx); สลับ TH/EN ใน [`shared/i18n`](../../frontend/src/shared/i18n/LocaleProvider.tsx) | ไม่ใช้ API; ปุ่มไป `/dashboard` |
| `US-HOME-02` | `IMPLEMENTED` | [`auth/handler.go`](../../backend/internal/auth/handler.go) (`login`, `refresh`, `logout`, `logout-all`, `me`, `google/start`, `google/callback`); [`SignInDialog.tsx`](../../frontend/src/features/auth/SignInDialog.tsx); ทางลัดกรองสิทธิ์ใน [`shell.ts`](../../frontend/src/app/shell.ts) `navItems` | Google เป็น invite-only (`ACCOUNT_NOT_INVITED`) [Workflow](../BusinessWorkflow/README.md#sign-in) |
| `US-HOME-03` | `DEFERRED` | ไม่มี route/action `homepage:edit` ใน [`rbac/policy.go`](../../backend/internal/rbac/policy.go) | Q6 |
| `US-IMP-01` | `IMPLEMENTED` | [`ingestion/handler.go`](../../backend/internal/ingestion/handler.go) (`import-templates`, `imports/preview`, `imports`); route `/samples/import` → [`ImportDialog.tsx`](../../frontend/src/features/samples/ImportDialog.tsx) | โหมด `create`, Preview + `preview_token`, บันทึกเบื้องหลังใน [`runner.go`](../../backend/internal/ingestion/runner.go) พร้อมประวัติการนำเข้า |
| `US-IMP-02` | `IMPLEMENTED` | โหมด `update` ใน [`ingestion/runner.go`](../../backend/internal/ingestion/runner.go) ([`store.go`](../../backend/internal/ingestion/store.go) `changeSample`); แม่แบบเติมรหัส `POST /api/v1/import-templates` | ข้อเสนอปฏิเสธค่าติดลบ: โค้ดรายงาน `INVALID_TOXIN_VALUE` ([`decimal.go`](../../backend/internal/samples/decimal.go)) |
| `US-IMP-03` | `IMPLEMENTED` | ถามเขียนทับ/ข้ามใน `ImportDialog.tsx`; `failed_rows` + ดาวน์โหลด CSV ใน [`ImportReport.tsx`](../../frontend/src/features/samples/ImportReport.tsx) / [`importDownload.ts`](../../frontend/src/features/samples/importDownload.ts) | ปุ่มดาวน์โหลดรายงานมีในโค้ดแล้ว แม้ข้อกำหนดยังติดป้าย `[ข้อเสนอรอยืนยัน]` |
| `US-EXP-01` | `IMPLEMENTED` | `GET /api/v1/samples/export` ([`export/handler.go`](../../backend/internal/export/handler.go)); route `/samples/export` → [`SampleExportDialog.tsx`](../../frontend/src/features/samples/SampleExportDialog.tsx) | Bulk และ Filter, CSV/XLSX [Workflow](../BusinessWorkflow/README.md#export) |
| `US-EXP-02` | `IMPLEMENTED` (MVP) / `PLANNED` (`Custom Role`) | `rbac.Require(ActionSampleExportRecords)`; `writeAudit` → `audit_logs` ([`export/service.go`](../../backend/internal/export/service.go)); pop-up ส่งออกตรวจ `sample:export_records` (`SamplesOutletContext.canExport`) | Audit Log ฝั่งเซิร์ฟเวอร์มีแล้ว; Custom Role ยังไม่มีโค้ด |
| `US-DASH-01` | `IMPLEMENTED` | `GET /api/v1/dashboard`, `GET /api/v1/dashboard/weather`; route `/dashboard` → [`DashboardPage.tsx`](../../frontend/src/features/dashboard/DashboardPage.tsx) เมื่อมี `dashboard:view_internal` | Weather มี cache `fresh/stale/unavailable` และ `data.window` |
| `US-DASH-02` | `IMPLEMENTED` | ตัวกรองหลายค่า `region`/`province`/`sub_type` ([`dashboardCriteria.ts`](../../frontend/src/features/dashboard/dashboardCriteria.ts), `samples.ParseQueryFilter`) | คงแถบตัวกรองเมื่อได้ 0 รายการ |
| `US-DASH-03` | `DEFERRED` | ไม่มี action `dashboard:simulate_threshold` | Q5, Q7 |
| `US-DASH-04` | `IMPLEMENTED` (โค้ด) | ฝั่งเผยแพร่: [`internal/snapshot`](../../backend/internal/snapshot/README.md) ผ่านคำสั่ง `agriscan snapshot publish` และ [`publish-snapshot`](../../infra/aws/publish-snapshot); ฝั่งอ่าน: [`snapshotApi.ts`](../../frontend/src/features/dashboard/snapshotApi.ts), [`PublicDashboardPage.tsx`](../../frontend/src/features/dashboard/PublicDashboardPage.tsx) (Guest ที่ `/dashboard`) | ยังไม่มีหลักฐานการ deploy จึงยังไม่ยืนยันว่ามี snapshot จริงให้อ่านใน production |

<a id="traceability"></a>

### 3.2 Requirement Traceability Matrix

Story → Use Case → API → Backend → Frontend route → Tests (ชื่อไฟล์เทสต์คู่ของไฟล์ต้นทางตามกติกา 1:1 ทั้งหมดมีอยู่ใน repo)

| Story | Use Case | API endpoint | Backend module | Frontend route | Tests |
|---|---|---|---|---|---|
| `US-HOME-01` | `UC-HOME-01` | — | — | `/` | `features/homepage/*.test.tsx`, `app/AppRoutes.test.tsx` |
| `US-HOME-02` | `UC-HOME-02` | `POST /api/v1/auth/login` · `POST /api/v1/auth/refresh` · `POST /api/v1/auth/logout` · `POST /api/v1/auth/logout-all` · `GET /api/v1/auth/me` · `GET /api/v1/auth/google/start` · `GET /api/v1/auth/google/callback` | `internal/auth`, `internal/rbac` | `/` (dialog) | `auth/*_test.go`, `features/auth/*.test.tsx` |
| `US-HOME-03` | `UC-HOME-03` | — (ไม่มี) | — | — | — |
| `US-IMP-01` | `UC-IMP-01` | `GET/POST /api/v1/import-templates` · `POST /api/v1/imports/preview` · `GET`/`POST /api/v1/imports` · `GET /api/v1/imports/{id}` | `internal/ingestion` | `/samples/import` | `ingestion/*_test.go`, `ImportDialog.test.tsx`, `ImportJob.test.tsx`, `ImportHistory.test.tsx`, `ImportTemplate.test.tsx` |
| `US-IMP-02` | `UC-IMP-02` | เหมือน `US-IMP-01` (`mode=update`) | `internal/ingestion` | `/samples/import` | `ingestion/service_test.go`, `store_test.go`, `importApi.test.ts` |
| `US-IMP-03` | `UC-IMP-03` | `POST /api/v1/imports/preview` · `POST /api/v1/imports` (`failed_rows`, `duplicate_policy`) | `internal/ingestion` | `/samples/import` | `ImportReport.test.tsx`, `importDownload.test.ts` |
| `US-EXP-01` | `UC-EXP-01` | `GET /api/v1/samples/export` | `internal/export` | `/samples/export`, `/samples/detail` (pop-up) | `export/*_test.go`, `SampleExportDialog.test.tsx`, `SampleExportButton.test.tsx` |
| `US-EXP-02` | `UC-EXP-02` | `GET /api/v1/samples/export` (403/audit) | `internal/export`, `internal/rbac` | `/samples/export` (pop-up) | `export/handler_test.go`, `rbac/policy_test.go`, `SampleExportDialog.test.tsx` |
| `US-DASH-01` | `UC-DASH-01` | `GET /api/v1/dashboard` · `GET /api/v1/dashboard/weather` | `internal/dashboard`, `internal/weather` | `/dashboard` | `dashboard/*_test.go`, `weather/*_test.go`, `DashboardPage.test.tsx` |
| `US-DASH-02` | `UC-DASH-02` | เหมือน `US-DASH-01` (query ซ้ำ `region`/`province`/`sub_type`) | `internal/dashboard`, `internal/weather`, `internal/samples` (`ParseQueryFilter`) | `/dashboard` | `dashboardCriteria.test.ts`, `DashboardFilters.test.tsx`, `samples/query_test.go` |
| `US-DASH-03` | `UC-DASH-03` | — | — | — | — |
| `US-DASH-04` | `UC-DASH-04` | ไม่มี API ของ Go: อ่าน `manifest.json` และ `versions/<id>.json` จาก URL ใน `VITE_SNAPSHOT_URL` | `internal/snapshot` (คำสั่ง `agriscan snapshot publish`) | `/dashboard` (Guest) | `snapshotApi.test.ts`, `PublicDashboardPage.test.tsx`, `riskSummary.test.ts` |

หมายเหตุ: `GET /api/v1/samples` · `GET /api/v1/samples/{sample_id}` · `GET /api/v1/sample-details` · `GET /api/v1/sample-filter-options` ที่ `internal/samples` รองรับ `/samples` และ `/samples/detail` ใช้เป็นฐานสิทธิ์ `sample:view_list_detail` ของหลาย Story (ไม่มี Story เฉพาะ) แผนภาพขั้นตอนอยู่ที่ [Business Workflow](../BusinessWorkflow/README.md)

---

## 4. สรุปช่องว่างของระบบเดิมและความต่างระหว่างเอกสาร โค้ด และเทสต์

### 4.1 ช่องว่างสำคัญของระบบเดิมที่กระทบผู้ใช้

| ลำดับ | ช่องว่างที่พบในระบบเดิม | ผลกระทบต่อผู้ใช้และแนวทางในรุ่น Rewrite | หลักฐานอ้างอิงใน Repo |
|---|---|---|---|
| 1 | Template ลงทะเบียน Sample ใหม่ใช้งานกับตัวอ่านไฟล์หน้าเดียวกันไม่ได้ | ผู้ใช้ดาวน์โหลด `sample_registration_template.csv` มากรอกแล้วอัปโหลดในโหมด `Register New Samples` แต่ระบบข้ามทุกแถวทิ้งเงียบ ๆ และขึ้น `"0 new samples registered."`; หากใช้โหมด parser เดิมก็ทิ้ง `sample_id` แล้วสร้างรหัส `IMP-...` ใหม่พร้อมตัดผลตรวจทิ้ง — **รุ่น Rewrite ต้องใช้สคีมาแม่แบบเดียวกับตัวอ่านไฟล์** | `frontend/src/features/samples/components/UnifiedImportForm.tsx`, `frontend/src/lib/dataImport.ts` |
| 2 | ไฟล์ Export ขาดผลตรวจสารพิษ, `screening_result`, และฟิลด์สำคัญบางส่วนเป็น `'-'` | ผู้ใช้นำไฟล์ Export ไปเทียบผลตรวจสารพิษรายชนิดใน Excel ต่อไม่ได้; คอลัมน์ `Purpose`, `Sample Type`, `Additional Info` ออกเป็น `'-'` ทุกแถว; CSV ไม่ escape `"`, ไม่มี BOM (ภาษาไทยอาจเพี้ยนใน Excel) และ `null` ออกเป็น `"null"` — **รุ่น Rewrite ส่งออกข้อมูลที่บันทึกล่าสุดครบทุกคอลัมน์และแสดง `<LOD` ตาม Q1/Q4** | `frontend/src/features/samples/components/SampleList.tsx`, `backend/samples/serializers.py` |
| 3 | ระบบลบไฟล์ดิบที่อัปโหลดออกจาก S3 ทันทีหลังนำเข้าเสร็จ | ไม่สามารถดาวน์โหลดไฟล์ดิบต้นฉบับคืนได้ — **Q1 ยืนยันแล้วว่า Export คือข้อมูลที่บันทึกไว้ล่าสุด จึงไม่ต้องเก็บไฟล์ดิบต้นฉบับ** | `backend/samples/tasks.py` (`sync_process_dashboard_import_file` บรรทัด 79-86) |
| 4 | เซลล์ว่างในไฟล์ผลตรวจถูกตีความเป็น `below LOD (0.0)` | ตรงกับลักษณะไฟล์ Excel ของแล็บที่มีเฉพาะ `LOD` กับ `0` — **Q4 ยืนยันคงพฤติกรรมนี้ในรุ่น Rewrite และให้ไฟล์ Export แสดงเป็น `"<LOD"`** (ควรสื่อสารในแม่แบบให้ชัดเจนว่าช่องสารพิษที่เว้นว่างจะถูกบันทึกเป็น `<LOD`) | `backend/samples/services/ingestion_service.py` (`is_below_lod_value` บรรทัด 213-215), `backend/samples/tests/test_bulk_import.py` |
| 5 | กติกา `Sample ID` ซ้ำไม่ตรงกันระหว่าง 3 ช่องทางนำเข้า และไม่มีปุ่มดาวน์โหลดแถวผิดพลาดใน UI | ผู้ใช้เจอพฤติกรรมต่างกัน (409 ทั้งชุด vs upsert vs ข้ามรายแถว) และ `UnifiedImportForm` ไม่ได้เชื่อม `export_failed_rows` — **Q2 ยืนยันให้ถามก่อนเขียนทับหรือข้ามและแยกความล้มเหลวรายแถว** | `backend/samples/views.py`, `backend/samples/tasks.py`, `frontend/src/features/samples/components/UnifiedImportForm.tsx` |
| 6 | Export ไม่ได้แยกสิทธิ์จากการดูรายการและไม่มี Audit Log ฝั่งเซิร์ฟเวอร์ | Export ทำงานฝั่ง Client ทั้งหมด ทำให้ `research_assistant` ส่งออก Sample ของทุกคนในแล็บได้ — **Q3 ยืนยันให้ย้ายการตรวจสิทธิ์ `sample:export_records` + ขอบเขต (`own_samples` / `lab_all_samples`) ไว้ฝั่งเซิร์ฟเวอร์** | `frontend/src/features/samples/components/SampleList.tsx`, `backend/core/permissions.py` |
| 7 | KPI `Positive Samples` ซ้ำกับ `Above Safety Threshold`, `delta` เป็น 0 คงที่, และตัวกรองหายเมื่อผลเป็น 0 | ผู้ใช้สับสนระหว่างอัตราตรวจพบกับอัตราเกินเกณฑ์ EU; ป้าย `"Real-time"` ไม่ตรงกับ Snapshot; เมื่อกรองได้ 0 ตัวอย่างแถบ `DashboardFilterBar` หายไป — **Q5 ยืนยันให้นับ `Positive Samples` จาก `> 0` และตัดการ์ดเกณฑ์ EU ออกจาก Dashboard รุ่นแรก พร้อมคงแถบตัวกรองเมื่อได้ 0 ตัวอย่าง** | `backend/samples/services/analytics_service.py`, `frontend/src/components/surveillance/SurveillanceDashboard.tsx` |
| 8 | จุดหลุดของ Small-group suppression ใน Heatmap และ Co-contamination ของ Snapshot สาธารณะ | หากทุกกลุ่มถูก suppress จนว่าง โค้ด fallback ไปเปิดเผยกลุ่มที่ `count >= 1` ใน Public Snapshot — **ต้องปิดจุดหลุดนี้เพื่อให้ Public Dashboard (Q7) ปลอดภัย** | `backend/samples/services/dashboard_payload_service.py` (`build` L178-182, `_co_contamination` L290-291, 317-318) |
| 9 | ลิงก์หน้าย่อยจาก Homepage พังทั้งหมด, ปุ่ม `Explore predictions` ดีดผู้เยี่ยมชมกลับ `/`, และโหมดภาษาไทยเขียนทับเนื้อหา Admin | ผู้เยี่ยมชมกดลิงก์ About/Projects/News/Partners/Contact แล้วเด้งกลับหน้าแรกเสมอ — **Q6 ยืนยันตัดหน้าประชาสัมพันธ์ CoE-GFS และ CMS หน้าแรกออก เหลือเฉพาะหน้าแรกแบบกระชับ** | `frontend/src/App.tsx`, `frontend/src/pages/CoEGfsPage.tsx`, `frontend/src/pages/Homepage.tsx` |
| 10 | สิทธิ์ปุ่มบน UI ไม่ตรงกับสิทธิ์ที่ Backend บังคับ | `AuthContext` นับ `head_researcher` เป็น `isAdmin` และ `SampleList` เปิดปุ่มลบให้ Role ที่ Backend ปฏิเสธ — **รุ่น Rewrite ควบคุมปุ่มบน UI จากชุด Action เดียวกับที่ Backend บังคับ** | `frontend/src/contexts/AuthContext.tsx`, `frontend/src/features/samples/components/SampleList.tsx`, `backend/samples/views.py` |

### 4.2 ความต่างระหว่างเอกสาร (README / Docs) โค้ดจริง และเทสต์

| ประเด็น | สิ่งที่เอกสารระบุ | สิ่งที่โค้ดและเทสต์ทำจริง | หลักฐาน |
|---|---|---|---|
| สิทธิ์ของ `research_assistant` และ `user` | `README.md` ระบุว่า `research_assistant` เข้าถึง `"Own samples only"` และ `user` เข้าถึง `"Own samples only, no sample creation"` | ใน `backend/core/permissions.py` (`IsOwnerOrAdmin`) ให้ `research_assistant` **อ่านได้ทั้งแล็บ** แต่แก้ไขเฉพาะของตนเอง (และ `analytics_dashboard` เห็นทั้งแล็บ ขณะที่ `statistics` กรองเฉพาะของตนตาม `test_statistics.py`), ส่วน `user` ถูกปฏิเสธ `403` ทั้งหมดบน `SampleViewSet` | `README.md` (L126-132), `backend/core/permissions.py` (L7, L80-98), `backend/samples/views.py` (L213-218), `backend/samples/tests/test_mycotoxin.py` (L246-279), `backend/samples/tests/test_statistics.py` (L47-61), `backend/samples/tests/test_dashboard_snapshot.py` (L134-160) |
| จำนวนสารพิษใน Catalog | `README.md` (L14) ระบุ 10 ชนิด และ `docs/V1/SAMPLE_IMPORT_FORMAT.md` แสดงตาราง 9 ชนิด | Backend `mycotoxin_constants.py` (`TOXIN_CHOICES`) มี 41 รายการ (มีค่าเกณฑ์ EU ใน `EU_THRESHOLDS` 6 ชนิด) และมีเทสต์ตรวจรับรอง extended panel; แต่ `frontend/src/constants/mycotoxins.ts` (`MYCOTOXIN_ALIASES`) มีเพียง 10 คีย์ | `README.md` (L14), `docs/V1/SAMPLE_IMPORT_FORMAT.md` (L64-74), `backend/samples/constants/mycotoxin_constants.py` (L3-45, L126-214), `backend/samples/tests/test_bulk_import.py`, `frontend/src/constants/mycotoxins.ts` (L114-125) |
| รูปแบบและตัวเลือก Import | `docs/V1/SAMPLE_IMPORT_FORMAT.md` ระบุชื่อปุ่ม `"Import Samples"`, มี Summary/Details tab preview, `purpose` เป็น `routine/complaint driven/target surveillance`, และ `<LOD` = `0.0` (`safe`) | UI จริงใช้ `UnifiedImportForm.tsx` ชื่อปุ่ม `"Import Data"` ไม่มี Summary/Details tab preview; `Sample.PURPOSE_CHOICES` มีเฉพาะ `research`/`customer`; ส่วน `<LOD` และเซลล์ว่างตีความเป็น `0.0` พร้อม `is_below_lod=True` | `docs/V1/SAMPLE_IMPORT_FORMAT.md` (L5, L21, L93-104), `frontend/src/features/samples/components/UnifiedImportForm.tsx` (L260-285), `backend/samples/models.py` (L47-50), `backend/samples/services/ingestion_service.py` (L213-215) |
| ความหมายของ `positive_pct` vs `detected_pct` | UI การ์ด `Positive Samples` บน Dashboard | `AnalyticsService.get_overview` ส่ง `positive_pct` เป็นค่าเดียวกับ `above_threshold_pct`, ส่วน `simulate_threshold` ใช้ `total_above` สำหรับ `positive_pct` และ `mycotoxin_results__isnull=False` สำหรับ `detected_pct` | `frontend/src/components/surveillance/SurveillanceDashboard.tsx` (L424-425), `backend/samples/services/analytics_service.py` (L160-171, L341-356), `backend/samples/tests/test_analytics.py` (L71-72) |
| การเข้าถึง `/prediction` | `Header.tsx` (`AppHeader` L57) แสดงลิงก์ `Prediction` ให้ทุกคน (`minWeight: 0`) | `App.tsx` (L87-88) และ `CoeHeader` (`Header.tsx` L186) จำกัดสิทธิ์ไว้ที่ `minRole="research_assistant"` | `frontend/src/components/Header.tsx` (L57, L186), `frontend/src/App.tsx` (L87-88) |

---

<a id="open-decisions"></a>

## 5. สรุปผลการตัดสินใจของทีม (Q1–Q7)

### 5.1 ข้อสรุปที่ยืนยันแล้ว (22 พฤศจิกายน 2026)

| รหัส | ประเด็น | มติที่ทีมยืนยัน | Story และไฟล์ที่ปรับแล้ว |
|---|---|---|---|
| **Q1** | **ความหมายและโครงสร้างของ Export** | **เลือก (A)**: ส่งออกข้อมูลที่ระบบบันทึกและประมวลผลแล้วเป็น CSV/XLSX รองรับทั้ง **Bulk Export ทั้งหมด** และ **Filter Export แค่บางส่วน** (ตามขอบเขตสิทธิ์และตัวกรอง โดยไม่ต้องเลือกรอบนำเข้า) ใช้ **ค่าล่าสุดที่บันทึกในระบบ** และไม่เก็บไฟล์ดิบต้นฉบับ | `US-EXP-01`, `US-IMP-01` ([Export.md](./Export.md), [Import.md](./Import.md)) |
| **Q2** | **วิธีจัดการ `Sample ID` ซ้ำเมื่อนำเข้า** | **เลือก (A) แบบถามก่อนตัดสินใจ**: โหมดลงทะเบียน Sample ใหม่เมื่อพบ `Sample ID` ซ้ำให้ **ถามผู้ใช้ก่อนว่าจะเขียนทับหรือข้ามรหัสที่ซ้ำ** (หากเลือกเขียนทับต้องตรวจสิทธิ์ `sample:import_results` ในขอบเขตของ Sample เดิมทีละรหัส) ส่วนโหมดอัปเดตผลตรวจเขียนทับเฉพาะสารพิษที่ส่งมาในไฟล์ และแยกความล้มเหลวรายแถว | `US-IMP-01`, `US-IMP-02`, `US-IMP-03` ([Import.md](./Import.md)) |
| **Q3** | **ชุด Role และขอบเขตข้อมูลใน MVP** | รุ่น MVP ใช้ **3 Role** คือ **`Administrator`**, **`Researcher`**, **`Guest`** โดย `Guest` = ผู้เยี่ยมชมที่ไม่ได้เข้าสู่ระบบ (เปลี่ยนชื่อ Actor จาก `Public Visitor`) ขอบเขตข้อมูลทั้ง 4 งาน (ดูยอด Dashboard ภายใน, ดูรายการ, อัปเดตผล, ส่งออก): `Researcher` = **เฉพาะ Sample ของตน (`own_samples`)**, `Administrator` = **ทั้งแล็บ (`lab_all_samples`)** โดยยังแยกสิทธิ์แบบ Action + Data Scope เพื่อรองรับ `Custom Role (Future)` ภายหลัง | `US-DASH-01..02`, `US-EXP-01..02`, `US-IMP-01..02`, `US-HOME-01..02` ([PermissionMatrix](../PermissionMatrix/README.md)) |
| **Q4** | **ช่องว่าง (Empty Cell) เทียบกับ `<LOD`** | **เลือก (B)**: ช่องว่างในคอลัมน์สารพิษตีความเป็น **`<LOD`** (`0.0`, `is_below_lod=True`) ตามลักษณะไฟล์ Excel ของแล็บที่มีเฉพาะ `LOD` กับ `0` และในไฟล์ Export ให้แสดงค่าต่ำกว่า LOD เป็นข้อความ **`"<LOD"`** | `US-IMP-01`, `US-IMP-02`, `US-EXP-01`, `US-DASH-01` ([Import.md](./Import.md), [Export.md](./Export.md)) |
| **Q5** | **นิยาม KPI "Positive Samples" และเกณฑ์ EU** | Default คือ **`> 0`** (`Positive Samples` นับจาก Sample ที่มีผลตรวจสารพิษ `> 0`) และ **ตัดการ์ดและตัวชี้วัดที่อิงเกณฑ์ EU (`Above Safety Threshold`, `Risk Level`) ออกจาก Dashboard รุ่นแรกทั้งหมด** | `US-DASH-01`, `US-DASH-02`, `US-DASH-04`, `US-EXP-01` ([Dashboard.md](./Dashboard.md), [Export.md](./Export.md)) |
| **Q6** | **เป้าหมายของ Homepage รุ่นแรก** | **เลือก (A)**: หน้าแรกแบบกระชับ (แนะนำระบบ + สลับภาษา TH/EN + ปุ่มไป Dashboard + ปุ่มเข้าสู่ระบบ + ทางลัดงานแล็บตามสิทธิ์) ไม่รวมหน้าประชาสัมพันธ์ CoE-GFS และ **เลื่อน `US-HOME-03` (CMS แก้ไขเนื้อหาหน้าแรก) ไปหลังรุ่นแรก** | `US-HOME-01`, `US-HOME-02`, `US-HOME-03` ([Homepage.md](./Homepage.md)) |
| **Q7** | **ฟีเจอร์เพิ่มเติมบน Dashboard รุ่นแรก** | 1) **เปิด Public Dashboard (`US-DASH-04`)** ให้ `Guest` ดูได้โดยไม่ต้องเข้าสู่ระบบ พร้อม small-group suppression (`min_group_size = 5`)<br>2) **เลื่อน Threshold Simulation (`US-DASH-03`)** ไปหลังรุ่นแรก<br>3) **รวมกราฟสภาพอากาศ NASA POWER** ไว้ใน Dashboard รุ่นแรก | `US-DASH-01`, `US-DASH-02`, `US-DASH-03`, `US-DASH-04` ([Dashboard.md](./Dashboard.md)) |

<a id="follow-ups"></a>

### 5.2 ประเด็นย่อยที่ยังรอยืนยันเพิ่มเติม (ไม่ปิดกั้นการเริ่มออกแบบ)

การดาวน์โหลดรายงานแถวผิดและ Audit Log การส่งออกยังเป็นข้อเสนอ เอกสาร API และ Tech Stack ระบุวิธีรองรับไว้เพื่อประเมินงาน

| หัวข้อ | ข้อเสนอตั้งต้น | Story / เอกสารที่เกี่ยวข้อง |
|---|---|---|
| เจ้าของ Sample เก่าที่ไม่มี `recorded_by` ตอนย้ายข้อมูล | ให้ `Administrator` กำหนดเจ้าของก่อนย้ายข้อมูล และระหว่างที่ยังไม่ได้กำหนดให้เห็นได้เฉพาะ `Administrator` | [Permission Matrix](../PermissionMatrix/README.md#q3) |
| ปุ่มดาวน์โหลดรายงานแถวที่นำเข้าไม่สำเร็จ | เปิดให้ผู้ใช้ดาวน์โหลด CSV เฉพาะแถวที่ผิดหรือถูกข้ามจากรอบที่ตนนำเข้า (`US-IMP-03`) | [Import.md](./Import.md#us-imp-03) |
| ค่าความเข้มข้นติดลบในไฟล์ CSV นำเข้าผล | ปฏิเสธแถวที่มีค่าความเข้มข้น `< 0` และรายงานใน `failed_rows` (แก้จุดหลุดของระบบเดิมที่รับ `-1`) | [Import.md](./Import.md#us-imp-02) |
| Audit Log ฝั่งเซิร์ฟเวอร์ของการส่งออก | บันทึกผู้ส่งออก เวลา เงื่อนไขตัวกรอง และจำนวน Sample ทุกครั้งที่ส่งออกสำเร็จ | [Export.md](./Export.md#us-exp-02) |
| การแสดง `screening_result` ที่ไม่มีผลรายสาร | สูตร Q5 นับหนึ่งรหัสต่อ Sample และนับ Positive เมื่อมีผลรายสาร `> 0` ส่วนผลคัดกรองอย่างเดียวเก็บเป็นข้อมูลประกอบ หากแล็บต้องการตัวชี้วัดผลคัดกรองให้กำหนดเพิ่มแยกต่างหาก | [Dashboard.md](./Dashboard.md#us-dash-01) · [สูตรและกรณีตรวจรับ](../APIContract/README.md#dashboard-counts) |
| คอลัมน์ `Risk Level` ในไฟล์ Export รุ่นแรก | ตัดคอลัมน์ `Risk Level` ที่อิงเกณฑ์ EU ออกจากไฟล์ส่งออกรุ่นแรกให้สอดคล้องกับ Q5 (หากแล็บต้องการให้แจ้งเพิ่ม) | [Export.md](./Export.md#us-exp-01) |
