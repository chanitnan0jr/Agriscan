# `src/features/samples` — Samples, Mycotoxin Detail, Import & Export

ฟีเจอร์รายการตัวอย่าง (`/samples`) และรายละเอียดผลตรวจสารพิษจากเชื้อรา (`/samples/detail?sample_id=...`) ภายใต้สิทธิ์ `sample:view_list_detail` (ทั้ง 4 บทบาทแล็บเห็นตัวอย่างของทั้งแล็บ `lab_all_samples`), จัดการแคชด้วย **TanStack Query v5**, คงความละเอียดทศนิยมเป็น exact decimal string และแสดง `"<LOD"` ตาม `is_below_lod`

`/samples/export` แสดงหน้า Samples พร้อม pop-up ส่งออก ([`SampleExportDialog`](./SampleExportDialog.tsx)) route ใช้สิทธิ์ `sample:view_list_detail` เท่าหน้ารายการ ส่วน pop-up ต้องมี `sample:export_records` รองรับ CSV/XLSX สำหรับทั้งหมดในขอบเขตสิทธิ์หรือทั้งหมดที่ตรงกับตัวกรองในที่อยู่ ตัวกรองคงอยู่ทั้งตอนเปิดและปิด (ปิดแทนที่ประวัติ และปุ่ม Back ของเบราว์เซอร์ปิดได้) คำขอดาวน์โหลดตัด `page` และ `page_size` ออก เมื่อสำเร็จจะบอกชื่อไฟล์ ปุ่ม "ส่งออกตัวอย่างนี้" ในหน้า Detail เปิด pop-up เดียวกันสำหรับ `sample_id` นั้น ตัวเลือก CSV/XLSX อ้างจาก `frontend/src/features/samples/components/SampleList.tsx` ของ Legacy ที่ commit `a660f88266f2` ไฟล์จริงและ audit มาจาก Go Export API

หลังปิด pop-up นำเข้าที่มีงานอยู่ หน้ารายการแสดงบรรทัดสถานะ ([`ImportStatus`](./ImportStatus.tsx)) พร้อมลิงก์กลับไปที่งาน เมื่องานจบ [`useImportJob`](./useImportJob.ts) จะรีเฟรชรายการ จำนวน และตัวเลือกตัวกรองหนึ่งครั้ง

`/samples/import` ใช้สิทธิ์ `sample:import_create` หรือ `sample:import_results` ตามโหมด เป็น pop-up (`ImportDialog`) ที่เปิดทับหน้า Samples แสดงทีละขั้น (เลือกไฟล์ → ตรวจสอบ → ผลลัพธ์) และมีมุมมองรายการนำเข้าล่าสุดอยู่ใน pop-up เดียวกัน ดาวน์โหลดแม่แบบ CSV/XLSX ตรวจและบันทึกไฟล์เดิมผ่าน Go การบันทึกทำเบื้องหลัง ปิดหน้าต่างได้ขณะงานรัน แต่ถ้ากำลังส่งไฟล์จะถามยืนยันก่อน หลังตรวจโหมด Create ให้เลือกข้ามหรือเขียนทับเมื่อพบรหัสซ้ำ โหมด Update ใช้แม่แบบ XLSX ที่เติมรหัสจากหน้ารายการ เฉพาะตัวอย่างในขอบเขตสิทธิ์ `sample:import_results` และเลือกคอลัมน์ผลตรวจได้ หากใช้ได้บางตัวอย่างจะแจ้งจำนวนที่ใช้ได้จากจำนวนทั้งหมดในหน้านั้น หากใช้ไม่ได้เลยเพราะเป็นตัวอย่างของผู้อื่นจะแจ้งเหตุผล ผลแถวผิดมีเลขแถวและ CSV สำหรับตรวจไฟล์ต้นฉบับ เมื่อ Preview มี `ignored_columns` หน้าตรวจสอบจะแสดงรายชื่อคอลัมน์ที่ไม่ถูกนำเข้าพร้อมคำแนะนำให้ตรวจตัวสะกดและคำอธิบายชื่อ `col_N` ของคอลัมน์ที่ไม่มีหัว หากมี `blank_toxin_cells > 0` ต้องเลือก checkbox รับทราบว่าช่องว่างจะถูกบันทึกเป็น `<LOD` ก่อนปุ่มยืนยันนำเข้าจึงจะกดได้ โดย checkbox นี้เริ่มไม่ถูกเลือกทุกครั้งที่ตรวจไฟล์ [แผนและการเทียบ Legacy](../../../../doc/plans/samples-import-migration.md)

