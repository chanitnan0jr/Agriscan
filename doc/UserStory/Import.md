# User Stories: Import Sample (`US-IMP-*`)

> **เอกสารหลัก**: [USER_STORIES.md](./USER_STORIES.md)  
> **สถานะเอกสาร**: ฉบับปรับปรุงตามข้อสรุป Q1–Q7 (22 พฤศจิกายน 2026) — อ้างอิงหลักฐานจากการอ่านโค้ดและไฟล์เทสต์ใน repository โดยยังไม่ได้รันชุดทดสอบจริง  
> **สถานะการพัฒนา (ตามโค้ด ณ `8929e77`)**: `US-IMP-01` `IMPLEMENTED` · `US-IMP-02` `IMPLEMENTED` · `US-IMP-03` `IMPLEMENTED` · หลักฐานและ Traceability ใน [USER_STORIES.md §3.1–3.2](./USER_STORIES.md#implementation-status)

---

## สรุป Actor และ Action ที่เกี่ยวข้อง

| Actor | Action ที่เกี่ยวข้อง | ขอบเขตข้อมูลใน MVP (Q3) | หมายเหตุ |
|---|---|---|---|
| `Researcher` | `sample:import_create`, `sample:import_results` | สร้างใหม่ในชื่อตน (`recorded_by`) / อัปเดตหรือเขียนทับเฉพาะ `own_samples` | หากเลือกเขียนทับรหัสซ้ำของผู้อื่น ระบบปฏิเสธเฉพาะแถวนั้น |
| `Administrator` | `sample:import_create`, `sample:import_results` | สร้างใหม่ในชื่อตน (`recorded_by`) / อัปเดตหรือเขียนทับ `lab_all_samples` | นำเข้าและอัปเดตผลตรวจได้ทั้งแล็บ |

---

## รายละเอียด User Stories

<a id="us-imp-01"></a>

### `US-IMP-01`: ดาวน์โหลดแม่แบบและนำเข้าข้อมูล Sample ใหม่แบบกลุ่ม
- **ที่มาของกติกา**: `[ทีมยืนยัน]` (Q2, Q3, Q4) + `[พบในระบบเดิม]`
- **User Story**:  
  **ในฐานะ** `Researcher` หรือ `Administrator`  
  **ฉันต้องการ** ดาวน์โหลดไฟล์แม่แบบที่เป็นมาตรฐานเดียวกับตัวอ่านไฟล์ แล้วอัปโหลดไฟล์ CSV/XLSX เพื่อนำเข้าข้อมูล Sample ใหม่ (และผลตรวจสารพิษถ้ามีในไฟล์เดียวกัน) เข้าสู่ระบบ  
  **เพื่อ** บันทึกชุดตัวอย่างจากภาคสนามหรือแล็บจำนวนมากได้รวดเร็ว โดยคง `Sample ID` และค่าข้อมูลตามต้นฉบับ
- **สิทธิ์และขอบเขตข้อมูลที่เกี่ยวข้อง**:
  - Action: `sample:import_create` (และตรวจ `sample:import_results` เพิ่มเติมเฉพาะกรณีพบ `Sample ID` ซ้ำและผู้ใช้เลือกเขียนทับตาม Q2)
  - ขอบเขตข้อมูล: สร้าง Sample ใหม่ภายใต้บัญชีผู้บันทึก (`recorded_by`) พร้อมกำหนดสถานะเริ่มต้นใน `samples.status` (`pending` หรือ `completed` หากมีผลตรวจ)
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
     - หากเลือก **เขียนทับ** ระบบใช้การยืนยันกับรหัสที่แสดงใน Preview ของไฟล์นี้ ตรวจ `sample:import_results` ในขอบเขตของแต่ละ Sample เมื่อบันทึก คงเจ้าของและเวลารับเดิม แล้วบันทึกผู้แก้ใน `updated_by_id` แถวนอกขอบเขตอยู่ใน `failed_rows`
     - ถ้ารหัสที่เคยเป็นรหัสใหม่ใน Preview กลายเป็นรหัสซ้ำก่อนบันทึก ให้รายงาน `DUPLICATE_REQUIRES_CONFIRMATION` เฉพาะแถวนั้น ผู้ใช้ตรวจรหัสอีกครั้งได้ ส่วนแถวใหม่อื่นบันทึกต่อ [สัญญาการยืนยัน](../APIContract/README.md#import-confirmation)
  3. **แถวผิดพลาดต้องถูกแจ้งเตือนชัดเจนไม่ข้ามทิ้งเงียบ ๆ** `[ทีมยืนยัน]`:  
     **Given** ไฟล์นำเข้ามี 2 แถว โดยแถวที่ 1 ถูกต้อง และแถวที่ 2 ขาด `region`, `province` หรือ `sub_type` หรือรูปแบบวันที่ไม่ถูกต้อง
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
     **Given** ผู้ใช้ไม่มีสิทธิ์ `sample:import_create` (เช่น `Guest` หรือบัญชีที่ไม่ได้รับสิทธิ์)  
     **When** ส่งคำขอนำเข้าไฟล์ไปยัง API  
     **Then** ระบบปฏิเสธด้วย `401 Unauthorized` (สำหรับ `Guest`) หรือ `403 Forbidden` (สำหรับบัญชีที่ขาดสิทธิ์) และไม่มีระเบียนใดถูกสร้าง
  7. **ไฟล์ใหญ่บันทึกจนจบโดยไม่ต้องรอที่หน้าเว็บ** `[ทีมยืนยัน]` (25 ธันวาคม 2026):  
     **Given** ผู้ใช้ยืนยันนำเข้าไฟล์ที่มีหลายพันแถว  
     **When** ระบบรับไฟล์แล้ว  
     **Then** หน้าเว็บแสดงความคืบหน้า ผู้ใช้ปิดหน้าได้ และเปิดผลจากรายการนำเข้าล่าสุดภายหลัง หากระบบเริ่มใหม่กลางทาง งานทำต่อโดยไม่บันทึกแถวซ้ำและไม่ข้ามแถว
  8. **รู้ว่าใครนำเข้าไฟล์ไหนและได้ผลอย่างไร** `[ทีมยืนยัน]` (25 ธันวาคม 2026):  
     **Given** มีการนำเข้าไฟล์แล้ว  
     **When** เปิดหน้าต่างนำเข้าจากหน้ารายการตัวอย่าง  
     **Then** `Researcher` เห็นงานของตนเอง `Administrator` เห็นงานทั้งแล็บพร้อมชื่อผู้นำเข้า และบันทึกกิจกรรมของแต่ละ Sample บอกเลขที่การนำเข้ากับเลขแถว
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
- **ที่มาของกติกา**: `[ทีมยืนยัน]` (Q2, Q3, Q4, Q5) + `[พบในระบบเดิม]` + `[ข้อเสนอรอยืนยัน]`
- **User Story**:  
  **ในฐานะ** `Researcher` หรือ `Administrator`  
  **ฉันต้องการ** นำเข้าไฟล์ผลวิเคราะห์สารพิษจากเครื่องมือห้องปฏิบัติการ (หรือแม่แบบผลตรวจ) เพื่อบันทึกหรืออัปเดตผลตรวจและผลคัดกรองให้กับ Sample ที่มีอยู่ในระบบโดยจับคู่ด้วย `Sample ID`  
  **เพื่อ** นำผลตรวจเข้าสู่ระบบได้รวดเร็ว ถูกต้องตามหน่วยมาตรฐาน `ug/kg` และไม่กระทบข้อมูลตัวอย่างของผู้อื่นที่อยู่นอกขอบเขตสิทธิ์
- **สิทธิ์และขอบเขตข้อมูลที่เกี่ยวข้อง**:
  - Action: `sample:import_results`
  - ขอบเขตข้อมูลใน MVP (Q3): `Researcher` แก้ไขได้เฉพาะ `own_samples`, `Administrator` แก้ไขได้ `lab_all_samples`
- **Acceptance Criteria (Given / When / Then)**:
  1. **จับคู่ `Sample ID` และบันทึกผลตรวจเฉพาะคอลัมน์สารพิษที่ส่งมาในไฟล์** `[ทีมยืนยัน]` + `[พบในระบบเดิม]`:  
     **Given** มี Sample รหัส `SAM-2026-001` สถานะ `pending` อยู่ในระบบและผู้ใช้นำเข้ามีสิทธิ์แก้ไข Sample นั้น  
     **When** อัปโหลดไฟล์ผลตรวจ (ทั้งแบบหัวตารางแถวเดียว เช่น `Sample ID, AFB1, DON` หรือแบบ 2 แถวจากเครื่องแล็บที่มี `Final Conc.`) โดยมีค่า `AFB1 = 7.0` และ `DON = 900.0`  
     **Then** ระบบบันทึกหรือเขียนทับผลเฉพาะสารพิษที่มีคอลัมน์ในไฟล์ในหน่วย `ug_kg` (Q2) เปลี่ยนสถานะเป็น `completed` หรือคง `flagged` เดิม และบันทึก Audit Log ตัวอย่างเช่น เมื่อ Admin ส่งเฉพาะ `AFB1 = 8.0` ของ `LAB-2026-001` ระบบคง `DON = 500`, `recorded_by_id` ของ A และ `received_at` เดิม พร้อมระบุ Admin ใน `updated_by_id`
  2. **บันทึก `<LOD`/`LOD`/`ND`/`BDL` และช่องว่างในคอลัมน์สารพิษเป็น `<LOD` (`0.0`)** `[ทีมยืนยัน]` (Q4) + `[พบในระบบเดิม]`:  
     **Given** แถวของ `SAM-2026-001` มีคอลัมน์ `AFB1 = <LOD` (หรือ `LOD`) และคอลัมน์ `DON` เป็นช่องว่างเปล่า  
     **When** นำเข้าผลตรวจ  
     **Then** ทั้ง `AFB1` และ `DON` ถูกบันทึกเป็น `below LOD` (`value = 0.0`, `is_below_lod = True`) ตรงตามรูปแบบไฟล์ Excel ของแล็บ (และเมื่อส่งออกจะแสดงเป็นข้อความ `"<LOD"` ตาม Q4)
  3. **แจ้งรหัสที่ไม่พบในระบบโดยไม่ยกเลิกแถวอื่น** `[ทีมยืนยัน]` + `[พบในระบบเดิม]`:  
     **Given** ไฟล์มีแถวที่จับคู่ได้ (`SAM-2026-001`) และแถวที่ไม่พบในระบบ (`NOT-FOUND-001`)  
     **When** อัปโหลดในโหมดอัปเดตผลตรวจ  
     **Then** ระบบบันทึกผลของ `SAM-2026-001` สำเร็จ และรายงาน `NOT-FOUND-001` ในรายการรหัสที่ไม่พบในระบบ (`unmatched_sample_ids`) โดยแสดงให้ผู้ใช้เห็นชัดเจนบนหน้าจอ
  4. **ปฏิเสธการอัปเดตผลทับ Sample นอกขอบเขตสิทธิ์** `[ทีมยืนยัน]` (Q3) + `[พบในระบบเดิม]`:  
     **Given** `Researcher` มีสิทธิ์แก้ไขเฉพาะ `own_samples` แต่ไฟล์มีแถวของ Sample ที่ผู้ใช้คนอื่นเป็นเจ้าของ  
     **When** อัปโหลดไฟล์  
     **Then** ระบบปฏิเสธแถวดังกล่าวและแจ้งใน `failed_rows` โดยข้อมูลผลตรวจ สถานะของ Sample (`samples.status`), `updated_by` / `recorded_by` และ `audit_logs` ของ Sample นั้นต้องไม่เปลี่ยนแปลง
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
  **ในฐานะ** `Researcher` หรือ `Administrator`  
  **ฉันต้องการ** ให้ระบบจัดการ `Sample ID` ที่ซ้ำกันตามกติกาเดียวกันทุกช่องทาง (ถามก่อนเขียนทับหรือข้าม) และสามารถดาวน์โหลดไฟล์เฉพาะแถวที่นำเข้าไม่สำเร็จพร้อมคำอธิบายข้อผิดพลาดได้  
  **เพื่อ** แก้ไขข้อมูลที่ตกหล่นใน Excel แล้วนำเข้าซ้ำได้ทันทีโดยไม่เกิดข้อมูลซ้ำซ้อนหรือข้อมูลเพี้ยน
- **สิทธิ์และขอบเขตข้อมูลที่เกี่ยวข้อง**:
  - Action: `sample:import_create` หรือ `sample:import_results`
  - ขอบเขตข้อมูล: `Researcher` เห็นรายงานเฉพาะงานที่ตนส่ง `Administrator` เห็นของทุกงานในแล็บ
- **Acceptance Criteria (Given / When / Then)**:
  1. **กติการหัสซ้ำสอดคล้องกันทุกช่องทางนำเข้า** `[ทีมยืนยัน]` (Q2):  
     **Given** ในระบบมี Sample รหัส `LAB-2026-001` อยู่แล้ว  
     **When** ผู้ใช้นำเข้าไฟล์ที่มี `LAB-2026-001` ในโหมดลงทะเบียนใหม่  
     **Then** ระบบแจ้งรหัสที่ซ้ำและถามผู้ใช้ก่อนว่าจะ **เขียนทับ** (เมื่อมีสิทธิ์แก้ไข Sample เดิม) หรือ **ข้าม** และสรุปยอดสร้างใหม่/เขียนทับ/ข้าม/ล้มเหลวตรงตามจริง (ไม่มีการปฏิเสธทั้งไฟล์แบบ `409` หรือเขียนทับเงียบ ๆ โดยไม่ถาม)
  2. **แยกความล้มเหลวรายแถวไม่ทำให้แถวถูกต้องพังตาม** `[ทีมยืนยัน]` (Q2) + `[พบในระบบเดิมเฉพาะช่องทางนำเข้าผลรายแถว]`:  
     **Given** ไฟล์มี 3 แถว โดยแถวที่ 2 มีข้อผิดพลาดแต่แถวที่ 1 และ 3 ถูกต้อง  
     **When** นำเข้าไฟล์ (ทั้งโหมดลงทะเบียนใหม่และโหมดอัปเดตผลตรวจ)  
     **Then** แถวที่ 1 และ 3 ถูกบันทึกสมบูรณ์ ส่วนแถวที่ 2 ไม่ถูกบันทึกบางส่วน (atomic ต่อแถว) และถูกเก็บไว้ในรายงาน `failed_rows`
  3. **ดาวน์โหลดรายงานแถวที่ล้มเหลวเป็น CSV** `[ข้อเสนอรอยืนยัน]` + `[พบในระบบเดิมใน API]`:  
     **Given** การนำเข้าสิ้นสุดลงโดยมี `failed_rows` อย่างน้อย 1 แถว  
     **When** ผู้ใช้กดปุ่มดาวน์โหลดรายงานแถวที่ผิดพลาด  
     **Then** ระบบส่งออกไฟล์ CSV ที่มีคอลัมน์ `row_number`, `import_error` และคอลัมน์ข้อมูลเดิมครบทุกช่องของแถวที่ล้มเหลว (เฉพาะแถวของงานที่เปิดอยู่)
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
- **Q3 (ยืนยันแล้ว)**: `Researcher` อัปเดต/เขียนทับได้เฉพาะ `own_samples`, `Administrator` ได้ `lab_all_samples`
- **Q4 (ยืนยันแล้ว)**: ช่องว่างในคอลัมน์สารพิษและ `LOD` บันทึกเป็น `<LOD` (`0.0`, `is_below_lod=True`)
- **Q5 (ยืนยันแล้ว)**: รุ่นแรกยังไม่ใช้เกณฑ์ EU Safety Threshold ใน Dashboard
