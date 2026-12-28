# User Stories สำหรับ AgriScan Pro รุ่น Rewrite (เอกสารภาพรวมและสารบัญ)

> **สถานะเอกสาร**: ฉบับปรับปรุงตามข้อสรุป Q1–Q7 (22 พฤศจิกายน 2026) และมติเจ้าของระบบเรื่องบทบาท (26 ธันวาคม 2026) กับ Snapshot สาธารณะ (27 ธันวาคม 2026)  
> **ขอบเขตการตรวจสอบหลักฐาน**: อ้างอิงจากการไล่อ่านโค้ด เส้นทางใช้งานจริง และไฟล์เทสต์ใน repository ณ ปัจจุบัน (ยังไม่ได้รันชุดทดสอบจริง)  
> รหัส Story เชื่อมกับแผนภาพและตารางสิทธิ์ฉบับ MVP [Use Case Diagram และผลตรวจ User Story](../UseCaseDiagram/README.md) · [Permission Matrix](../PermissionMatrix/README.md#matrix)

---

## 1. เป้าหมายและขอบเขตรุ่นแรก

### 1.1 เป้าหมายของเอกสาร
เอกสารชุดนี้จัดทำขึ้นเพื่อให้ **คนในแล็บ เจ้าของผลิตภัณฑ์ (Product Owner) และทีมพัฒนา** ใช้ยึดเป็นความต้องการและขอบเขตมาตรฐานของระบบ **AgriScan Pro รุ่น Rewrite (MVP)** ก่อนเข้าสู่ขั้นตอนออกแบบและพัฒนา โดยยึดพฤติกรรมจากเส้นทางใช้งานจริงของระบบเดิมเป็นหลักฐาน ระบุจุดที่เอกสาร โค้ด และเทสต์ทำงานไม่ตรงกัน และบันทึกข้อสรุปการตัดสินใจ Q1–Q7 ไว้อย่างชัดเจน

### 1.2 ขอบเขตที่ยืนยันในรุ่นแรก (MVP)
ตามข้อตกลงของทีมและมติ Q1–Q7 (`[ทีมยืนยัน]`) โดยข้อ 2 และ 4 ปรับตามมติเจ้าของระบบในวันที่ 26–27 ธันวาคม 2026:
1. **การนำเข้าและส่งออกข้อมูลตัวอย่าง (Import & Export)**:
   - นำเข้า Sample และผลตรวจจาก CSV/XLSX โดยเมื่อพบ `Sample ID` ซ้ำในโหมดลงทะเบียนใหม่ ระบบจะถามผู้ใช้ก่อนว่าจะเขียนทับหรือข้าม (Q2) และตีความช่องว่างในคอลัมน์สารพิษเป็น `<LOD` ตามไฟล์ Excel ของแล็บ (Q4) → [Import.md](./Import.md)
   - ส่งออกข้อมูลที่ระบบบันทึกไว้ล่าสุดแบบ Bulk ทั้งหมด (ตามขอบเขตสิทธิ์) หรือแบบ Filter เฉพาะบางส่วนเป็น CSV/XLSX โดยแสดงค่าต่ำกว่า LOD เป็น `"<LOD"` และเทียบย้อนกลับด้วย `Sample ID` เดียวกันได้ (Q1, Q4) → [Export.md](./Export.md)
2. **แดชบอร์ดสรุปผล (Dashboard)**:
   - Dashboard ภายในสำหรับสี่บทบาทงานแล็บ (`Administrator`, `Head researcher`, `Researcher`, `Research assistant`) ที่เห็นข้อมูลทั้งแล็บ (`lab_all_samples`) พร้อมตัวกรองและ **กราฟสภาพอากาศ NASA POWER** (Q7; ขอบเขตตามมติเจ้าของระบบ 26 ธันวาคม 2026)
   - **Public Dashboard** สำหรับ `Guest` แบบไม่ต้องเข้าสู่ระบบ (รวมถึง `General user` ที่เข้าสู่ระบบแต่ไม่มี `dashboard:view_internal`) แสดงยอดสรุปทุกขนาดกลุ่มและไม่เปิดเผยข้อมูลรายตัวอย่าง โดยไม่ปกปิดกลุ่มเล็กอีกต่อไป (Q7 เปิด Public Dashboard; มติเจ้าของระบบ 27 ธันวาคม 2026 แทนที่การปกปิดกลุ่มเล็ก)
   - นิยาม `Positive Samples` นับจากค่าสารพิษ `> 0` และ **ไม่รวมการ์ดหรือตัวชี้วัดที่อิงเกณฑ์ EU Safety Threshold** ในรุ่นแรก (Q5) → [Dashboard.md](./Dashboard.md)
3. **หน้าแรกของระบบ (Homepage)**:
   - หน้าแรกแบบกระชับ: แนะนำระบบ, สลับภาษา TH/EN, ปุ่มไป Dashboard, ปุ่มเข้าสู่ระบบ และทางลัดไปยังพื้นที่ทำงานตามสิทธิ์ (Q6) → [Homepage.md](./Homepage.md)
4. **การควบคุมสิทธิ์แบบจัดชุดสิทธิ์ (Permission-Based RBAC)**:
   - รุ่น MVP ใช้ 5 บทบาทบัญชีคือ **`administrator`** (`Administrator`, ผู้ดูแลระบบ), **`head_researcher`** (`Head researcher`, หัวหน้านักวิจัย), **`researcher`** (`Researcher`, นักวิจัย), **`research_assistant`** (`Research assistant`, ผู้ช่วยวิจัย) และ **`user`** (`General user`, ผู้ใช้ทั่วไป) รวมกับ **`guest`** (`Guest`, ผู้เยี่ยมชมที่ไม่ได้เข้าสู่ระบบ ไม่ใช่บทบาทบัญชี) บน 14 actions (มติเจ้าของระบบ 26 ธันวาคม 2026 แทนที่ชุด 3 บทบาทของ Q3)
   - ขอบเขตข้อมูลปัจจุบัน: ทั้ง 4 บทบาทงานแล็บดูรายการ/รายละเอียด, ส่งออก และดู Dashboard ภายในด้วย `lab_all_samples` และสร้าง/นำเข้า Sample ใหม่ในชื่อตน ส่วนแก้ไขและนำเข้าผลหรือเขียนทับ (`sample:edit`, `sample:import_results`) ทำได้ `lab_all_samples` สำหรับ `Administrator`, `Head researcher`, `Researcher` แต่ `Research assistant` ทำได้เฉพาะ Sample ที่ตนบันทึก (`own_samples`, นอกขอบเขตได้ `403 SCOPE_FORBIDDEN` หรือแถว `SCOPE_FORBIDDEN` ในไฟล์); `Administrator` เพียงคนเดียวที่ลบ Sample, อนุมัติขั้นตอน, ถอยขั้นล่าสุด (`sample:reverse_process`), จัดการบัญชี (`user:manage`) และอ่าน activity log (`audit:view`); `General user` เข้าถึงเฉพาะหน้าแรก คู่มือ Public Dashboard และบัญชีของตน ส่วน `Guest` เข้าถึงหน้าแรก คู่มือ และ Public Dashboard
   - ระบบยังแยกสิทธิ์ตาม **Action + Data Scope** โดยแยกสิทธิ์ดูยอดสรุปออกจากสิทธิ์ส่งออกรายตัวอย่าง เพื่อให้เพิ่ม `Custom Role (Future)` ได้หลังรุ่นแรก → [Permission Matrix](../PermissionMatrix/README.md#matrix)

กรณีตรวจรับร่วมใช้ `LAB-2026-001` ที่นักวิจัย A ลงทะเบียนจาก Central/Bangkok ให้ Administrator แก้ผลหนึ่งสาร แล้วตรวจ Export และ Dashboard ภายในที่บทบาทงานแล็บทุกบทบาทเห็นข้อมูลทั้งแล็บ (เดิมกรณีนี้ตรวจการแยกขอบเขตของตนกับของแล็บ) [กรณีตรวจรับ](../agent.md#first-flow)

### 1.3 นอกขอบเขตของรุ่นแรก

- **ฟีเจอร์ที่ทีมเลื่อนไปหลังรุ่นแรกตามมติ Q1, Q3, Q6, Q7**:
  - การแก้ไขและเผยแพร่เนื้อหาหน้าแรกผ่าน CMS (`US-HOME-03` / `homepage:edit`) และหน้าประชาสัมพันธ์ CoE-GFS (`/about`, `/projects`, `/publications`, `/news`, `/partners`, `/contact`) (Q6)
  - การจำลองเกณฑ์ความปลอดภัยสารพิษ (`US-DASH-03` / `dashboard:simulate_threshold`) (Q7)
  - การ์ดและตัวชี้วัดที่อิงเกณฑ์ความปลอดภัย EU (`Above Safety Threshold`, `Risk Level`) บน Dashboard (Q5)
  - การจัดเก็บและดาวน์โหลดไฟล์ดิบต้นฉบับที่อัปโหลด (Q1)
  - การสร้างและกำหนดสิทธิ์ `Custom Role (Future)` ในหน้าจอ MVP (Q3 — ออกแบบสถาปัตยกรรมรองรับไว้)
- **โมดูลเดิมที่อยู่นอกขอบเขตหลักรุ่นแรก**: ระบบคาดการณ์ความเสี่ยงด้วย ML (`/prediction`), การแจ้งเตือนเชิงลึก (`/notifications`) และการแก้ไขข้อมูลรายช่องแบบ manual เต็มรูปแบบ

### 1.4 รหัสมาตรฐานและป้ายกำกับที่มาของกติกา
- **รหัสและชื่อมาตรฐาน**: รหัส Story เป็นค่ามาตรฐานคงที่ และชื่อ Actor ใช้ตามตารางข้อ 2.1 (ขยายชุด Actor ตามมติเจ้าของระบบ 26 ธันวาคม 2026) เพื่อใช้ร่วมกับ Use Case Diagram และ Permission Matrix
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
| `Administrator` (`administrator`) | ผู้ดูแลระบบ | นำเข้า, ลงทะเบียน, แก้ไข, ดู, ส่งออก และดู Dashboard ภายในของ Sample ได้ **ทั้งแล็บ (`lab_all_samples`)** และเป็น Role เดียวที่ลบ Sample, อนุมัติขั้นตอน, ถอยขั้นล่าสุด (`sample:reverse_process`), จัดการบัญชี (`user:manage`, สร้างบัญชีใหม่โดยไม่มี self-registration) และดู activity log (`audit:view`) | **MVP** · `[ทีมยืนยัน]` (Q3 และมติเจ้าของระบบ 26 ธันวาคม 2026) |
| `Head researcher` (`head_researcher`) | หัวหน้านักวิจัย | สิทธิ์เท่ากับ `Researcher`: นำเข้าและลงทะเบียน Sample ในชื่อตน แก้ไขและนำเข้าผลตรวจได้ **ทุก Sample ของแล็บ (`lab_all_samples`)** ดู ส่งออก และดู Dashboard ภายในของ Sample ทั้งแล็บ | **MVP** · มติเจ้าของระบบ 26 ธันวาคม 2026 |
| `Researcher` (`researcher`) | นักวิจัย | นำเข้าและลงทะเบียน Sample ในชื่อตน แก้ไขและนำเข้าผลตรวจได้ **ทุก Sample ของแล็บ (`lab_all_samples`)** ดู ส่งออก และดู Dashboard ภายในของ Sample ทั้งแล็บ (Q3 เคยจำกัดขอบเขตไว้เฉพาะ Sample ของตน ถูกแทนที่เมื่อ 26 ธันวาคม 2026) | **MVP** · มติเจ้าของระบบ 26 ธันวาคม 2026 |
| `Research assistant` (`research_assistant`) | ผู้ช่วยวิจัย | ดู ส่งออก และดู Dashboard ภายในของ Sample **ทั้งแล็บ (`lab_all_samples`)** นำเข้าและลงทะเบียน Sample ใหม่ในชื่อตน แต่แก้ไข, เขียนทับ และนำเข้าผลตรวจได้เฉพาะ Sample ที่ตนบันทึก (**`own_samples`**, `recorded_by_id = actor.UserID`, นอกขอบเขตได้ `403 SCOPE_FORBIDDEN` หรือแถว `SCOPE_FORBIDDEN` ใน import) | **MVP** · มติเจ้าของระบบ 26 ธันวาคม 2026 |
| `General user` (`user`) | ผู้ใช้ทั่วไป | บัญชีที่เข้าสู่ระบบแล้วแต่ไม่มีสิทธิ์งานแล็บ: เปิดได้เฉพาะหน้าแรก คู่มือ (รวม `/guide/api`) Public Dashboard (`/dashboard` แสดงยอดสรุปสาธารณะ) และบัญชีของตน (`/account`) เรียก API ภายในได้ `403 INSUFFICIENT_PERMISSION` | **MVP** · มติเจ้าของระบบ 26 ธันวาคม 2026 |
| `Guest` (`guest`) | ผู้เยี่ยมชม | ผู้ใช้ที่ยังไม่ได้เข้าสู่ระบบ **ไม่ใช่บทบาทบัญชี** (เดิมเรียก `Public Visitor`) เปิดได้เฉพาะหน้าแรก คู่มือ และ Public Dashboard แบบยอดสรุปรวมทุกขนาดกลุ่มที่ไม่เปิดเผยข้อมูลรายตัวอย่าง เรียก API ภายในได้ `401 MISSING_TOKEN` | **MVP** · `[ทีมยืนยัน]` (Q3, Q7 และมติ 26–27 ธันวาคม 2026) |
| `Custom Role (Future)` | บทบาทใหม่ในอนาคต | Role ที่ทีมสามารถสร้างเพิ่มได้หลังรุ่นแรกโดยประกอบจากชุดสิทธิ์ย่อย (เช่น *Lab Viewer* ที่ดูเฉพาะยอดสรุปแต่ส่งออกไม่ได้ หรือ *Data Entry* ที่นำเข้าได้อย่างเดียว) | **หลัง MVP** · `[ทีมยืนยัน]` (Q3) |

> **ข้อสังเกตจากระบบเดิม (`[พบในระบบเดิม]`)**: ระบบเดิมใช้ Role แบบลำดับขั้นตายตัว 6 ระดับใน `backend/accounts/constants.py` (`ROLE_CHOICES`, `USER_ROLE_WEIGHTS`) และ `frontend/src/types/user.ts` (`USER_ROLE_WEIGHT`) ได้แก่ `admin` (100), `head_researcher` (80), `researcher` (60), `research_assistant` (40), `user` (20) และ `guest` (0) โดยตรวจสิทธิ์ผ่าน `backend/core/permissions.py` (`IsAdmin`, `IsAdminOrHeadResearcher`, `IsAdminOrResearchRole`, `IsOwnerOrAdmin`) รุ่น Rewrite เปลี่ยนเป็นการตรวจตาม **Action Permission + Data Scope** เมื่อเริ่มออกแบบ (22 พฤศจิกายน 2026) เคยเลือก 3 Role (`Administrator`, `Researcher`, `Guest`) ซึ่งถูกแทนที่เมื่อ 26 ธันวาคม 2026 ด้วย 5 บทบาทบัญชีพร้อม `guest` โดย `00009_legacy_roles.sql` ขยายค่าที่อนุญาตใน `users_role_check` บัญชีเดิมที่เป็น `researcher` จึงยังคงเป็น `researcher` การเพิ่ม `Custom Role (Future)` ยังคงเลื่อนไปหลังรุ่นแรก

### 2.2 การแยกสิทธิ์ตามการกระทำ (Action) และขอบเขตข้อมูล (Data Scope)

ระบบแยกสิทธิ์ตามการกระทำและขอบเขตข้อมูลเพื่อให้สิทธิ์ดูยอดสรุปกับสิทธิ์ส่งออกรายตัวอย่างเป็นอิสระต่อกัน (`[ทีมยืนยัน]`):

| หมวดงาน | รหัส Action | การกระทำของผู้ใช้ | ขอบเขตข้อมูลใน MVP (ปัจจุบัน) | สถานะรุ่นแรก |
|---|---|---|---|---|
| Homepage | `homepage:view_public` | เข้าชมหน้าแรกและทางเข้าสาธารณะ | ทั้ง 5 บทบาทบัญชีและ `Guest` = `public` | **MVP** |
| Dashboard | `dashboard:view_public` | ดูยอดสรุปสาธารณะทุกขนาดกลุ่มที่ไม่มีข้อมูลรายตัวอย่าง | ทั้ง 5 บทบาทบัญชีและ `Guest` = `public_aggregate` (ไม่ปกปิดกลุ่มเล็กตามมติ 27 ธันวาคม 2026) | **MVP** (Q7) |
| Import | `sample:import_create` | ดาวน์โหลดแม่แบบและนำเข้า Sample ใหม่แบบกลุ่ม | 4 บทบาทงานแล็บ = `own_samples` (สร้างในชื่อตน `recorded_by_id`) | **MVP** |
| Import | `sample:import_results` | นำเข้า/อัปเดตผลตรวจสารพิษ หรือเขียนทับ Sample ที่มีอยู่ | `Administrator`, `Head researcher`, `Researcher` = `lab_all_samples` · `Research assistant` = `own_samples` (แถวนอกขอบเขต `SCOPE_FORBIDDEN`) | **MVP** |
| Sample | `sample:create` | ลงทะเบียน Sample ทีละตัว | 4 บทบาทงานแล็บ = สร้างในชื่อตน (`recorded_by_id`) | **MVP** |
| Sample | `sample:edit` | แก้ไขข้อมูล Sample และผลตรวจทีละตัว | `Administrator`, `Head researcher`, `Researcher` = `lab_all_samples` · `Research assistant` = `own_samples` (นอกขอบเขต `403 SCOPE_FORBIDDEN`) | **MVP** |
| Sample | `sample:delete` | ลบ Sample ทีละตัวหรือหลายตัว | `Administrator` = `lab_all_samples` | **MVP** |
| Sample | `sample:advance_process` | อนุมัติขั้นตอนถัดไปของ Sample | `Administrator` = `lab_all_samples` | **MVP** |
| Sample | `sample:reverse_process` | ถอยขั้นล่าสุดของ Sample | `Administrator` = `lab_all_samples` | **MVP** |
| Import/View | `sample:view_list_detail` | ดูตารางและรายละเอียด Sample รายตัวอย่าง | 4 บทบาทงานแล็บ = `lab_all_samples` | **MVP** |
| Export | `sample:export_records` | **ส่งออกข้อมูล Sample และผลตรวจรายตัวอย่าง** *(แยกจากสิทธิ์ดูยอดสรุป)* | 4 บทบาทงานแล็บ = `lab_all_samples` | **MVP** |
| Dashboard | `dashboard:view_internal` | ดูยอดสรุปบน Dashboard ภายในพร้อมตัวกรองและกราฟ NASA POWER | 4 บทบาทงานแล็บ = `lab_all_samples` | **MVP** |
| Users | `user:manage` | จัดการบัญชีผู้ใช้และสร้างบัญชีใหม่ | `Administrator` = `all_accounts` | **MVP** |
| Audit | `audit:view` | อ่าน activity log | `Administrator` = `all_accounts` | **MVP** |
| Homepage | `homepage:edit` | แก้ไข/คืนค่าข้อความบนหน้าแรก | เสนอให้ `Administrator` เมื่อเปิดใช้ | **เลื่อนไปหลังรุ่นแรก** (Q6) |
| Dashboard | `dashboard:simulate_threshold` | ทดลองจำลองเกณฑ์ความปลอดภัยบน Dashboard | ต้องใช้ร่วมกับ `dashboard:view_internal` เมื่อเปิดใช้ | **เลื่อนไปหลังรุ่นแรก** (Q7) |

---

## 3. สารบัญ User Stories แยกตามไฟล์

รายละเอียดประโยค **"ในฐานะ… ฉันต้องการ… เพื่อ…"**, Acceptance Criteria แบบ **Given / When / Then** และหลักฐานจากระบบเดิมของแต่ละ Story อยู่ในไฟล์แยกตามกลุ่มด้านล่าง:

| กลุ่มงาน | รหัส Story | ชื่อ Story (คำกริยา) | Actor หลัก | สถานะและที่มา | เอกสารรายละเอียด |
|---|---|---|---|---|---|
| Homepage | `US-HOME-01` | เข้าชมหน้าแรกและเข้าถึงข้อมูลภาพรวมของแพลตฟอร์ม | `Guest` | **MVP** · `[ทีมยืนยัน]` | [Homepage.md](./Homepage.md#us-home-01) |
| Homepage | `US-HOME-02` | เข้าสู่ระบบและเปิดทางลัดไปยังพื้นที่ทำงานตามสิทธิ์จากหน้าแรก | `Administrator`, `Head researcher`, `Researcher`, `Research assistant`, `General user` | **MVP** · `[ทีมยืนยัน]` + `[พบในระบบเดิม]` | [Homepage.md](./Homepage.md#us-home-02) |
| Homepage | `US-HOME-03` | แก้ไขและเผยแพร่เนื้อหาข้อความบนหน้าแรก | `Administrator` | `[เลื่อนไปหลังรุ่นแรก]` (Q6) | [Homepage.md](./Homepage.md#us-home-03) |
| Import | `US-IMP-01` | ดาวน์โหลดแม่แบบและนำเข้าข้อมูล Sample ใหม่แบบกลุ่ม | `Administrator`, `Head researcher`, `Researcher`, `Research assistant` | **MVP** · `[ทีมยืนยัน]` + `[พบในระบบเดิม]` | [Import.md](./Import.md#us-imp-01) |
| Import | `US-IMP-02` | นำเข้าและอัปเดตผลตรวจสารพิษให้ Sample ที่มีอยู่ในระบบ | `Administrator`, `Head researcher`, `Researcher`, `Research assistant` | **MVP** · `[ทีมยืนยัน]` + `[พบในระบบเดิม]` + `[ข้อเสนอรอยืนยัน]` | [Import.md](./Import.md#us-imp-02) |
| Import | `US-IMP-03` | จัดการรหัส Sample ซ้ำและดาวน์โหลดรายงานแถวที่นำเข้าไม่สำเร็จ | `Administrator`, `Head researcher`, `Researcher`, `Research assistant` | **MVP** · `[ทีมยืนยัน]` + `[พบในระบบเดิม]` + `[ข้อเสนอรอยืนยัน]` | [Import.md](./Import.md#us-imp-03) |
| Export | `US-EXP-01` | ส่งออกข้อมูล Sample และผลตรวจที่นำเข้าเป็นไฟล์ CSV/XLSX ที่เทียบย้อนกลับได้ | `Administrator`, `Head researcher`, `Researcher`, `Research assistant` | **MVP** · `[ทีมยืนยัน]` | [Export.md](./Export.md#us-exp-01) |
| Export | `US-EXP-02` | ควบคุมสิทธิ์และขอบเขตข้อมูลในการส่งออกรายตัวอย่างแยกจากการดูยอดสรุป | `Administrator`, `Custom Role (Future)` | **MVP** · `[ทีมยืนยัน]` + `[ข้อเสนอรอยืนยัน]` | [Export.md](./Export.md#us-exp-02) |
| Dashboard | `US-DASH-01` | ดูยอดสรุปภาพรวมของ Sample และกราฟสภาพอากาศ NASA POWER บน Dashboard ภายใน | `Administrator`, `Head researcher`, `Researcher`, `Research assistant` | **MVP** · `[ทีมยืนยัน]` + `[พบในระบบเดิม]` + `[ข้อเสนอรอยืนยัน]` | [Dashboard.md](./Dashboard.md#us-dash-01) |
| Dashboard | `US-DASH-02` | กรองและเจาะดูข้อมูลสรุปบน Dashboard ตามช่วงเวลา พื้นที่ และชนิดสินค้า | `Administrator`, `Head researcher`, `Researcher`, `Research assistant` | **MVP** · `[ทีมยืนยัน]` + `[พบในระบบเดิม]` | [Dashboard.md](./Dashboard.md#us-dash-02) |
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
| `US-DASH-04` | `UC-DASH-04` | ไม่มี API ของ Go: อ่าน `manifest.json` และ `versions/<id>.json` จาก URL ใน `VITE_SNAPSHOT_URL` | `internal/snapshot` (คำสั่ง `agriscan snapshot publish`) | `/dashboard` (Guest) | `internal/snapshot/*_test.go`, `snapshotApi.test.ts`, `PublicDashboardPage.test.tsx` |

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
| 6 | Export ไม่ได้แยกสิทธิ์จากการดูรายการและไม่มี Audit Log ฝั่งเซิร์ฟเวอร์ | Export ทำงานฝั่ง Client ทั้งหมด ทำให้ `research_assistant` ส่งออก Sample ของทุกคนในแล็บได้โดยไม่มีสิทธิ์เฉพาะ — **Q3 ยืนยันให้ย้ายการตรวจสิทธิ์ `sample:export_records` ไว้ฝั่งเซิร์ฟเวอร์พร้อม Data Scope และ Audit Log (ต่อมามติเจ้าของระบบ 26 ธันวาคม 2026 กำหนดขอบเขต `lab_all_samples` ให้ทั้ง 4 บทบาทงานแล็บรวมถึง `research_assistant` ส่วน `user` ได้ `403 INSUFFICIENT_PERMISSION` และ `guest` ได้ `401 MISSING_TOKEN`)** | `frontend/src/features/samples/components/SampleList.tsx`, `backend/core/permissions.py` |
| 7 | KPI `Positive Samples` ซ้ำกับ `Above Safety Threshold`, `delta` เป็น 0 คงที่, และตัวกรองหายเมื่อผลเป็น 0 | ผู้ใช้สับสนระหว่างอัตราตรวจพบกับอัตราเกินเกณฑ์ EU; ป้าย `"Real-time"` ไม่ตรงกับ Snapshot; เมื่อกรองได้ 0 ตัวอย่างแถบ `DashboardFilterBar` หายไป — **Q5 ยืนยันให้นับ `Positive Samples` จาก `> 0` และตัดการ์ดเกณฑ์ EU ออกจาก Dashboard รุ่นแรก พร้อมคงแถบตัวกรองเมื่อได้ 0 ตัวอย่าง** | `backend/samples/services/analytics_service.py`, `frontend/src/components/surveillance/SurveillanceDashboard.tsx` |
| 8 | ลิงก์หน้าย่อยจาก Homepage พังทั้งหมด, ปุ่ม `Explore predictions` ดีดผู้เยี่ยมชมกลับ `/`, และโหมดภาษาไทยเขียนทับเนื้อหา Admin | ผู้เยี่ยมชมกดลิงก์ About/Projects/News/Partners/Contact แล้วเด้งกลับหน้าแรกเสมอ — **Q6 ยืนยันตัดหน้าประชาสัมพันธ์ CoE-GFS และ CMS หน้าแรกออก เหลือเฉพาะหน้าแรกแบบกระชับ** | `frontend/src/App.tsx`, `frontend/src/pages/CoEGfsPage.tsx`, `frontend/src/pages/Homepage.tsx` |
| 9 | สิทธิ์ปุ่มบน UI ไม่ตรงกับสิทธิ์ที่ Backend บังคับ | `AuthContext` นับ `head_researcher` เป็น `isAdmin` และ `SampleList` เปิดปุ่มลบให้ Role ที่ Backend ปฏิเสธ — **รุ่น Rewrite ควบคุมปุ่มบน UI จากชุด Action เดียวกับที่ Backend บังคับ** | `frontend/src/contexts/AuthContext.tsx`, `frontend/src/features/samples/components/SampleList.tsx`, `backend/samples/views.py` |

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

ตารางนี้คงมติเดิมของวันที่ 22 พฤศจิกายน 2026 ไว้และระบุคำว่าแทนที่พร้อมวันที่ไว้ในแถวที่มีมติของเจ้าของระบบมาทับ: Q3 (ชุด Role และขอบเขตข้อมูล) ถูกแทนที่เมื่อ 26 ธันวาคม 2026 ส่วนการปกปิดกลุ่มเล็กในข้อ 1 ของ Q7 ถูกแทนที่เมื่อ 27 ธันวาคม 2026

| รหัส | ประเด็น | มติที่ทีมยืนยัน | Story และไฟล์ที่ปรับแล้ว |
|---|---|---|---|
| **Q1** | **ความหมายและโครงสร้างของ Export** | **เลือก (A)**: ส่งออกข้อมูลที่ระบบบันทึกและประมวลผลแล้วเป็น CSV/XLSX รองรับทั้ง **Bulk Export ทั้งหมด** และ **Filter Export แค่บางส่วน** (ตามขอบเขตสิทธิ์และตัวกรอง โดยไม่ต้องเลือกรอบนำเข้า) ใช้ **ค่าล่าสุดที่บันทึกในระบบ** และไม่เก็บไฟล์ดิบต้นฉบับ | `US-EXP-01`, `US-IMP-01` ([Export.md](./Export.md), [Import.md](./Import.md)) |
| **Q2** | **วิธีจัดการ `Sample ID` ซ้ำเมื่อนำเข้า** | **เลือก (A) แบบถามก่อนตัดสินใจ**: โหมดลงทะเบียน Sample ใหม่เมื่อพบ `Sample ID` ซ้ำให้ **ถามผู้ใช้ก่อนว่าจะเขียนทับหรือข้ามรหัสที่ซ้ำ** (หากเลือกเขียนทับต้องตรวจสิทธิ์ `sample:import_results` ในขอบเขตของ Sample เดิมทีละรหัส) ส่วนโหมดอัปเดตผลตรวจเขียนทับเฉพาะสารพิษที่ส่งมาในไฟล์ และแยกความล้มเหลวรายแถว | `US-IMP-01`, `US-IMP-02`, `US-IMP-03` ([Import.md](./Import.md)) |
| **Q3** | **ชุด Role และขอบเขตข้อมูลใน MVP** | มติเดิม 22 พฤศจิกายน 2026: รุ่น MVP ใช้ **3 Role** คือ **`Administrator`**, **`Researcher`**, **`Guest`** โดย `Guest` = ผู้เยี่ยมชมที่ไม่ได้เข้าสู่ระบบ (เปลี่ยนชื่อ Actor จาก `Public Visitor`) ขอบเขตข้อมูลทั้ง 4 งาน (ดูยอด Dashboard ภายใน, ดูรายการ, อัปเดตผล, ส่งออก): `Researcher` = **เฉพาะ Sample ของตน (`own_samples`)**, `Administrator` = **ทั้งแล็บ (`lab_all_samples`)** โดยยังแยกสิทธิ์แบบ Action + Data Scope เพื่อรองรับ `Custom Role (Future)` ภายหลัง<br>**ถูกแทนที่โดยมติเจ้าของระบบ 26 ธันวาคม 2026 (แทนมติ 22 พฤศจิกายน 2026 เรื่องชุด Role และขอบเขตของนักวิจัย):** ใช้ 5 บทบาทบัญชี (`administrator`, `head_researcher`, `researcher`, `research_assistant`, `user`) และ `guest` สำหรับผู้ที่ไม่ได้เข้าสู่ระบบ (ไม่ใช่บทบาทบัญชี) ทั้ง 4 บทบาทงานแล็บ (`administrator`, `head_researcher`, `researcher`, `research_assistant`) ดูรายการ/รายละเอียด ส่งออก และดู Dashboard ภายในด้วย `lab_all_samples` และสร้าง/นำเข้า Sample ใหม่ในชื่อตน ส่วนแก้ไขและนำเข้าผล/เขียนทับ (`sample:edit`, `sample:import_results`) ทำได้ `lab_all_samples` สำหรับ `administrator`, `head_researcher`, `researcher` แต่ `research_assistant` ใช้ `own_samples` (นอกขอบเขตได้ `403 SCOPE_FORBIDDEN` หรือแถว `SCOPE_FORBIDDEN` ในไฟล์) `administrator` เพียงคนเดียวที่ลบ Sample, อนุมัติขั้นตอน, ถอยขั้นล่าสุด (`sample:reverse_process`), จัดการบัญชี (`user:manage`) และดู activity log (`audit:view`) บัญชี `user` ใช้ได้เฉพาะหน้าแรก คู่มือ Public Dashboard และบัญชีของตน บัญชีเดิมที่เป็น `researcher` ยังคงเป็น `researcher` (`00009_legacy_roles.sql` ขยายค่าที่อนุญาตเท่านั้น) และไม่มี self-registration (`Administrator` สร้างบัญชี) ส่วนการแยกสิทธิ์แบบ Action + Data Scope และการเลื่อน `Custom Role (Future)` ยังคงเดิม | `US-DASH-01..02`, `US-EXP-01..02`, `US-IMP-01..02`, `US-HOME-01..02` ([PermissionMatrix](../PermissionMatrix/README.md)) |
| **Q4** | **ช่องว่าง (Empty Cell) เทียบกับ `<LOD`** | **เลือก (B)**: ช่องว่างในคอลัมน์สารพิษตีความเป็น **`<LOD`** (`0.0`, `is_below_lod=True`) ตามลักษณะไฟล์ Excel ของแล็บที่มีเฉพาะ `LOD` กับ `0` และในไฟล์ Export ให้แสดงค่าต่ำกว่า LOD เป็นข้อความ **`"<LOD"`** | `US-IMP-01`, `US-IMP-02`, `US-EXP-01`, `US-DASH-01` ([Import.md](./Import.md), [Export.md](./Export.md)) |
| **Q5** | **นิยาม KPI "Positive Samples" และเกณฑ์ EU** | Default คือ **`> 0`** (`Positive Samples` นับจาก Sample ที่มีผลตรวจสารพิษ `> 0`) และ **ตัดการ์ดและตัวชี้วัดที่อิงเกณฑ์ EU (`Above Safety Threshold`, `Risk Level`) ออกจาก Dashboard รุ่นแรกทั้งหมด** | `US-DASH-01`, `US-DASH-02`, `US-DASH-04`, `US-EXP-01` ([Dashboard.md](./Dashboard.md), [Export.md](./Export.md)) |
| **Q6** | **เป้าหมายของ Homepage รุ่นแรก** | **เลือก (A)**: หน้าแรกแบบกระชับ (แนะนำระบบ + สลับภาษา TH/EN + ปุ่มไป Dashboard + ปุ่มเข้าสู่ระบบ + ทางลัดงานแล็บตามสิทธิ์) ไม่รวมหน้าประชาสัมพันธ์ CoE-GFS และ **เลื่อน `US-HOME-03` (CMS แก้ไขเนื้อหาหน้าแรก) ไปหลังรุ่นแรก** | `US-HOME-01`, `US-HOME-02`, `US-HOME-03` ([Homepage.md](./Homepage.md)) |
| **Q7** | **ฟีเจอร์เพิ่มเติมบน Dashboard รุ่นแรก** | 1) **เปิด Public Dashboard (`US-DASH-04`)** ให้ `Guest` ดูได้โดยไม่ต้องเข้าสู่ระบบ พร้อม small-group suppression สำหรับกลุ่มเล็กกว่า 5 ตัวอย่าง<br>2) **เลื่อน Threshold Simulation (`US-DASH-03`)** ไปหลังรุ่นแรก<br>3) **รวมกราฟสภาพอากาศ NASA POWER** ไว้ใน Dashboard รุ่นแรก<br>**แทนที่เฉพาะการปกปิดกลุ่มเล็กในข้อ 1 ด้วยมติเจ้าของระบบ 27 ธันวาคม 2026 (แทนการปกปิดของมติ 22 พฤศจิกายน 2026):** Public Snapshot v2 เผยแพร่ยอดสรุปทุกขนาดกลุ่ม ไม่ปกปิดกลุ่มเล็กและไม่มีการซ่อนกลุ่มเสริมเพื่อกันการคำนวณย้อน ค่า `suppressed_count` เป็น `0` เสมอ ตัวเลขไม่เป็น `null` เพราะกลุ่มเล็ก และ heatmap มี `positive_count` เหมือน Dashboard ภายใน ส่วนการเปิด Public Dashboard ให้ `Guest` โดยไม่ต้องเข้าสู่ระบบและข้อ 2, 3 ยังคงเดิม | `US-DASH-01`, `US-DASH-02`, `US-DASH-03`, `US-DASH-04` ([Dashboard.md](./Dashboard.md)) |

<a id="follow-ups"></a>

### 5.2 ประเด็นย่อยที่ยังรอยืนยันเพิ่มเติม (ไม่ปิดกั้นการเริ่มออกแบบ)

การดาวน์โหลดรายงานแถวผิดและ Audit Log การส่งออกยังเป็นข้อเสนอ เอกสาร API และ Tech Stack ระบุวิธีรองรับไว้เพื่อประเมินงาน

| หัวข้อ | ข้อเสนอตั้งต้น | Story / เอกสารที่เกี่ยวข้อง |
|---|---|---|
| เจ้าของ Sample เก่าที่ไม่มี `recorded_by` ตอนย้ายข้อมูล | ข้อเดิมเสนอให้เห็นได้เฉพาะ `Administrator` ระหว่างยังไม่กำหนดเจ้าของ แต่ในโค้ดปัจจุบัน 4 บทบาทงานแล็บเห็น Sample ที่ `recorded_by_id` เป็น `NULL` ได้ด้วย `lab_all_samples` แล้ว ส่วน `own_samples` ของ `research_assistant` ตรวจ `CanAccessOwner` ไม่ผ่านเมื่อเจ้าของเป็น `NULL` จึงยังเสนอให้ `Administrator` กำหนดเจ้าของเพื่อให้ `research_assistant` แก้ไขได้ตามสิทธิ์เดิม | [Permission Matrix](../PermissionMatrix/README.md#q3) |
| ปุ่มดาวน์โหลดรายงานแถวที่นำเข้าไม่สำเร็จ | เปิดให้ผู้ใช้ดาวน์โหลด CSV เฉพาะแถวที่ผิดหรือถูกข้ามจากรอบที่ตนนำเข้า (`US-IMP-03`) | [Import.md](./Import.md#us-imp-03) |
| ค่าความเข้มข้นติดลบในไฟล์ CSV นำเข้าผล | ปฏิเสธแถวที่มีค่าความเข้มข้น `< 0` และรายงานใน `failed_rows` (แก้จุดหลุดของระบบเดิมที่รับ `-1`) | [Import.md](./Import.md#us-imp-02) |
| Audit Log ฝั่งเซิร์ฟเวอร์ของการส่งออก | บันทึกผู้ส่งออก เวลา เงื่อนไขตัวกรอง และจำนวน Sample ทุกครั้งที่ส่งออกสำเร็จ | [Export.md](./Export.md#us-exp-02) |
| การแสดง `screening_result` ที่ไม่มีผลรายสาร | สูตร Q5 นับหนึ่งรหัสต่อ Sample และนับ Positive เมื่อมีผลรายสาร `> 0` ส่วนผลคัดกรองอย่างเดียวเก็บเป็นข้อมูลประกอบ หากแล็บต้องการตัวชี้วัดผลคัดกรองให้กำหนดเพิ่มแยกต่างหาก | [Dashboard.md](./Dashboard.md#us-dash-01) · [สูตรและกรณีตรวจรับ](../APIContract/README.md#dashboard-counts) |
| คอลัมน์ `Risk Level` ในไฟล์ Export รุ่นแรก | ตัดคอลัมน์ `Risk Level` ที่อิงเกณฑ์ EU ออกจากไฟล์ส่งออกรุ่นแรกให้สอดคล้องกับ Q5 (หากแล็บต้องการให้แจ้งเพิ่ม) | [Export.md](./Export.md#us-exp-01) |