`/samples/new` (สิทธิ์ `sample:create`) และ `/samples/edit?sample_id=...` (สิทธิ์ `sample:edit`, ผู้ช่วยวิจัยแก้ได้เฉพาะตัวอย่างที่ตนบันทึก) ใช้ฟอร์ม [`SampleForm`](./SampleForm.tsx) ร่วมกัน ค่าสารพิษเป็นข้อความตามที่พิมพ์ (ไม่ผ่าน `Number`) การแก้ไขส่งเฉพาะฟิลด์ที่เปลี่ยนพร้อม `updated_at` และเมื่อได้ `409 VERSION_CONFLICT` จะคงข้อมูลที่กรอกไว้พร้อมปุ่ม Reload latest ส่วน `422 SAMPLE_INVALID` map `errors[]` ลงช่องกรอก ที่อยู่ที่ลงท้ายด้วย `#results` (ลิงก์ Record results ของหน้า Detail) เปิดฟอร์มแล้วเลื่อนและย้าย focus ไปที่ส่วนผลตรวจครั้งเดียว การลบ (`sample:delete` เฉพาะ Administrator) อยู่ที่หน้า Detail ผ่านกล่องยืนยัน [`ConfirmDialog`](../../shared/ui/ConfirmDialog.tsx)

เมื่อโหลดรายการ หน้า Detail หรือรายการนำเข้าล่าสุดซ้ำแล้วล้มเหลว ข้อมูลที่โหลดไว้ (และข้อความที่กำลังพิมพ์) ยังอยู่ โดยมีข้อความผิดพลาดพร้อมปุ่มลองอีกครั้งอยู่เหนือข้อมูล ยกเว้น `401`/`403` (และ `404` ของหน้า Detail) ที่นำข้อมูลออก ตัวกรองหรือหน้าใหม่ที่โหลดไม่สำเร็จไม่แสดงแถวของชุดเดิม และในรายการนำเข้ายังกด Previous กลับได้ (ยกเว้น `401`/`403` ที่นำแถบแบ่งหน้าออกด้วย)

หน้า Detail แสดง **Process timeline** (`process_logs[]` เรียงตามเวลา: ชื่อขั้น TH/EN, คำอธิบาย, ผู้บันทึก, ผู้ดำเนินการเมื่อเป็นคนละคน, เวลา `dd/mm/yyyy HH:mm`, test ID และหมายเหตุ; `conducted_by = null` แสดงเป็น "บัญชีที่ถูกลบแล้ว") ให้ทุกบัญชีที่เห็นตัวอย่างได้ ส่วนการ์ด **Approve next step** แสดงเมื่อบัญชีมี `sample:advance_process` หรือ `sample:reverse_process` (Administrator) อนุมัติได้ทีละขั้นตามลำดับ `registered → preparing → prepared → analyzing → recorded → completed` พร้อม Test ID/ผู้ดำเนินการ/Notes (ไม่บังคับ; Backend บันทึกบัญชีผู้อนุมัติเองเสมอ ช่องผู้ดำเนินการใช้เมื่อคนลงมือทำเป็นคนอื่น) ยืนยันด้วย [`ConfirmDialog`](../../shared/ui/ConfirmDialog.tsx) แล้ว `POST /api/v1/samples/{id}/process-steps` ส่ง `state` + `updated_at` ได้ `SampleDetail` กลับมาแทนแคชทันที ใต้การอนุมัติ บัญชีที่มี `sample:reverse_process` เห็นปุ่มถอยขั้นล่าสุด ยกเว้นเมื่อเหลือแค่ `registered` กล่องยืนยันมีช่องเหตุผลและบอกขั้นที่จะกลับไป แล้ว `POST /api/v1/samples/{id}/process-step-reversals` ส่ง `state` + `reason` + `updated_at` `409 PROCESS_STEP_OUT_OF_ORDER`, `PROCESS_COMPLETE`, `PROCESS_AT_START` และ `VERSION_CONFLICT` มีข้อความและปุ่ม Reload latest ของตัวเอง (คงข้อความที่พิมพ์ไว้เฉพาะเมื่อขั้นถัดไปยังเป็นขั้นเดิม), `422` แสดงที่ช่องที่ผิด ตัวอย่างที่ติดธง (`flagged`) คงสถานะ `flagged` ตลอดแม้ขั้นตอนเดินหน้าหรือถอย และ UI บอกไว้ชัดเจน ส่วนฟอร์มแก้ไขใช้ checkbox "Flag for review" ส่ง `flagged: true|false` เฉพาะเมื่อเปลี่ยน (PATCH ที่ส่ง `status` ได้ `400`)

