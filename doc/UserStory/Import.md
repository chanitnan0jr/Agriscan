# User Stories: Import Sample (`US-IMP-*`)

> **เอกสารหลัก**: [USER_STORIES.md](./USER_STORIES.md)  
> **สถานะเอกสาร**: ฉบับปรับปรุงตามข้อสรุป Q1–Q7 (22 พฤศจิกายน 2026) และมติเจ้าของระบบเรื่องสิทธิ์นำเข้าและแก้ไขผล (26 ธันวาคม 2026) อ้างอิงหลักฐานจากการอ่านโค้ดและไฟล์เทสต์ใน repository  
> **สถานะการพัฒนา (ตามโค้ด ณ `8929e77`)**: `US-IMP-01` `IMPLEMENTED` · `US-IMP-02` `IMPLEMENTED` · `US-IMP-03` `IMPLEMENTED` · หลักฐานและ Traceability ใน [USER_STORIES.md §3.1–3.2](./USER_STORIES.md#implementation-status)

---

## สรุป Actor และ Action ที่เกี่ยวข้อง

| Actor | Action ที่เกี่ยวข้อง | ขอบเขตข้อมูลใน MVP (ปัจจุบัน) | หมายเหตุ |
|---|---|---|---|
| `Administrator` | `sample:import_create`, `sample:import_results` | สร้างใหม่ในชื่อตน (`recorded_by_id`) / อัปเดตหรือเขียนทับ `lab_all_samples` | นำเข้าและอัปเดตผลตรวจได้ทุก Sample ของแล็บ เห็นประวัติและรายงานนำเข้าของทุกงานในแล็บ |
| `Head researcher` | `sample:import_create`, `sample:import_results` | สร้างใหม่ในชื่อตน (`recorded_by_id`) / อัปเดตหรือเขียนทับ `lab_all_samples` | สิทธิ์การนำเข้าเท่ากับ `Researcher` เห็นประวัติและรายงานของทุกงานในแล็บ (มติเจ้าของระบบ 26 ธันวาคม 2026) |
| `Researcher` | `sample:import_create`, `sample:import_results` | สร้างใหม่ในชื่อตน (`recorded_by_id`) / อัปเดตหรือเขียนทับ `lab_all_samples` | เขียนทับหรืออัปเดต Sample ของบัญชีอื่นได้ทั้งแล็บ เห็นประวัติและรายงานของทุกงาน (Q3 เคยจำกัดการอัปเดตไว้ที่ของตน ถูกแทนที่เมื่อ 26 ธันวาคม 2026) |
| `Research assistant` | `sample:import_create`, `sample:import_results` | สร้างใหม่ในชื่อตน (`recorded_by_id`) / อัปเดตหรือเขียนทับเฉพาะ Sample ที่ตนบันทึก (`own_samples`, `recorded_by_id = actor.UserID`) | หากเลือกเขียนทับรหัสซ้ำของบัญชีอื่นหรือนำเข้าผลทับ Sample ของบัญชีอื่น แถวนั้นล้มเหลวด้วย `SCOPE_FORBIDDEN` ส่วนแถวอื่นบันทึกตามปกติ เห็นประวัติและรายงานเฉพาะงานที่ตนส่ง |
| `General user` (`user`) | ไม่มีทั้งสอง Action | — | Route guard ปฏิเสธ `403 INSUFFICIENT_PERMISSION` ก่อนอ่านไฟล์ที่อัปโหลด |
| `Guest` (`guest`) | ไม่มีทั้งสอง Action | — | Route guard ปฏิเสธ `401 MISSING_TOKEN` ก่อนอ่านไฟล์ที่อัปโหลด |

---

## รายละเอียด User Stories

<a id="us-imp-01"></a>

### `US-IMP-01`: ดาวน์โหลดแม่แบบและนำเข้าข้อมูล Sample ใหม่แบบกลุ่ม
- **ที่มาของกติกา**: `[ทีมยืนยัน]` (Q2, Q3, Q4 และมติเจ้าของระบบ 26 ธันวาคม 2026) + `[พบในระบบเดิม]`
- **User Story**:  
  **ในฐานะ** `Administrator`, `Head researcher`, `Researcher` หรือ `Research assistant`  
  **ฉันต้องการ** ดาวน์โหลดไฟล์แม่แบบที่เป็นมาตรฐานเดียวกับตัวอ่านไฟล์ แล้วอัปโหลดไฟล์ CSV/XLSX เพื่อนำเข้าข้อมูล Sample ใหม่ (และผลตรวจสารพิษถ้ามีในไฟล์เดียวกัน) เข้าสู่ระบบ  
  **เพื่อ** บันทึกชุดตัวอย่างจากภาคสนามหรือแล็บจำนวนมากได้รวดเร็ว โดยคง `Sample ID` และค่าข้อมูลตามต้นฉบับ
- **สิทธิ์และขอบเขตข้อมูลที่เกี่ยวข้อง**:
  - Action: `sample:import_create` (และตรวจ `sample:import_results` ในขอบเขตของ Sample เดิมเพิ่มเติมเฉพาะกรณีพบ `Sample ID` ซ้ำและผู้ใช้เลือกเขียนทับตาม Q2)
  - ขอบเขตข้อมูล: สร้าง Sample ใหม่ภายใต้บัญชีผู้บันทึก (`recorded_by_id` = ผู้ที่ส่งนำเข้า) พร้อมกำหนดสถานะเริ่มต้นใน `samples.status` (`pending` หรือ `completed` หากมีผลตรวจ) การแก้ไข Sample เดิมตอนเขียนทับใช้ขอบเขต `sample:import_results` (`lab_all_samples` สำหรับ `Administrator`/`Head researcher`/`Researcher` และ `own_samples` สำหรับ `Research assistant`)
- **Acceptance Criteria (Given / When / Then)**:
  1. **นำเข้าจากไฟล์แม่แบบสำเร็จและตาม `Sample ID` เดิมได้** `[ทีมยืนยัน]`:  
     **Given** นักวิจัย A ดาวน์โหลดแม่แบบ (มีเฉพาะ 13 คอลัมน์รายละเอียดตัวอย่าง) และกรอก `sample_id = LAB-2026-001`, `food_feed_type = food`, `sub_type = Rice`, `region = Central`, `province = Bangkok`, `district = Chatuchak`, `collection_date = 2026-05-12`, `purpose = research`, `sample_type = field` แล้วเพิ่มคอลัมน์ `AFB1 = 7.5`, `DON = 500` (หน่วย `ug/kg`) เข้าไปในไฟล์เอง
     **When** อัปโหลดไฟล์เข้าสู่ระบบ  
     **Then** ระบบสร้าง Sample รหัส `LAB-2026-001` ตรงตามไฟล์ (ไม่สุ่มเปลี่ยนเป็นรหัสอื่น), บันทึกข้อมูลตัวอย่างครบตามแถวดังกล่าว พร้อมผล `AFB1 = 7.5 ug/kg`, `DON = 500 ug/kg` (และคอลัมน์สารพิษที่เพิ่มไว้แต่เว้นว่างจะบันทึกเป็น `<LOD` (`0.0`, `is_below_lod = True` ตาม Q4)), ระบุ `recorded_by` เป็นผู้ใช้นั้น, และแสดงจำนวนนำเข้าสำเร็จ `1` รายการ
  2. **พบ `Sample ID` ซ้ำในโหมดลงทะเบียนใหม่ต้องถามผู้ใช้ก่อนว่าจะเขียนทับหรือข้าม** `[ทีมยืนยัน]` (Q2):  
     **Given** ในระบบมี Sample รหัส `LAB-2026-001` อยู่แล้ว และผู้ใช้เลือกอัปโหลดไฟล์ที่มี `LAB-2026-001` ในโหมดลงทะเบียน Sample ใหม่  
     **When** ระบบตรวจสอบไฟล์ก่อนบันทึก  
     **Then** ระบบแจ้งรายการ `Sample ID` ที่ซ้ำและถามผู้ใช้ก่อนว่าจะ **เขียนทับ (Overwrite)** หรือ **ข้าม (Skip)** รหัสที่ซ้ำ:
     - หากเลือก **ข้าม**: รหัส `LAB-2026-001` คงข้อมูลเดิมและนับเป็นแถวที่ข้าม ส่วนรหัสใหม่ในไฟล์ถูกสร้างตามปกติ
     - หากเลือก **เขียนทับ** ระบบใช้การยืนยันกับรหัสที่แสดงใน Preview ของไฟล์นี้ ตรวจ `sample:import_results` ในขอบเขตของแต่ละ Sample เมื่อบันทึกด้วย role ปัจจุบันของบัญชี (`lab_all_samples` สำหรับ `Administrator`/`Head researcher`/`Researcher` จึงเขียนทับได้ทั้งแล็บ ส่วน `Research assistant` ใช้ `own_samples` ของตน) คงเจ้าของและเวลารับเดิม แล้วบันทึกผู้แก้ใน `updated_by_id` แถวนอกขอบเขตอยู่ใน `failed_rows` พร้อม code `SCOPE_FORBIDDEN`
     - ถ้ารหัสที่เคยเป็นรหัสใหม่ใน Preview กลายเป็นรหัสซ้ำก่อนบันทึก ให้รายงาน `DUPLICATE_REQUIRES_CONFIRMATION` เฉพาะแถวนั้น ผู้ใช้ตรวจรหัสอีกครั้งได้ ส่วนแถวใหม่อื่นบันทึกต่อ [สัญญาการยืนยัน](../APIContract/README.md#import-confirmation)
  3. **แถวผิดพลาดต้องถูกแจ้งเตือนชัดเจนไม่ข้ามทิ้งเงียบ ๆ** `[ทีมยืนยัน]`:  
     **Given** ไฟล์นำเข้ามี 2 แถว โดยแถวที่ 1 ถูกต้อง และแถวที่ 2 ขาด `province` หรือ `sub_type`, ระบุ `region` ไม่ตรงกับจังหวัด หรือรูปแบบวันที่ไม่ถูกต้อง
     **When** อัปโหลดไฟล์  
     **Then** ระบบบันทึกแถวที่ 1 สำเร็จและระบุเลขแถวพร้อมสาเหตุความผิดพลาดของแถวที่ 2 อย่างชัดเจน ห้ามข้ามแถวผิดทิ้งเงียบ ๆ และห้ามแสดงผลสำเร็จหลอกเมื่อไม่มีข้อมูลถูกบันทึก
  4. **ค่า `collection_date` ว่างต้องไม่ถูกสร้างวันที่ปลอม** `[พบในระบบเดิม]`:  
     **Given** แถวข้อมูลไม่มีค่า `collection_date` (หรือมีวันที่ฝังอยู่ในชื่อ `Sample ID` เช่น `13052026_Sample9_Rice_177.d`)  
     **When** นำเข้าสำเร็จ  
     **Then** ระบบบันทึก `collection_date` เป็นค่าว่าง (`null`) โดยไม่เติมวันที่ปัจจุบันและไม่ดึงวันที่จาก `Sample ID`
  5. **ปฏิเสธรหัสที่ขึ้นต้นด้วย `TEST-`** `[พบในระบบเดิม]`:  
     **Given** ไฟล์มีแถวที่ `Sample ID` ขึ้นต้นด้วย `TEST-`  
     **When** นำเข้าไฟล์  
     **Then** ระบบปฏิเสธแถวดังกล่าวและแจ้งว่าคำนำหน้า `TEST-` สงวนไว้สำหรับข้อมูลทดสอบ
  6. **ผู้ใช้ที่ไม่มีสิทธิ์นำเข้าถูกปฏิเสธ** `[ทีมยืนยัน]`:  
     **Given** ผู้ใช้ไม่มีสิทธิ์ `sample:import_create` และ `sample:import_results` (เช่น `Guest` หรือ `General user` / `user`)  
     **When** ส่งคำขอไปยัง `POST /api/v1/imports`, `POST /api/v1/imports/preview` หรือ `GET /api/v1/import-templates`  
     **Then** Route guard (`rbac.Require`) ปฏิเสธด้วย `401 Unauthorized` (`MISSING_TOKEN` สำหรับ `Guest`) หรือ `403 Forbidden` (`INSUFFICIENT_PERMISSION` สำหรับ `General user`) ก่อนอ่าน multipart หรือเนื้อไฟล์ที่อัปโหลด และไม่มีระเบียนใดถูกสร้าง
  7. **ไฟล์ใหญ่บันทึกจนจบโดยไม่ต้องรอที่หน้าเว็บ** `[ทีมยืนยัน]` (25 ธันวาคม 2026):  
     **Given** ผู้ใช้ยืนยันนำเข้าไฟล์ที่มีหลายพันแถว  
     **When** ระบบรับไฟล์แล้ว  
     **Then** หน้าเว็บแสดงความคืบหน้า ผู้ใช้ปิดหน้าได้ และเปิดผลจากรายการนำเข้าล่าสุดภายหลัง หากระบบเริ่มใหม่กลางทาง งานทำต่อโดยไม่บันทึกแถวซ้ำและไม่ข้ามแถว
  8. **รู้ว่าใครนำเข้าไฟล์ไหนและได้ผลอย่างไร** `[ทีมยืนยัน]` (25 ธันวาคม 2026, ขอบเขตประวัติตามมติ 26 ธันวาคม 2026):  
     **Given** มีการนำเข้าไฟล์จากผู้ใช้หลายบัญชีในแล็บแล้ว  
     **When** เปิดประวัติการนำเข้าจากหน้าต่างนำเข้าบนหน้ารายการตัวอย่าง หรือเรียก `GET /api/v1/imports` และ `GET /api/v1/imports/{id}`  
     **Then** `Administrator`, `Head researcher` และ `Researcher` (ขอบเขต `sample:import_results` = `lab_all_samples`) เห็นงานของทุกบัญชีในแล็บพร้อมชื่อผู้นำเข้าและเปิดรายงานของงานเหล่านั้นได้ ส่วน `Research assistant` (ขอบเขต `own_samples`) เห็นเฉพาะงานที่ตนส่งและเรียกดูงานของบัญชีอื่นโดยตรงได้ `404 RESOURCE_NOT_FOUND` ส่วน `audit_logs` ของ Sample แต่ละรายการที่นำเข้าสำเร็จบอกเลขที่การนำเข้า (`import_id`) กับเลขแถว (`row_number`)
- **หลักฐานจากระบบเดิม**:
  - `frontend/src/features/samples/components/UnifiedImportForm.tsx` (`UnifiedImportForm`, `downloadRegistrationTemplate`, `toCsvFile`, `handleImport`)
  - `frontend/src/lib/dataImport.ts` (`parseResearchDataFile`, `getUniqueSampleId`)
  - `frontend/src/features/samples/components/AddSampleForm.tsx` (`AddSampleForm`, `handleFileUpload`, `handleImportReview`)
  - `backend/samples/views.py` (`SampleViewSet.bulk_create`, `bulk_import_dashboard`, `dashboard_import_upload`, `dashboard_import_confirm`, `dashboard_import_status`, `request_upload`, `confirm_upload`)
  - `backend/samples/services/sample_service.py` (`SampleService.bulk_create_samples`)
  - `backend/samples/serializers.py` (`SampleCreateUpdateSerializer`)
  - `backend/samples/tasks.py` (`process_dashboard_import_file`, `sync_process_dashboard_import_file`, `process_sample_file`, `sync_process_sample_file`)
  - `backend/samples/tests/test_bulk_import.py` (`SampleBulkImportTests`, `DashboardImportUploadTests`, `test_dashboard_missing_dates_are_not_inferred_from_ids_or_today`, `test_bulk_registration_accepts_missing_collection_date`), `backend/samples/tests/test_registration_fields.py`, `frontend/src/lib/collectionDate.test.tsx`
  - **ช่องว่างระบบเดิมที่พบ (กระทบผู้ใช้โดยตรง)**:
    1. **Template กับตัวอ่านไฟล์ใช้งานด้วยกันไม่ได้**: `downloadRegistrationTemplate()` สร้างคอลัมน์ `sample_id, province, district, food_feed_type, sub_type, collection_date, purpose, sample_type, AFB1..T-2` แต่เมื่ออัปโหลดกลับในโหมด `Register New Samples` ของ `UnifiedImportForm.tsx` เงื่อนไข `isDashboardScreeningCsv` ตรวจหา `['sample id', 'type', 'sub-type']` จึงไม่เข้าเงื่อนไขและตกไปใช้ `parseResearchDataFile()` ใน `dataImport.ts` ซึ่งไม่รู้จักคอลัมน์ `sub_type` จึงข้ามทุกแถวทิ้งเงียบ ๆ แล้วส่ง `[]` ไป `bulk_create` และแสดงข้อความ `"0 new samples registered."`
    2. แม้ผู้ใช้แก้หัวคอลัมน์เป็น `variety` ตัวอ่าน `parseResearchDataFile()` ก็ทิ้ง `sample_id` จากไฟล์แล้วสร้างรหัสใหม่เป็น `IMP-YYYY-...`, ไม่อ่าน `food_feed_type` / `purpose` / `sample_type`, และ `UnifiedImportForm.tsx` (บรรทัด 225) ส่งเฉพาะ `parsed.map(p => p.sample)` โดยทิ้งผลตรวจสารพิษ `mycotoxins` ออกทั้งหมด
    3. หน้าจอ `UnifiedImportForm.tsx` ระบุว่ารองรับ `.csv, .xlsx, .xls (Max 10MB)` แต่ Frontend ไม่ได้ตรวจขนาด 10MB และ `ExcelJS` (`workbook.xlsx.load`) ไม่รองรับไฟล์ `.xls` รุ่นเก่า
    4. `sync_process_dashboard_import_file` (`tasks.py` บรรทัด 79-86) ลบไฟล์ต้นฉบับออกจาก S3 ทันทีหลังประมวลผลเสร็จ *(สอดคล้องกับ Q1 ที่รุ่นใหม่ไม่เก็บไฟล์ดิบต้นฉบับ)*

---

<a id="us-imp-02"></a>

### `US-IMP-02`: นำเข้าและอัปเดตผลตรวจสารพิษให้ Sample ที่มีอยู่ในระบบ
- **ที่มาของกติกา**: `[ทีมยืนยัน]` (Q2, Q3, Q4, Q5 และมติเจ้าของระบบ 26 ธันวาคม 2026) + `[พบในระบบเดิม]` + `[ข้อเสนอรอยืนยัน]`
- **User Story**:  
  **ในฐานะ** `Administrator`, `Head researcher`, `Researcher` หรือ `Research assistant`  
  **ฉันต้องการ** นำเข้าไฟล์ผลวิเคราะห์สารพิษจากเครื่องมือห้องปฏิบัติการ (หรือแม่แบบผลตรวจ) เพื่อบันทึกหรืออัปเดตผลตรวจและผลคัดกรองให้กับ Sample ที่มีอยู่ในระบบโดยจับคู่ด้วย `Sample ID`  
  **เพื่อ** นำผลตรวจเข้าสู่ระบบได้รวดเร็ว ถูกต้องตามหน่วยมาตรฐาน `ug/kg` และไม่กระทบข้อมูลตัวอย่างที่อยู่นอกขอบเขตสิทธิ์ของผู้นำเข้า
- **สิทธิ์และขอบเขตข้อมูลที่เกี่ยวข้อง**:
  - Action: `sample:import_results`
  - ขอบเขตข้อมูลใน MVP: `Administrator`, `Head researcher` และ `Researcher` อัปเดตผลได้ `lab_all_samples` ส่วน `Research assistant` อัปเดตได้เฉพาะ Sample ที่ตนบันทึก (`own_samples`, `recorded_by_id = actor.UserID`) ตามมติเจ้าของระบบ 26 ธันวาคม 2026
  - แม่แบบเติมรหัส (`POST /api/v1/import-templates`) ใช้ `sample:import_results` และตรวจทั้งขอบเขต `sample:view_list_detail` และขอบเขตอัปเดตของทุกรหัสที่ขอ หากมีรหัสใดนอกขอบเขตอัปเดตของ `Research assistant` ระบบปฏิเสธทั้งคำขอด้วย `403 INSUFFICIENT_PERMISSION`
- **Acceptance Criteria (Given / When / Then)**:
  1. **จับคู่ `Sample ID` และบันทึกผลตรวจเฉพาะคอลัมน์สารพิษที่ส่งมาในไฟล์** `[ทีมยืนยัน]` + `[พบในระบบเดิม]`:  
     **Given** มี Sample รหัส `SAM-2026-001` สถานะ `pending` อยู่ในระบบและผู้ใช้นำเข้ามีสิทธิ์แก้ไข Sample นั้น  
     **When** อัปโหลดไฟล์ผลตรวจ (ทั้งแบบหัวตารางแถวเดียว เช่น `Sample ID, AFB1, DON` หรือแบบ 2 แถวจากเครื่องแล็บที่มี `Final Conc.`) โดยมีค่า `AFB1 = 7.0` และ `DON = 900.0`  
     **Then** ระบบบันทึกหรือเขียนทับผลเฉพาะสารพิษที่มีคอลัมน์ในไฟล์ในหน่วย `ug_kg` (Q2) เปลี่ยนสถานะเป็น `completed` หรือคง `flagged` เดิม และบันทึก Audit Log ตัวอย่างเช่น เมื่อ `Administrator` ส่งเฉพาะ `AFB1 = 8.0` ของ `LAB-2026-001` ระบบคง `DON = 500`, `recorded_by_id` ของ A และ `received_at` เดิม พร้อมระบุ `Administrator` ใน `updated_by_id`
  2. **บันทึก `<LOD`/`LOD`/`ND`/`BDL` และช่องว่างในคอลัมน์สารพิษเป็น `<LOD` (`0.0`)** `[ทีมยืนยัน]` (Q4) + `[พบในระบบเดิม]`:  
     **Given** แถวของ `SAM-2026-001` มีคอลัมน์ `AFB1 = <LOD` (หรือ `LOD`) และคอลัมน์ `DON` เป็นช่องว่างเปล่า  
     **When** นำเข้าผลตรวจ  
     **Then** ทั้ง `AFB1` และ `DON` ถูกบันทึกเป็น `below LOD` (`value = 0.0`, `is_below_lod = True`) ตรงตามรูปแบบไฟล์ Excel ของแล็บ (และเมื่อส่งออกจะแสดงเป็นข้อความ `"<LOD"` ตาม Q4)
  3. **แจ้งรหัสที่ไม่พบในระบบโดยไม่ยกเลิกแถวอื่น** `[ทีมยืนยัน]` + `[พบในระบบเดิม]`:  
     **Given** ไฟล์มีแถวที่จับคู่ได้ (`SAM-2026-001`) และแถวที่ไม่พบในระบบ (`NOT-FOUND-001`)  
     **When** อัปโหลดในโหมดอัปเดตผลตรวจ  
     **Then** ระบบบันทึกผลของ `SAM-2026-001` สำเร็จ และรายงาน `NOT-FOUND-001` ในรายการรหัสที่ไม่พบในระบบ (`unmatched_sample_ids`) โดยแสดงให้ผู้ใช้เห็นชัดเจนบนหน้าจอ
  4. **ปฏิเสธการอัปเดตผลทับ Sample นอกขอบเขตสิทธิ์** `[ทีมยืนยัน]` (Q3 แยก Action; ขอบเขต `own_samples` ของการนำเข้าผลเหลือเฉพาะ `research_assistant` ตามมติ 26 ธันวาคม 2026) + `[พบในระบบเดิม]`:  
     **Given** `Research assistant` มีสิทธิ์แก้ไขและนำเข้าผลเฉพาะ Sample ที่ตนบันทึก (`own_samples`) แต่ไฟล์มีแถวของ Sample ที่บัญชีคนอื่นเป็นเจ้าของ  
     **When** Preview หรืออัปโหลดยืนยันไฟล์ในโหมด `update` (และเมื่อส่งไฟล์เดียวกันโดย `Researcher` หรือ `Head researcher` แถวนั้นอยู่ในขอบเขต `lab_all_samples` จึงไม่ถูกปฏิเสธ)  
     **Then** สำหรับ `Research assistant` ระบบปฏิเสธแถวดังกล่าวและแจ้งใน `failed_rows` ด้วย code `SCOPE_FORBIDDEN` (ทั้งตอน Preview และผลการบันทึกจริง) โดยแถวอื่นที่อยู่ในขอบเขตยังถูกบันทึกตามปกติ และข้อมูลผลตรวจ สถานะของ Sample (`samples.status`), `updated_by` / `recorded_by` และ `audit_logs` ของ Sample ที่ถูกปฏิเสธนั้นต้องไม่เปลี่ยนแปลง
  5. **ปฏิเสธผลคัดกรองที่กรอกผิดรูปแบบ** `[พบในระบบเดิม]`:  
     **Given** แถวมีค่า `Result (positive/negative) = Maybe`  
     **When** อัปโหลดไฟล์ผลตรวจ  
     **Then** ระบบรายงานแถวดังกล่าวใน `failed_rows` และคงผลเดิมของ Sample นั้นไว้
  6. **ปฏิเสธค่าความเข้มข้นติดลบในการนำเข้า CSV** `[ข้อเสนอรอยืนยัน]`:  
     **Given** แถวของ Sample ที่ผู้ใช้แก้ไขได้มีค่าความเข้มข้นติดลบ  
     **When** อัปโหลดไฟล์ผลตรวจ  
     **Then** ระบบแจ้งแถวและสาเหตุใน `failed_rows` และคงผลเดิมของ Sample นั้นไว้ ดู [ผลตรวจเทียบกับระบบเดิม](../UseCaseDiagram/README.md#review)
- **หลักฐานจากระบบเดิม**:
  - `frontend/src/features/samples/components/UnifiedImportForm.tsx` (`downloadResultTemplate`, `handleImport` สาขา `importMode === 'update'`)
  - `backend/samples/views.py` (`SampleViewSet.bulk_import_results`, `add_mycotoxin_result`)
  - `backend/samples/services/ingestion_service.py` (`SampleIngestionService.process_csv_results`, `_process_row`, `_apply_results_to_sample`, `extract_results_from_row`, `is_below_lod_value`, `parse_numeric`, `_generate_sample_id_candidates`, `_build_sample_map`)
  - `backend/samples/constants/mycotoxin_constants.py` (`TOXIN_CHOICES`, `EU_THRESHOLDS`, `resolve_toxin_type`)
  - `backend/core/permissions.py` (`check_can_edit_sample`)
  - `backend/samples/tests/test_bulk_import.py` (`BulkImportResultsTests`, `test_empty_screening_cell_is_recorded_as_below_lod`), `backend/samples/tests/test_database_review.py` (`test_unauthorized_import_cannot_mutate_or_acquire_ownership`, `test_import_preserves_policy_flag_and_alerts_once_with_audit`), `backend/samples/tests/test_mycotoxin.py`
  - **ช่องว่างระบบเดิมที่พบ**:
    1. `UnifiedImportForm.tsx` แสดงเฉพาะ `failed_rows` และข้อความ toast แต่ไม่แสดงรายการ `unmatched_sample_ids` แยกให้ผู้ใช้เห็นเมื่อจับคู่ไม่เจอ (แม้ `bulk_import_results` ยังใส่แถวไม่พบลงใน `failed_rows` ด้วยก็ตาม)
    2. `MYCOTOXIN_ALIASES` ใน Frontend (`frontend/src/constants/mycotoxins.ts`) มีเพียง 10 คีย์ ไม่ครอบคลุม 41 รหัสสารพิษใน `backend/samples/constants/mycotoxin_constants.py`
    3. `SampleIngestionService.parse_numeric` ยอมรับค่าติดลบใน CSV (เช่น `-1`) โดยไม่รายงานเป็นแถวผิด

---

<a id="us-imp-03"></a>

### `US-IMP-03`: จัดการรหัส Sample ซ้ำและดาวน์โหลดรายงานแถวที่นำเข้าไม่สำเร็จ
- **ที่มาของกติกา**: `[ทีมยืนยัน]` (Q2) + `[พบในระบบเดิม]` + `[ข้อเสนอรอยืนยัน]` (ปุ่มดาวน์โหลดรายงานแถวผิด)
- **User Story**:  
  **ในฐานะ** `Administrator`, `Head researcher`, `Researcher` หรือ `Research assistant`  
  **ฉันต้องการ** ให้ระบบจัดการ `Sample ID` ที่ซ้ำกันตามกติกาเดียวกันทุกช่องทาง (ถามก่อนเขียนทับหรือข้าม) และสามารถดาวน์โหลดไฟล์เฉพาะแถวที่นำเข้าไม่สำเร็จพร้อมคำอธิบายข้อผิดพลาดได้  
  **เพื่อ** แก้ไขข้อมูลที่ตกหล่นใน Excel แล้วนำเข้าซ้ำได้ทันทีโดยไม่เกิดข้อมูลซ้ำซ้อนหรือข้อมูลเพี้ยน
- **สิทธิ์และขอบเขตข้อมูลที่เกี่ยวข้อง**:
  - Action: `sample:import_create` หรือ `sample:import_results` สำหรับการนำเข้า ส่วนการอ่านประวัติและรายงานของงาน (`GET /api/v1/imports`, `GET /api/v1/imports/{id}`) ใช้ `sample:import_results`
  - ขอบเขตข้อมูลของรายงาน: `Administrator`, `Head researcher` และ `Researcher` เห็นของทุกงานในแล็บ (`lab_all_samples`) ส่วน `Research assistant` เห็นรายงานเฉพาะงานที่ตนส่ง (`own_samples` กรองตามผู้ส่งงาน `user_id` ของ import job)
- **Acceptance Criteria (Given / When / Then)**:
  1. **กติการหัสซ้ำสอดคล้องกันทุกช่องทางนำเข้า** `[ทีมยืนยัน]` (Q2):  
     **Given** ในระบบมี Sample รหัส `LAB-2026-001` อยู่แล้ว  
     **When** ผู้ใช้นำเข้าไฟล์ที่มี `LAB-2026-001` ในโหมดลงทะเบียนใหม่  
     **Then** ระบบแจ้งรหัสที่ซ้ำและถามผู้ใช้ก่อนว่าจะ **เขียนทับ** (เมื่อมีสิทธิ์แก้ไข Sample เดิม) หรือ **ข้าม** และสรุปยอดสร้างใหม่/เขียนทับ/ข้าม/ล้มเหลวตรงตามจริง (รหัสซ้ำไม่ถูกปฏิเสธทั้งไฟล์แบบ `409` หรือเขียนทับเงียบ ๆ โดยไม่ถาม ส่วน `409 IMPORT_IN_PROGRESS` เกิดเมื่อบัญชีมีงานนำเข้าอื่นที่ยังไม่จบเท่านั้น)
  2. **แยกความล้มเหลวรายแถวไม่ทำให้แถวถูกต้องพังตาม** `[ทีมยืนยัน]` (Q2) + `[พบในระบบเดิมเฉพาะช่องทางนำเข้าผลรายแถว]`:  
     **Given** ไฟล์มี 3 แถว โดยแถวที่ 2 มีข้อผิดพลาดแต่แถวที่ 1 และ 3 ถูกต้อง  
     **When** นำเข้าไฟล์ (ทั้งโหมดลงทะเบียนใหม่และโหมดอัปเดตผลตรวจ)  
     **Then** แถวที่ 1 และ 3 ถูกบันทึกสมบูรณ์ ส่วนแถวที่ 2 ไม่ถูกบันทึกบางส่วน (atomic ต่อแถว) และถูกเก็บไว้ในรายงาน `failed_rows`
  3. **ดาวน์โหลดรายงานแถวที่ล้มเหลวเป็น CSV** `[ข้อเสนอรอยืนยัน]` + `[พบในระบบเดิมใน API]`:  
     **Given** การนำเข้าสิ้นสุดลงโดยมี `failed_rows` อย่างน้อย 1 แถว  
     **When** ผู้ใช้กดปุ่มดาวน์โหลดรายงานแถวที่ผิดพลาด  
     **Then** ระบบส่งออกไฟล์ CSV ที่มีคอลัมน์ `row_number`, `import_error`, `failure_code`, `reported_sample_id` และคอลัมน์ข้อมูลเดิมครบทุกช่องของแถวที่ล้มเหลว โดยเติม `source_` หน้าชื่อเดิมที่ซ้ำกับสี่คอลัมน์แรก (เฉพาะแถวของงานที่เปิดอยู่ โดยเว็บสร้าง CSV จาก `failed_rows` ของรายงานงานนั้นที่ผู้ใช้อ่านได้ตามขอบเขตข้างต้น)
- **หลักฐานจากระบบเดิม**:
  - **ความไม่สอดคล้องของ 3 ช่องทางนำเข้าในระบบเดิม**:
    1. `SampleViewSet.bulk_create` + `SampleService.bulk_create_samples` → ปฏิเสธทั้งชุดด้วย `409 Conflict` เมื่อพบ `sample_id` ซ้ำ (`test_bulk_create_duplicate_sample_id_returns_409` ใน `backend/samples/tests/test_errors.py`)
    2. `SampleViewSet.bulk_import_dashboard` / `sync_process_dashboard_import_file` (`create_missing_samples=True`) → สร้าง Sample ที่ยังไม่มีและ upsert ทับ Sample ที่มีอยู่แล้ว (`test_dashboard_import_creates_samples_then_updates_by_sample_id` ใน `backend/samples/tests/test_bulk_import.py`) — แต่ใน `SampleIngestionService.process_csv_results` (บรรทัด 647-652) สร้าง Sample ทันทีก่อนตรวจ prefix `TEST-` และก่อน savepoint ของ `_process_row`
    3. `sync_process_sample_file` (`backend/samples/tasks.py` บรรทัด 165-167) → ข้ามเฉพาะแถวที่ `sample_id` ซ้ำแล้วบันทึกใน `errors`
  - `SampleViewSet.export_failed_rows` (`backend/samples/views.py` บรรทัด 487-502) + `SampleIngestionService.generate_failed_rows_csv` (`ingestion_service.py` บรรทัด 680-711)
  - **ช่องว่างระบบเดิมที่พบ**: Backend มี `POST /api/samples/export_failed_rows/` พร้อมสร้างไฟล์ CSV แล้ว แต่ `UnifiedImportForm.tsx` ไม่ได้เรียกใช้หรือแสดงปุ่มดาวน์โหลดให้ผู้ใช้ (มีปุ่มลักษณะคล้ายกันเฉพาะในโค้ด import เดิมของ `AddSampleForm.tsx` บรรทัด 356-374)

---

## ช่องว่างระบบเดิมและข้อสรุปที่เกี่ยวข้อง

### ช่องว่างและความต่างที่พบในกลุ่ม Import
- **Template กับตัวอ่านไฟล์ไม่เข้ากัน**: `downloadRegistrationTemplate` (`UnifiedImportForm.tsx`) vs `parseResearchDataFile` (`dataImport.ts`) และ `UnifiedImportForm.tsx` L225 ตัดผลสารพิษทิ้ง
- **ความต่างของ `docs/V1/SAMPLE_IMPORT_FORMAT.md` กับโค้ดจริง**: เอกสารระบุปุ่ม `"Import Samples"`, Summary/Details preview, `purpose: routine/complaint driven/target surveillance`, และสารพิษ 9 ชนิด; ขณะที่ UI จริงใช้ปุ่ม `"Import Data"` ไม่มีแท็บ preview, `Sample.PURPOSE_CHOICES` (`backend/samples/models.py`) มีเพียง `research`/`customer`, และ `TOXIN_CHOICES` (`mycotoxin_constants.py`) มี 41 รายการ (vs 10 คีย์ใน `frontend/src/constants/mycotoxins.ts`)
- **ไม่รองรับดาวน์โหลดแถวผิดพลาดใน UI**: `export_failed_rows` มีใน `backend/samples/views.py` แต่ไม่เชื่อมกับ `UnifiedImportForm.tsx`

### ข้อสรุปที่มีผลต่อกลุ่ม Import (ดูรายละเอียดใน [USER_STORIES.md](./USER_STORIES.md#open-decisions))
- **Q1 (ยืนยันแล้ว)**: ไม่เก็บไฟล์ดิบต้นฉบับหลังนำเข้า (ไฟล์อยู่ในตาราง `import_jobs` เฉพาะจนงานจบ) Export ส่งออกข้อมูลที่บันทึกไว้ล่าสุด
- **Q2 (ยืนยันแล้ว)**: โหมดลงทะเบียนใหม่เมื่อพบ `Sample ID` ซ้ำให้ถามผู้ใช้ก่อนว่าจะเขียนทับหรือข้าม โหมดอัปเดตผลเขียนทับเฉพาะสารพิษที่ส่งมา และแยกความล้มเหลวรายแถว
- **Q3 (ยืนยันแล้ว; ขอบเขตแก้ไขและนำเข้าผลถูกปรับเมื่อ 26 ธันวาคม 2026)**: เดิม Q3 จำกัดนักวิจัยไว้ที่การอัปเดตของตน ปัจจุบัน `Administrator`, `Head researcher` และ `Researcher` อัปเดต/เขียนทับได้ `lab_all_samples` ส่วน `Research assistant` ทำได้เฉพาะ Sample ที่ตนบันทึก (`own_samples`, แถวนอกขอบเขตได้ `SCOPE_FORBIDDEN` ใน `failed_rows`) ทั้ง 4 บทบาทงานแล็บนำเข้า Sample ใหม่ในชื่อตน และ `Guest` ได้ `401 MISSING_TOKEN`, `General user` ได้ `403 INSUFFICIENT_PERMISSION` จาก route guard ก่อนอ่านไฟล์
- **Q4 (ยืนยันแล้ว)**: ช่องว่างในคอลัมน์สารพิษและ `LOD` บันทึกเป็น `<LOD` (`0.0`, `is_below_lod=True`)
- **Q5 (ยืนยันแล้ว)**: รุ่นแรกยังไม่ใช้เกณฑ์ EU Safety Threshold ใน Dashboard
