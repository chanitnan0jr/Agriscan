# User Stories: Export Sample (`US-EXP-*`)

> **เอกสารหลัก**: [USER_STORIES.md](./USER_STORIES.md)  
> **สถานะเอกสาร**: ฉบับปรับปรุงตามข้อสรุป Q1–Q7 (22 พฤศจิกายน 2026) และมติเจ้าของระบบเรื่องขอบเขตส่งออก (26 ธันวาคม 2026) อ้างอิงหลักฐานจากการอ่านโค้ดและไฟล์เทสต์ใน repository  
> **สถานะการพัฒนา (ตามโค้ด ณ `8929e77`)**: `US-EXP-01` `IMPLEMENTED` · `US-EXP-02` `IMPLEMENTED` (MVP; `Custom Role` ยัง `PLANNED`) · หลักฐานและ Traceability ใน [USER_STORIES.md §3.1–3.2](./USER_STORIES.md#implementation-status)

---

## สรุป Actor และ Action ที่เกี่ยวข้อง

| Actor | Action ที่เกี่ยวข้อง | ขอบเขตข้อมูลใน MVP (ปัจจุบัน) | หมายเหตุ |
|---|---|---|---|
| `Administrator` | `sample:export_records` | `lab_all_samples` | ส่งออกข้อมูลรายตัวอย่างได้ทั้งแล็บ |
| `Head researcher` | `sample:export_records` | `lab_all_samples` | ส่งออกข้อมูลรายตัวอย่างได้ทั้งแล็บ (มติเจ้าของระบบ 26 ธันวาคม 2026) |
| `Researcher` | `sample:export_records` | `lab_all_samples` | ส่งออกได้ทั้งแล็บ (Q3 เคยกำหนดขอบเขตของตน ถูกแทนที่เมื่อ 26 ธันวาคม 2026) · **Action นี้ยังแยกอิสระจากสิทธิ์ดูยอดสรุป `dashboard:view_internal`** `[ทีมยืนยัน]` |
| `Research assistant` | `sample:export_records` | `lab_all_samples` | ส่งออก Sample ของทุกบัญชีในแล็บได้แม้ตนไม่ได้เป็นผู้บันทึก ขอบเขต `own_samples` ใช้เฉพาะการแก้ไขและนำเข้าผลของบทบาทนี้ (มติ 26 ธันวาคม 2026) |
| `General user` (`user`) | ไม่มี `sample:export_records` | — | ไม่เห็นเมนู Samples และหน้าส่งออกแสดงข้อความปฏิเสธสิทธิ์ เรียก API ได้ `403 INSUFFICIENT_PERMISSION` (มีเพียง `dashboard:view_public` สำหรับดูยอดสรุปสาธารณะ) |
| `Guest` (`guest`) | ไม่มี `sample:export_records` | — | เรียก API ส่งออกได้ `401 MISSING_TOKEN` |
| `Custom Role (Future)` | `sample:export_records` *(หลัง MVP)* | กำหนดเปิด/ปิดและขอบเขตแยกได้ | เช่น *Lab Viewer* ที่ดู Dashboard สรุปได้แต่ส่งออกรายตัวอย่างไม่ได้ |

---

## รายละเอียด User Stories

<a id="us-exp-01"></a>

### `US-EXP-01`: ส่งออกข้อมูล Sample และผลตรวจที่นำเข้าเป็นไฟล์ CSV/XLSX ที่เทียบย้อนกลับได้
- **ที่มาของกติกา**: `[ทีมยืนยัน]` (Q1, Q3, Q4, Q5 และมติเจ้าของระบบ 26 ธันวาคม 2026)
- **User Story**:  
  **ในฐานะ** `Administrator`, `Head researcher`, `Researcher` หรือ `Research assistant`  
  **ฉันต้องการ** ส่งออกรายการ Sample ที่ระบบบันทึกไว้ล่าสุด ทั้งแบบส่งออกทั้งหมดในขอบเขต (Bulk Export) หรือเฉพาะตามตัวกรองที่เลือก (Filter Export) เป็นไฟล์ CSV หรือ Excel (`.xlsx`) ที่มีทั้งข้อมูลตัวอย่างและผลตรวจสารพิษครบถ้วน  
  **เพื่อ** นำข้อมูลไปวิเคราะห์ต่อ จัดทำรายงานใน Excel และตรวจสอบความถูกต้องย้อนกลับกับไฟล์ที่นำเข้าด้วย `Sample ID` เดียวกันได้
- **ความหมายของ Export ที่ทีมยืนยัน (`[ทีมยืนยัน]` · Q1, Q4)**:  
  Export ในรุ่น Rewrite หมายถึง **การส่งออกข้อมูลที่บันทึกและประมวลผลล่าสุดในระบบ (Structured Lab Data Export สำหรับใช้งานต่อใน Excel)** โดยไม่ต้องจัดเก็บไฟล์ดิบต้นฉบับและไม่ต้องมีตัวเลือกรอบนำเข้า รองรับทั้ง **Bulk Export ทั้งหมด** และ **Filter Export ตามตัวกรอง** ค่าที่ต่ำกว่าขีดจำกัดการตรวจวัด (รวมช่องว่างที่บันทึกเป็น `<LOD`) แสดงเป็นข้อความ **`"<LOD"`**
- **เกณฑ์การเทียบค่าระหว่างไฟล์นำเข้า (Import) กับไฟล์ส่งออก (Export) สำหรับ `Sample ID` เดียวกัน**:

| กลุ่มข้อมูล | ค่าจากไฟล์นำเข้า / ระบบบันทึก | ค่าที่ต้องเทียบกันได้ในไฟล์ส่งออก (`Sample ID` เดียวกัน) | หมายเหตุเทียบระบบเดิม |
|---|---|---|---|
| ตัวระบุตัวอย่าง | `Sample ID` | `Sample ID` ตรงกันทุกตัวอักขระ | ต้องคง ID เดิมหลัง Import (`US-IMP-01`) |
| ข้อมูลตัวอย่างหลัก | `Type (Food/Feed)`, `Sub-type`, `Region`, `Province`, `District`, `Collection Date`, `Purpose`, `Sample Type`, `Processing Type`, `Additional Info` | ค่าล่าสุดทุกฟิลด์ตรงกับที่บันทึก (หาก `Collection Date` ว่าง ต้องออกเป็นช่องว่าง ไม่ใช่ `"null"`) | ระบบเดิม `SampleListSerializer` ขาด `purpose`, `sample_type`, `additional_info` |
| สถานะและผลคัดกรอง | `Status`, `Result (Positive/Negative)` | `Status` และ `Screening Result` ตรงตามค่าล่าสุดที่บันทึก | ระบบเดิมไม่มี `screening_result` ใน `getExportData()` |
| ผลตรวจสารพิษรายชนิด | ค่าความเข้มข้นและหน่วย (เช่น `AFB1`, `DON`, `FB1`, `ZEA`, `OTA`, `T-2` และสารอื่นที่ตรวจ) | ค่าความเข้มข้นล่าสุดในหน่วย `ug/kg` และแสดง **`"<LOD"`** สำหรับค่าต่ำกว่าขีดจำกัดการตรวจวัด (Q4) *(คอลัมน์ `Risk Level` ที่อิงเกณฑ์ EU ตัดออกในรุ่นแรกให้สอดคล้องกับ Q5 — ดู [ประเด็นย่อย](./USER_STORIES.md#follow-ups))* | **ระบบเดิมไม่มีคอลัมน์ผลตรวจสารพิษใน Export เลย** |
| ข้อมูลติดตาม | ผู้บันทึก, เวลาที่ระบบรับข้อมูล | `Recorded By`, `Received At` | ระบบเดิมส่งออก `recorded_by`, `received_at`, `last_updated_by` |

- **สิทธิ์และขอบเขตข้อมูลที่เกี่ยวข้อง**:
  - Action: `sample:export_records` (**แยกจากสิทธิ์ดูยอดสรุป `dashboard:view_*`** `[ทีมยืนยัน]`)
  - ขอบเขตข้อมูลใน MVP: ทั้ง 4 บทบาทงานแล็บ (`Administrator`, `Head researcher`, `Researcher`, `Research assistant`) = `lab_all_samples` (ร่วมกับตัวกรองที่ผู้ใช้เลือก ตามมติเจ้าของระบบ 26 ธันวาคม 2026 แทนขอบเขตของตนเดิมใน Q3)
- **Acceptance Criteria (Given / When / Then)**:
  1. **ติดตาม `Sample ID` เดียวกันจาก Import ถึง Export ด้วยค่าล่าสุดและ `<LOD`** `[ทีมยืนยัน]` (Q1, Q4):  
     **Given** นักวิจัย A นำเข้า `LAB-2026-001` จากแม่แบบ โดยมี `AFB1 = 7.5`, `DON = 500` และสารอื่นที่เว้นว่างบันทึกเป็น `<LOD` ต่อมา Administrator อัปเดตเฉพาะ `AFB1 = 8.0` [แถวนำเข้า](./Import.md#us-imp-01)
     **When** ผู้ใช้ที่มีสิทธิ์ `sample:export_records` ส่งออกเป็นไฟล์ CSV หรือ XLSX  
     **Then** A ยังส่งออกแถว `LAB-2026-001` ได้ทั้ง CSV และ XLSX โดยมี `region = Central`, `province = Bangkok` และข้อมูลลงทะเบียนอื่นตรงกับแถวต้นทาง ค่า `AFB1 = 8`, `DON = 500` และ `"<LOD"` ตรงกับผลล่าสุด `recorded_by` ยังเป็น A และ `received_at` ตรงกับเวลาลงทะเบียนครั้งแรก ส่วนนักวิจัย B หรือผู้ช่วยวิจัยที่ส่งออกทั้งหมดก็ได้แถวนี้ด้วยเช่นกัน เพราะขอบเขตส่งออกเป็นทั้งแล็บสำหรับทุกบทบาทงานแล็บ
     - ทดสอบความละเอียดด้วย Sample อีกหนึ่งรหัสที่มีผลเดียว `AFB1 = 0.00001` เมื่ออ่านไฟล์แต่ละรูปแบบกลับต้องได้จำนวน `0.00001` และ Sample นี้นับเป็น Positive
  2. **รองรับทั้ง Bulk Export ทั้งหมดและ Filter Export ตามตัวกรอง** `[ทีมยืนยัน]` (Q1):  
     **Given** ผู้ใช้มี Sample ในขอบเขตสิทธิ์ 3 รายการ (Bangkok 2 รายการ และ Chiang Mai 1 รายการ)  
     **When** กดส่งออกทั้งหมดโดยไม่กรอง (Bulk Export) และลองอีกครั้งโดยเลือกกรอง `Province = Bangkok` (Filter Export)  
     **Then** การส่งออกทั้งหมดได้ครบ 3 แถว และการส่งออกตามตัวกรองได้เพียง 2 แถวของ Bangkok โดยไม่รวม Chiang Mai และจำนวนแถวตรงกับจำนวนที่แสดงในตาราง
  3. **จัดการค่าว่าง ภาษาไทย และอักขระพิเศษใน CSV/Excel ได้ถูกต้อง** `[ทีมยืนยัน]`:  
     **Given** Sample มี `Collection Date = null` และมีข้อความภาษาไทยหรือเครื่องหมาย `,` และ `"` อยู่ใน `Additional Info`  
     **When** ส่งออกเป็น CSV  
     **Then** ไฟล์มี UTF-8 BOM เปิดภาษาไทยใน Excel ได้ไม่เพี้ยน, escape เครื่องหมาย `"` ถูกต้องตามมาตรฐาน CSV, และคอลัมน์ `Collection Date` แสดงเป็นช่องว่าง (ไม่ใช่ข้อความ `"null"`)
  4. **กรณีไม่มีข้อมูลตรงตัวกรอง**:  
     **Given** ตัวกรองให้ผลลัพธ์ `0` รายการ  
     **When** ผู้ใช้พยายามกดส่งออก  
     **Then** ระบบแจ้งว่าไม่มีข้อมูลสำหรับส่งออก (หรือปิดการใช้งานปุ่มส่งออก) แทนการสร้างไฟล์ว่างโดยไม่แจ้งเตือน
- **หลักฐานจากระบบเดิม**:
  - `frontend/src/features/samples/components/SampleList.tsx` (`getExportData` บรรทัด 286-316, `handleExportCSV` บรรทัด 319-341, `handleExportXLSX` บรรทัด 344-396, `filteredSamples` บรรทัด 277-283)
  - `backend/samples/serializers.py` (`SampleListSerializer.Meta.fields` บรรทัด 543-562)
  - `frontend/src/lib/mycotoxinRisk.ts` (`getThresholdRiskLevel`)
  - `backend/samples/tasks.py` (`sync_process_dashboard_import_file` บรรทัด 79-86)
  - **ช่องว่างระบบเดิมที่พบ (สำคัญ)**:
    1. `getExportData()` ส่งออกเพียง 15 คอลัมน์ข้อมูลทั่วไป + `Risk Level` รวม **ไม่มีคอลัมน์ผลตรวจสารพิษรายชนิด (`mycotoxin_results`) และไม่มี `screening_result`** ทำให้ไม่สามารถเทียบค่าความเข้มข้นที่นำเข้าจากไฟล์ส่งออกได้เลย
    2. `SampleListSerializer` (`backend/samples/serializers.py`) ไม่ส่งฟิลด์ `purpose`, `sample_type`, `additional_info` ออกมาใน API รายการ (`GET /api/samples/`) ส่งผลให้คอลัมน์ `Purpose`, `Sample Type`, `Additional Info` ในไฟล์ส่งออกของ `SampleList.tsx` กลายเป็น `'-'` ทุกแถวแม้มีข้อมูลในฐานข้อมูล
    3. `handleExportCSV()` ครอบข้อความด้วย `"${cell}"` โดยไม่ escape เครื่องหมาย `"` ภายในค่า, ไม่ใส่ UTF-8 BOM สำหรับ Excel, และพิมพ์ `sample.collection_date` ที่เป็น `null` ออกมาเป็น `"null"`
    4. ระบบเดิมลบไฟล์ดิบออกจาก S3 ทันทีหลังนำเข้า *(Q1 ยืนยันแล้วว่าไม่ต้องเก็บไฟล์ดิบต้นฉบับ)*

---

<a id="us-exp-02"></a>

### `US-EXP-02`: ควบคุมสิทธิ์และขอบเขตข้อมูลในการส่งออกรายตัวอย่างแยกจากการดูยอดสรุป
- **ที่มาของกติกา**: `[ทีมยืนยัน]` (Q3 เรื่องสิทธิ์ดูยอดสรุปกับสิทธิ์ส่งออกผลตรวจรายตัวอย่างเป็นคนละการกระทำ และมติเจ้าของระบบ 26 ธันวาคม 2026 ที่ให้ขอบเขตส่งออกของทั้ง 4 บทบาทงานแล็บเป็น `lab_all_samples`) + `[ข้อเสนอรอยืนยัน]` (Audit Log)
- **User Story**:  
  **ในฐานะ** `Administrator` (หรือเจ้าของระบบ / ผู้ดูแลข้อมูลแล็บ)  
  **ฉันต้องการ** แยกสิทธิ์การส่งออกข้อมูลรายตัวอย่างออกจากสิทธิ์การดูยอดสรุปบน Dashboard และบังคับตรวจสิทธิ์ + ขอบเขตข้อมูลที่ฝั่งเซิร์ฟเวอร์ทุกครั้ง  
  **เพื่อ** ป้องกันไม่ให้ผู้ที่มีสิทธิ์ดูเพียงยอดสรุปสาธารณะหรือไม่มีสิทธิ์งานแล็บ (เช่น `General user` หรือ `Guest`) สามารถดึงข้อมูลผลตรวจรายตัวอย่างออกไปได้
- **สิทธิ์และขอบเขตข้อมูลที่เกี่ยวข้อง**:
  - Action: `sample:export_records` (อิสระจาก `dashboard:view_internal` และ `dashboard:view_public`)
  - ขอบเขตข้อมูลใน MVP: ทุกบทบาทที่ได้รับ Action นี้ใน policy ปัจจุบัน (4 บทบาทงานแล็บ) ได้ `lab_all_samples` ตามมติเจ้าของระบบ 26 ธันวาคม 2026 โค้ดยังคงตรวจขอบเขตรายแถวเมื่อ policy ให้ `own_samples` เท่านั้น ซึ่งไม่มีบทบาทปัจจุบันใดได้ `own_samples` สำหรับ Action ส่งออก
- **Acceptance Criteria (Given / When / Then)**:
  1. **ผู้ที่มีสิทธิ์ดูยอดสรุปอย่างเดียวไม่สามารถส่งออกรายตัวอย่างได้** `[ทีมยืนยัน]`:  
     **Given** ผู้ใช้เข้าสู่ระบบด้วยบัญชี `General user` (`user`) ที่มีสิทธิ์ `dashboard:view_public` แต่ไม่มี `sample:export_records` (หรือ Role ในอนาคตอย่าง *Lab Viewer* ที่มี `dashboard:view_internal` แต่ไม่มีสิทธิ์ส่งออก)  
     **When** ดูเมนูนำทาง เปิด `/samples/export` หรือส่งคำขอไปยัง endpoint ส่งออกข้อมูลรายตัวอย่างโดยตรง  
     **Then** เมนู Samples ไม่แสดงในเมนูนำทาง หน้า `/samples/export` แสดงข้อความปฏิเสธสิทธิ์โดยไม่แสดงฟอร์มส่งออก และ API ปฏิเสธคำขอด้วย `403 Forbidden` พร้อม code `INSUFFICIENT_PERMISSION`
  2. **ขอบเขตส่งออกของบทบาทงานแล็บทุกบทบาทคือข้อมูลทั้งแล็บ** `[ทีมยืนยัน]` (มติเจ้าของระบบ 26 ธันวาคม 2026 แทนขอบเขตของตนเดิมของ Q3):  
     **Given** นักวิจัย A (`Researcher`) และผู้ช่วยวิจัย (`Research assistant`) นำเข้า Sample คนละหนึ่งรหัสในแล็บเดียวกัน  
     **When** บัญชีงานแล็บใด ๆ สั่ง Bulk Export ทั้งหมด หรือส่งพารามิเตอร์ `sample_ids` ขอส่งออกเฉพาะรหัส Sample ที่บัญชีอื่นบันทึก  
     **Then** เซิร์ฟเวอร์ส่งออกครบตามที่ขอในขอบเขต `lab_all_samples` (Bulk Export ได้ทั้งสองรหัส ส่วน `sample_ids` ได้รหัสที่ระบุ) ไม่ปฏิเสธเพียงเพราะผู้ขอไม่ใช่ผู้บันทึก และบันทึก `audit_logs` ของการส่งออกพร้อม `data_scope` ที่ใช้
  3. **ผู้เยี่ยมชมที่ไม่ได้เข้าสู่ระบบ (`Guest`) ถูกปฏิเสธ** `[ทีมยืนยัน]`:  
     **Given** ผู้ใช้เป็น `Guest` (ยังไม่ได้เข้าสู่ระบบ)  
     **When** เรียก endpoint ส่งออกข้อมูล  
     **Then** ระบบปฏิเสธด้วย `401 Unauthorized` (`MISSING_TOKEN`)
  4. **บันทึกประวัติการส่งออกเพื่อการตรวจสอบ** `[ข้อเสนอรอยืนยัน]`:  
     **Given** ผู้ใช้ที่มีสิทธิ์ `sample:export_records` ส่งออกไฟล์สำเร็จ  
     **When** การส่งออกเสร็จสมบูรณ์  
     **Then** ระบบบันทึก Audit Log ระบุผู้ส่งออก เวลา เงื่อนไขตัวกรอง และจำนวน Sample ที่ส่งออก
- **หลักฐานจากระบบเดิม**:
  - `frontend/src/features/samples/components/SampleList.tsx` (ปุ่ม Export บรรทัด 453-478 ตรวจเพียง `isAuthenticated` และประกอบไฟล์ฝั่ง Client จาก `filteredSamples` โดยไม่มี endpoint Export เฉพาะฝั่ง Backend และไม่มี `AuditLog`)
  - `backend/samples/views.py` (`SampleViewSet.get_queryset` ไม่มีการกรองเจ้าของข้อมูล) + `backend/core/permissions.py` (`IsOwnerOrAdmin` บรรทัด 89-95 อนุญาต `SAFE_METHODS` ทั้งหมดให้ทุก Role ใน `SAMPLE_ACCESS_ROLES`)
  - **ช่องว่างระบบเดิมที่พบ**: `research_assistant` สามารถดึงรายการและกดส่งออก Sample ของผู้ใช้ทุกคนในแล็บได้จากหน้า `/samples` ซึ่งขัดกับตารางสิทธิ์ใน `README.md` (บรรทัด 131) ที่ระบุว่า `research_assistant` เข้าถึงได้เฉพาะ `"Own samples only"`

---

## ช่องว่างระบบเดิมและข้อสรุปที่เกี่ยวข้อง

### ช่องว่างเฉพาะกลุ่ม Export
- ไฟล์ Export เดิมไม่มีคอลัมน์ผลตรวจสารพิษรายชนิดและ `screening_result`, ฟิลด์ `Purpose`/`Sample Type`/`Additional Info` กลายเป็น `'-'`, CSV ขาด BOM และ escaping, และค่าว่างของ `collection_date` ออกเป็น `"null"`
- การ Export ทำฝั่ง Client ทั้งหมด ไม่มีการแยกสิทธิ์ส่งออกรายตัวอย่างออกจากสิทธิ์ดูตาราง/Dashboard และไม่มี Audit Log การส่งออก

### ข้อสรุปที่มีผลต่อกลุ่ม Export (ดูรายละเอียดใน [USER_STORIES.md](./USER_STORIES.md#open-decisions))
- **Q1 (ยืนยันแล้ว)**: Export คือข้อมูลที่บันทึกไว้ล่าสุด (Structured CSV/XLSX) รองรับทั้ง Bulk Export ทั้งหมดและ Filter Export ตามตัวกรอง ไม่เก็บไฟล์ดิบต้นฉบับ
- **Q3 (ยืนยันแล้ว; ขอบเขตส่งออกถูกแทนที่เมื่อ 26 ธันวาคม 2026)**: เดิม Q3 กำหนดให้นักวิจัยส่งออกได้เฉพาะของตนและ Administrator ได้ทั้งแล็บ ปัจจุบันทั้ง 4 บทบาทงานแล็บ (`Administrator`, `Head researcher`, `Researcher`, `Research assistant`) ส่งออกได้ `lab_all_samples`, `Guest` ได้ `401 MISSING_TOKEN` และ `General user` ได้ `403 INSUFFICIENT_PERMISSION`
- **Q4 (ยืนยันแล้ว)**: ค่าต่ำกว่า LOD (รวมช่องว่างที่ตีความเป็น `<LOD`) แสดงเป็นข้อความ `"<LOD"` ในไฟล์ Export
- **Q5 (ยืนยันแล้ว)**: รุ่นแรกไม่ใช้เกณฑ์ EU Safety Threshold บน Dashboard (เสนอตัดคอลัมน์ `Risk Level` ที่อิงเกณฑ์ EU ออกจากไฟล์ส่งออกรุ่นแรกด้วย)