> **เอกสารอ้างอิง:** [Backend `internal/samples`](../../../../backend/internal/samples/README.md) · [API Contract](../../../../doc/APIContract/README.md) · [Frontend README](../../../README.md)

---

## 1. โครงสร้างไฟล์ (1:1 Test Pairing)

| ไฟล์ | ไฟล์เทสคู่กัน | หน้าที่หลัก |
|---|---|---|
| [`SamplesBoundary.tsx`](./SamplesBoundary.tsx) | [`SamplesBoundary.test.tsx`](./SamplesBoundary.test.tsx) | Route gate 4 สถานะ (`loading`, `signInRequired`, `accessDenied`, authorized) ในสไตล์ CoE-GFS card, อ่าน `data_scope` จาก `session.permissions` โดยตรง (ไม่ยิง `/auth/me` ซ้ำ), ครอบ `QueryClientProvider` ต่อ `session.user.id` และส่ง `SamplesOutletContext` |
| [`SamplesPage.tsx`](./SamplesPage.tsx) | [`SamplesPage.test.tsx`](./SamplesPage.test.tsx) | พื้นที่ทำงาน Samples พร้อมปุ่มส่งออก/นำเข้า/เพิ่มที่หัวหน้า, การ์ด KPI กลาง (`KpiCards`), แท็บสถานะ, ตารางการ์ดแยกกรอบ (pill ไอคอน `Food`/`Animal feed`, `Status`, `Risk` แสดงเป็นค่าเริ่มต้น, แถวผลบวกไฮไลต์สีชมพูจาง, ปุ่ม `View` และเมนู `•••` Edit/Export ตามสิทธิ์), แบ่งหน้าฝั่งเซิร์ฟเวอร์ และเปิด pop-up ส่งออก/นำเข้าตามที่อยู่ ใต้ `Status` แสดงขั้นตอนปัจจุบัน (`process_state` อ่านด้วย `stateLabel` เหมือนใน timeline ตัวอักษรเล็กสี muted มีคำอ่าน "Current step"/"ขั้นตอนปัจจุบัน" สำหรับ screen reader) ทุกสถานะยกเว้น `completed` และไม่แสดงเมื่อ `process_state` เป็น `null` โดยความสูงแถวคงที่ ผู้ที่มีสิทธิ์ลบเห็นคอลัมน์ checkbox สำหรับเลือกหลายตัวอย่างในหน้านั้นเพื่อลบพร้อมกัน (เลือกไว้เฉพาะที่อยู่ปัจจุบัน: เปลี่ยนหน้า ขนาดหน้า ตัวกรอง แท็บ การเรียง หรือ Back แล้วล้าง และแถวที่หายจากลิสต์หลัง refetch ไม่ถูกเลือก) |
| [`SampleKpis.tsx`](./SampleKpis.tsx) | [`SampleKpis.test.tsx`](./SampleKpis.test.tsx) | การ์ดนับ 4 ใบ (`Total samples`, `Completed`, `In analysis`, `Flagged`) reuse [`KpiCards`](../../shared/ui/KpiCards.tsx) พร้อมไอคอนเฉพาะ Samples และร้อยละ |
| [`SampleExportDialog.tsx`](./SampleExportDialog.tsx) | [`SampleExportDialog.test.tsx`](./SampleExportDialog.test.tsx) | pop-up เลือกขอบเขตและรูปแบบไฟล์ แสดงตัวกรองที่จะส่งไปยัง Go และจำนวนรายการ |
| [`SampleExportButton.tsx`](./SampleExportButton.tsx) | [`SampleExportButton.test.tsx`](./SampleExportButton.test.tsx) | ปุ่มดาวน์โหลดใน pop-up ส่งออก ยกเลิกคำขอเมื่อปิด กันกดซ้ำ บอกชื่อไฟล์ที่บันทึก และแสดงข้อผิดพลาด |
| [`ImportStatus.tsx`](./ImportStatus.tsx) | [`ImportStatus.test.tsx`](./ImportStatus.test.tsx) | บรรทัดสถานะงานนำเข้าบนหน้ารายการ |
| [`useImportJob.ts`](./useImportJob.ts) | [`useImportJob.test.tsx`](./useImportJob.test.tsx) | ถามสถานะงานจนจบ และรีเฟรชข้อมูลตัวอย่างกับประวัติหนึ่งครั้งเมื่อจบ |
| [`ImportDialog.tsx`](./ImportDialog.tsx) | [`ImportDialog.test.tsx`](./ImportDialog.test.tsx) | pop-up นำเข้า เลือกโหมดและไฟล์ คุม Preview การยืนยันรหัสซ้ำ การยืนยันช่องสารพิษว่าง การส่งไฟล์ และกรณีที่ยังยืนยันไม่ได้ว่าไฟล์ถึงระบบ |
| [`ImportJob.tsx`](./ImportJob.tsx) | [`ImportJob.test.tsx`](./ImportJob.test.tsx) | ถามสถานะงานจนจบ แสดงความคืบหน้า ผล และสาเหตุที่งานหยุด |
| [`ImportHistory.tsx`](./ImportHistory.tsx) | [`ImportHistory.test.tsx`](./ImportHistory.test.tsx) | รายการนำเข้าล่าสุดแบ่งหน้า 6 คอลัมน์ (เลขที่ โหมด และผู้นำเข้าอยู่บรรทัดรองใต้ชื่อไฟล์) Administrator เห็นชื่อผู้นำเข้า เปิดผลเดิมได้ |
| [`ImportTemplate.tsx`](./ImportTemplate.tsx) | [`ImportTemplate.test.tsx`](./ImportTemplate.test.tsx) | ดาวน์โหลดแม่แบบและเลือกคอลัมน์สำหรับแม่แบบเติมรหัส |
| [`ImportReport.tsx`](./ImportReport.tsx) | [`ImportReport.test.tsx`](./ImportReport.test.tsx) | แสดงจำนวน รหัสซ้ำ รหัสไม่พบ และตารางแถวผิดแบ่งหน้า |
| [`importReason.ts`](./importReason.ts) | [`importReason.test.ts`](./importReason.test.ts) | ข้อความ TH/EN ที่บอกสาเหตุและวิธีแก้ของแถวผิดแต่ละแบบ |
| [`importApi.ts`](./importApi.ts) | [`importApi.test.ts`](./importApi.test.ts) | ตรวจ response และส่งไฟล์เดิมเป็น Multipart ผ่าน API client |
| [`importDownload.ts`](./importDownload.ts) | [`importDownload.test.ts`](./importDownload.test.ts) | สร้าง CSV รายงานพร้อม escape ค่า spreadsheet |
| [`importCopy.ts`](./importCopy.ts) | [`importCopy.test.ts`](./importCopy.test.ts) | ข้อความ Import ภาษาไทยและอังกฤษ |
| [`SampleDetailPage.tsx`](./SampleDetailPage.tsx) | [`SampleDetailPage.test.tsx`](./SampleDetailPage.test.tsx) | หน้ารายละเอียดแบบเต็มหน้าในสไตล์ CoE-GFS (ปุ่มกลับ pill คง URL filters, การ์ด Key Information แยก tile, badge สถานะ/ผลคัดกรอง, ตาราง `mycotoxin_results` คง decimal string ดิบ เช่น `0.00001` และแยก `0` จาก `<LOD` ด้วย semantic tone, ลิงก์ Record results เมื่อยังไม่มีผลและผู้ใช้แก้ไขตัวอย่างนั้นได้) |
| [`process.ts`](./process.ts) | [`process.test.ts`](./process.test.ts) | ลำดับ 6 ขั้น, หาขั้นปัจจุบัน/ถัดไปจาก log ล่าสุด, สร้าง body ของ POST (ส่ง `test_id`/`performed_by`/`notes` เมื่อกรอกเท่านั้น), จัดประเภท 409 สองแบบของ process และกรอง 422 เหลือช่องของการ์ด รวมถึง body และการจัดประเภทข้อผิดพลาดของการถอยขั้น |
| [`processCopy.ts`](./processCopy.ts) | [`processCopy.test.ts`](./processCopy.test.ts) | ข้อความ TH/EN ของ timeline/การ์ดอนุมัติ และชื่อ/คำอธิบายของแต่ละขั้น (ถ้อยคำจาก Legacy) |
| [`ProcessTimeline.tsx`](./ProcessTimeline.tsx) | [`ProcessTimeline.test.tsx`](./ProcessTimeline.test.tsx) | รายการ `<ol>` ของขั้นตอน ขั้นล่าสุดมี `aria-current="step"` และป้าย Current step |
| [`ProcessApproval.tsx`](./ProcessApproval.tsx) | [`ProcessApproval.test.tsx`](./ProcessApproval.test.tsx) | การ์ดอนุมัติขั้นถัดไปและถอยขั้นล่าสุด (Administrator เท่านั้น): ยืนยันก่อนส่ง, กันกดซ้ำ, ประกาศผลใน `role="status"` แล้วย้าย focus ไปที่ข้อความ, ข้อความและ Reload ของแต่ละ 409 |
| [`SampleFilters.tsx`](./SampleFilters.tsx) | [`SampleFilters.test.tsx`](./SampleFilters.test.tsx) | แถวตัวกรองเดียว (ช่วงวันที่อยู่ในปุ่ม Date range) กรองขณะใช้งาน โดยรอ 350 ms สำหรับช่องพิมพ์ ตรวจวันที่ก่อนส่ง ภูมิภาค จังหวัด และพันธุ์เลือกได้หลายค่า (ช่องละไม่เกิน 20) ผ่าน [`MultiChoice`](../../shared/ui/MultiChoice.tsx) จังหวัดแสดงตามภูมิภาคที่เลือก เปลี่ยนภูมิภาคแล้วลบเฉพาะจังหวัดที่อยู่นอกภูมิภาค พร้อมชิปที่ลบทีละค่าได้ อาหารหรืออาหารสัตว์กับผู้บันทึกเลือกได้ค่าเดียวผ่าน [`SingleChoice`](../../shared/ui/SingleChoice.tsx) หน้าตาจึงเหมือนตัวกรองอื่น ตัวกรอง "Sample type"/"ประเภทตัวอย่าง" (`sample_type` ซ้ำได้ใน URL) เลือกได้หลายค่าจาก `field`/`market`/`storage`/`export` แสดงคำจาก `choiceCopy.sample_type` บนปุ่ม ชื่อเข้าถึง รายการ และชิป (URL/API ยังส่ง code เดิม) ไม่ขึ้นกับ `sample-filter-options` จึงใช้ได้ขณะโหลดพื้นที่หรือโหลดล้มเหลว และถูกส่งต่อไปกับ Export และแม่แบบเติม Sample IDs (Update) ตัวกรอง "Recorded by"/"ผู้บันทึก" เลือก "ที่ฉันบันทึก" ได้ (`recorded_by=me`) |
| [`SampleError.tsx`](./SampleError.tsx) | [`SampleError.test.tsx`](./SampleError.test.tsx) | การ์ดแจ้งเตือน (`role="alert"`) พร้อมไอคอน, ป้าย monospace `Request ID`, ปุ่ม pill `Sign in` เฉพาะ `401` และ `Retry` เฉพาะ transient errors |
| [`Samples.css`](./Samples.css) | — | พาเลตและตัวอักษรของพื้นที่ทำงาน ตารางและแผงตัวกรอง responsive พร้อมธีมสว่างและมืด |
| [`sampleCriteria.ts`](./sampleCriteria.ts) | [`sampleCriteria.test.ts`](./sampleCriteria.test.ts) | ตรวจ URL ตัวกรอง (`region`, `province`, `sub_type`, `sample_type` ซ้ำได้: OR ในช่องเดียวกัน AND ข้ามช่อง ตัดช่องว่าง ค่าว่าง ค่าซ้ำ แล้วเรียง เกิน 20 ค่าถือว่า URL ไม่ถูกต้อง ช่องอื่นซ้ำไม่ได้; `sample_type` รับเฉพาะ `field`/`market`/`storage`/`export` ค่าอื่นถือว่า URL ไม่ถูกต้องเหมือน `status` ที่ไม่รู้จัก; `recorded_by` รับเฉพาะ `me`) กำหนดลำดับที่ใช้ได้บนหัวคอลัมน์ และใช้เวลารับล่าสุดก่อนและ 25 ตัวอย่างต่อหน้าเป็นค่าเริ่มต้น เลือก 50 หรือ 100 รายการได้ |
| [`samplesApi.ts`](./samplesApi.ts) | [`samplesApi.test.ts`](./samplesApi.test.ts) | อ่านรายการ รายละเอียด และตัวเลือกพื้นที่ (ตรวจ `provinces[]` แบบเดียวกับ `toxins[]`, แถวรายการมี `process_state` เป็น string ใดก็ได้หรือ `null` ส่วนรายละเอียด/ผลเขียนไม่มีฟิลด์นี้ก็รับ) รวมคำขอส่งออก CSV/XLSX ตรวจรูปแบบข้อมูล ส่งต่อ `AbortSignal` และใช้การบันทึกไฟล์ร่วมกับ Import |
| [`SampleForm.tsx`](./SampleForm.tsx) | [`SampleForm.test.tsx`](./SampleForm.test.tsx) | ฟอร์มเพิ่ม/แก้ไข (แก้ไขมี checkbox "Flag for review" แทน select สถานะ): ช่องสถานที่ตามแคตตาล็อกจังหวัดมาตรฐานของ Backend (ดูหัวข้อ 3), ช่องสารพิษสร้างจาก `toxins[]` ของ `sample-filter-options` (catalog ฝั่ง Backend ไม่รวม `UNKNOWN`; ระหว่างโหลดหรือโหลดล้มเหลวฟอร์มส่งไม่ได้และมีปุ่มลองอีกครั้ง, ผลที่บันทึกไว้นอกรายการแสดงแบบอ่านอย่างเดียว, `inputMode="decimal"`), ปุ่ม "ลบผล/เก็บผลไว้" เฉพาะผลที่บันทึกไว้แล้ว (รวมผลนอกรายการ) ซึ่งลบจริงเมื่อกดบันทึก ส่วนการล้างช่องยังคงผลเดิมไว้, ย้าย focus ไปช่องแรกที่ผิด, แสดง `errors[]` รายช่องและสรุป |
| [`SampleNewPage.tsx`](./SampleNewPage.tsx) · [`SampleEditPage.tsx`](./SampleEditPage.tsx) | [`SampleNewPage.test.tsx`](./SampleNewPage.test.tsx) · [`SampleEditPage.test.tsx`](./SampleEditPage.test.tsx) | POST/PATCH ผ่าน `useMutation`, โหลดรายละเอียดสำหรับแก้ไข (ไม่ refetch เองเพื่อไม่ทับข้อมูลที่กำลังกรอก), จัดการ 409 ด้วย Reload latest |
| [`SampleDeleteButton.tsx`](./SampleDeleteButton.tsx) | [`SampleDeleteButton.test.tsx`](./SampleDeleteButton.test.tsx) | ปุ่มลบพร้อมกล่องยืนยันที่ระบุ `sample_id`, กลับรายการพร้อมแจ้งผลเมื่อ `204` |
| [`BulkDeleteSamples.tsx`](./BulkDeleteSamples.tsx) | [`BulkDeleteSamples.test.tsx`](./BulkDeleteSamples.test.tsx) | เลือกหลายตัวอย่างในหน้ารายการแล้วลบพร้อมกัน: `BulkDeleteProvider` เก็บรายการที่เลือกและกล่องยืนยัน, `BulkDeleteTools` แสดงจำนวนที่เลือกกับปุ่มแทนที่เครื่องมือของแถบผลลัพธ์โดยตารางไม่ขยับ ส่ง `POST /api/v1/sample-deletions` ซึ่งลบทั้งหมดหรือไม่ลบเลย เมื่อได้ `404` จะบอกรหัสที่ไม่มีแล้วและเอาออกจากรายการที่เลือก |
| [`SampleNotice.tsx`](./SampleNotice.tsx) | [`SampleNotice.test.tsx`](./SampleNotice.test.tsx) | แจ้งผลสร้าง/บันทึก/ลบจาก router state |
| [`sampleWrite.ts`](./sampleWrite.ts) | [`sampleWrite.test.ts`](./sampleWrite.test.ts) | ค่าฟอร์ม, สร้าง body POST/PATCH (diff), จัดประเภทข้อผิดพลาด, กติกาสิทธิ์แก้ไข, กติกา district (บังคับเมื่อสร้าง และเมื่อแก้ไขตัวอย่างที่มี district อยู่แล้ว), `withProvince` (ภูมิภาคตามจังหวัด + เคลียร์ district), PATCH ส่ง `region`+`province` คู่กันเสมอ, รหัสผลที่จะลบ (`removed` → `remove_mycotoxin_results`), map `REGION_MISMATCH` ไปที่ช่องจังหวัด, ทำแคช sample ให้ stale |
| [`formCopy.ts`](./formCopy.ts) | [`formCopy.test.ts`](./formCopy.test.ts) | ข้อความฟอร์ม TH/EN และข้อความตามรหัสข้อผิดพลาดของเซิร์ฟเวอร์ |
| [`copy.ts`](./copy.ts) | [`copy.test.ts`](./copy.test.ts) | พจนานุกรมคำแปล TH/EN (`sampleCopy`, `statusCopy`, `foodCopy`, `sortCopy`) ล็อกคีย์ตรงกัน 100% |

---

## 2. การทดสอบและการตรวจสอบ

```bash
cd frontend
bun run test -- src/features/samples
bun run lint
```

---

## 3. สถานที่ในฟอร์ม: แคตตาล็อกจังหวัด (Batch 2C)

`GET /api/v1/sample-filter-options` คืน `provinces[] { province, province_th, region, districts[] }` เรียงตามภูมิภาคแล้วจังหวัด (ฟอร์มเรียงจังหวัดในแต่ละภูมิภาคใหม่ตามป้ายที่แสดง ภาษาไทยจึงเรียงตาม ก-ฮ) `listSampleFilterOptions` ปฏิเสธ response ที่ `provinces` ผิดรูปเหมือนที่ทำกับ `toxins` ตัวกรองหน้ารายการยังใช้ `locations` จากตัวอย่างที่มีอยู่ ไม่เปลี่ยน

- **จังหวัด**: `<select>` แบบ `<optgroup>` ต่อภูมิภาค (บังคับ, มี option ว่าง "Choose a province") ป้าย EN คือชื่ออังกฤษ ป้าย TH คือชื่อไทยตามด้วยชื่ออังกฤษในวงเล็บ (ภูมิภาคเหมือนกัน, ชื่ออยู่ใน `regionNames` ของ [`formCopy.ts`](./formCopy.ts))
- **ภูมิภาค**: ไม่มีช่องกรอก แสดงเป็นป้าย `Region: Central` ท้ายแถวชื่อช่องจังหวัด (prop `aside` ของ `FormField` อยู่นอก `<label>` จึงไม่ปนกับชื่อช่อง) ป้ายอยู่ใน `<output>` ที่มีอยู่ตลอด screen reader จึงอ่านเมื่อภูมิภาคเปลี่ยน ค่าที่ส่งเป็นชื่ออังกฤษของแคตตาล็อกเสมอ
- **อำเภอ/เขต**: ข้อความอิสระ มี `<datalist>` ของจังหวัดที่เลือก (ว่างก็ไม่แสดง) เปลี่ยนจังหวัดแล้วเคลียร์ district **เฉพาะเมื่อค่านั้นมาจากรายการของจังหวัดเก่าและจังหวัดใหม่ไม่มีค่านั้น** ข้อความที่ผู้ใช้พิมพ์เองไม่ถูกลบ
- **จังหวัดที่บันทึกไว้แต่ไม่อยู่ในแคตตาล็อก**: แสดงเป็น option ที่เลือกอยู่และติดป้าย "not in the list" พร้อมคำอธิบาย คงภูมิภาคเดิมไว้ ช่องอื่นบันทึกได้โดยไม่ส่ง `region`/`province` (PATCH ส่งเฉพาะที่เปลี่ยน) ขณะแคตตาล็อกยังโหลดไม่เสร็จจะไม่ติดป้าย
- **ข้อผิดพลาด 422**: `REGION_MISMATCH` (field `region`) ถูกย้ายไปที่ช่องจังหวัดเพื่อให้ผู้ใช้แก้ได้และ focus ไปที่ select; จังหวัดที่ไม่รู้จักคือ `INVALID_ENUM` บน `province`

---

## 4. กรอกผลสารพิษให้เร็ว และแถบบันทึกที่ติดขอบล่าง

- **ค้นหา**: ค้นจากรหัสหรือชื่อ ไม่สนตัวพิมพ์ ช่องว่าง และ `-` (`t2` เจอ `T-2`, `ht-2` เจอ `HT2`) กด Enter ในช่องนี้ไม่ส่งฟอร์ม
- **ปุ่มกลุ่มสารพิษ**: กลุ่มมาจาก `family` ของ API ค่าที่ไม่มีหรือไม่รู้จักนับเป็น `other` เพราะหน้าเว็บอาจ deploy ก่อน API กลุ่มที่ไม่มีสารพิษไม่แสดงปุ่ม
- **"กรอกแล้ว"**: จำรายการ ณ ตอนที่กด ช่องที่กำลังลบค่าเพื่อพิมพ์ใหม่จึงไม่หายไป กดซ้ำเพื่อดูรายการล่าสุด ส่วนตัวเลขเป็นค่าปัจจุบันเสมอ (ไม่นับช่องว่างและผลที่ทำเครื่องหมายลบ)
- **การกรองแค่ซ่อนช่อง**: ค่าในช่องที่ซ่อนยังถูกส่ง ช่องที่มี error แสดงเสมอเพื่อให้ focus ไปถึง และผลที่ไม่มีช่องกรอกแสดงเสมอ
- **ปุ่ม `<LOD`**: กดเพื่อใส่ `<LOD` กดอีกครั้งเพื่อล้าง ข้ามเมื่อกด Tab (`tabIndex={-1}`) เพราะพิมพ์ `<LOD` หรือ `ND` ในช่องได้อยู่แล้ว
- **แถบบันทึก**: ติดขอบล่างของหน้าต่าง ยกเว้นหน้าต่างเตี้ยกว่า `30rem` ซึ่งแถบอยู่ท้ายฟอร์มตามปกติ ข้อผิดพลาดที่ไม่ผูกกับช่อง (เช่น มีคนบันทึกก่อน หรือ session หมดอายุ) แสดงในแถบ ส่วนรายการช่องที่ผิดอยู่เหนือแถบ หน้าเว้นระยะให้ช่องที่ได้ focus ไม่ถูก header หรือแถบบังด้วย `scroll-padding-block`
