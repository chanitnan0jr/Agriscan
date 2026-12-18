# Samples Import Implementation Plan

**เป้าหมาย** ย้าย workflow นำเข้าจาก Samples เดิมให้ครบ ตั้งแต่แม่แบบและไฟล์จากแล็บ ไปจนถึงตรวจข้อมูล ยืนยันรหัสซ้ำ บันทึก และแก้แถวผิดผ่านหน้า Samples ปัจจุบัน

**สถาปัตยกรรม** เปิดหน้า `/samples/import` จาก toolbar เดิม โหลดหน้าเมื่อใช้งาน ส่งไฟล์ต้นฉบับให้ Go ตรวจและบันทึก ใช้ PostgreSQL 16 เป็นแหล่งข้อมูลจริง React รับผิดชอบสถานะและการแสดงผล

**เครื่องมือ** React 19, TypeScript, React Router, TanStack Query, Go ingestion, Vitest และ Playwright

**Baseline** `feat/legacy-frontend-migration` ที่ `0ae6bcf` และ legacy ที่ `a660f88` แผนนี้ขยาย [งาน Import ในแผนหลัก](2026-11-25-legacy-frontend-migration.md#4-import-csvxlsx) โดยใช้ [User Stories](../UserStory/Import.md), [API Contract](../APIContract/README.md#import-confirmation) และ [ภาพอ้างอิงหน้าเดิม](frontend-reference/README.md) เป็นเกณฑ์ตรวจรับ

**สถานะการทำงาน** หน้า Import ใช้ Preview และ Commit จาก Go สำหรับทั้งสองโหมด แม่แบบเติมรหัสใช้ XLSX เพื่อเก็บรหัสเป็นข้อความตามเดิม ดาวน์โหลด CSV ของแถวผิดได้ทั้งจาก Preview และ Commit เพื่อใช้ตรวจไฟล์ต้นฉบับ

## ขอบเขตและความเข้ากันได้

| พฤติกรรมจากหน้าเดิม | ทางเข้าหรือกติกาในระบบใหม่ |
| --- | --- |
| `SampleList.tsx` → `UnifiedImportForm.tsx` เปิด Import Data และเลือก Register New Samples หรือ Update Lab Results | เพิ่มปุ่ม **Import Data** ข้าง Export เปิดหน้าเดียวพร้อมตัวเลือกสองโหมด ใช้สิทธิ์รายโหมด คงตัวกรอง sort และหน้าของ Samples ผ่าน URL เมื่อกดกลับ |
| `AddSampleForm.tsx` render ฟอร์มกรอกมือและมี handler ของ import/รายงานเดิมที่ UI ไม่ได้เรียก | ใช้คู่เทียบสำหรับรูปแบบรายงานและตรวจแถว ให้ `/samples/import` เป็นทางเข้าจากไฟล์ การกรอกทีละรายการ แก้ไขทั่วไป ลบ และ Request Investigation เป็นคนละฟีเจอร์ |
| แม่แบบลงทะเบียน และแม่แบบผลตรวจที่เติม Sample ID จากรายการที่กรอง | ดาวน์โหลดแม่แบบ CSV/XLSX จาก Go สำหรับทั้งสองโหมด เพิ่มแม่แบบ Update เติมรหัสจาก **หน้าปัจจุบัน** โดยระบุขอบเขตและให้เลือกคอลัมน์ผลตรวจก่อน ตามงาน 7 |
| CSV, XLSX, LC-MS/MS หัวสองแถว และ Dashboard Results CSV ที่มี Screening Result | รับ CSV UTF-8 และ XLSX เดิม ทดสอบไฟล์จริงทั้งสี่กลุ่ม หัวที่ Go รองรับให้ใช้ parser เดิม ไฟล์ Dashboard ที่จะสร้าง Sample ต้องมี `region`, `province`, `sub_type` ส่วนไฟล์ที่ใช้แก้ผลของ Sample ที่มีอยู่ใช้ Update ได้เมื่อหัวผลตรวจตรงสัญญา |
| UI เดิมแสดง `.xls` แต่ `toCsvFile` เรียก `workbook.xlsx.load` | รับ `.csv` และ `.xlsx` ตามสัญญา แจ้งวิธีบันทึก `.xls` เป็น `.xlsx` หรือ CSV UTF-8 ก่อนส่ง |
| Dashboard Results ตรวจรูปแบบแล้วเข้าเส้นทาง S3/job polling เพื่อสร้างหรือปรับ Sample อัตโนมัติ | ใช้การตรวจไฟล์ Go และการยืนยันก่อนเขียนทับ โหมด Create สร้างหรือข้าม/เขียนทับรหัสที่ยืนยัน ส่วน Update จับคู่ `sample_id` ตรงตามไฟล์ แสดงขั้นตอนที่กำลังทำแบบไม่ระบุเปอร์เซ็นต์ |
| ผลตรวจ import, แถวผิด, รหัสไม่ตรง และดาวน์โหลดรายงานในบางทางเข้าของ legacy | แสดงสรุปในหน้าเดียวตามจำนวนจาก API แยกแถวผิด รหัสไม่พบ และแถวที่ข้าม รายงาน CSV สำหรับแถวผิดอยู่ในงาน 8 |

แหล่งโค้ดเดิมที่ต้องเทียบใน `agriscan-pro` ได้แก่ `frontend/src/features/samples/components/{SampleList,UnifiedImportForm,AddSampleForm}.tsx`, `frontend/src/lib/{dataImport,api}.ts` และ `backend/samples/{views.py,services/ingestion_service.py,tests/test_bulk_import.py}` หยิบลำดับเลือกโหมด ตำแหน่งแม่แบบและตัวเลือกไฟล์ ตลอดจนข้อความที่ช่วยตรวจงานจาก component เดิมมาใช้กับ shell ปัจจุบัน

## งาน 1 เก็บ fixture และปิดช่องว่างไฟล์เก่า

- [ ] ใช้ข้อมูลทดสอบที่สังเคราะห์ขึ้นจากหัวไฟล์ legacy สร้างตัวอย่าง 4 กลุ่ม ได้แก่ แม่แบบสร้างใหม่พร้อมผลตรวจ, แม่แบบแก้ผล, Dashboard Results แบบหัวเดิม และ LC-MS/MS สองแถวทั้ง CSV/XLSX เทียบผลที่โค้ดเดิมทำกับผลที่สเปกปัจจุบันกำหนด บันทึกข้อแตกต่างที่ตั้งใจให้เปลี่ยน
- [ ] เพิ่มกรณี `Result (positive/negative)` ใน [parser_test.go](../../backend/internal/ingestion/parser_test.go) หัวนี้ normalize เป็น `resultpositivenegative` ขณะที่ [parser.go](../../backend/internal/ingestion/parser.go) มี `result` กับ `screeningresult` ตรวจว่า Screening Result เดินทางถึงฐานจริง แล้วเพิ่ม alias ใน `metadataAliases` ถ้าเทสยืนยันว่าขาด รวมไฟล์ตัวอย่างที่มีแค่หัวผลคัดกรองโดยไม่มีคอลัมน์สารพิษไว้ด้วย
- [ ] ทดสอบ Dashboard CSV ที่ไม่มีหัวหรือค่าของ `region`/`province` ให้ Create รายงานสิ่งที่ต้องเติม และให้ Update ทำงานเมื่อรหัสตรงและมีหัวผลตรวจ เทียบไฟล์เก่าที่แล็บใช้จริง หากมี alias เพิ่มเติมให้เพิ่มเฉพาะที่มี fixture และมีความหมายเดียวกัน ทดสอบรหัสมีศูนย์นำหน้าให้คงรหัสตามไฟล์ การเทียบแบบเดารหัสจาก timestamp หรือเติมศูนย์ต้องผ่านการยืนยันกับทีมข้อมูล เพราะอาจจับคู่ผิด Sample
- [ ] ตรวจ `0.00001`, ศูนย์จริง, `<LOD`, ช่องสารพิษว่าง, ไม่มีคอลัมน์สารนั้น, วันที่ Excel 1900/1904, วันที่ว่าง, `TEST-`, ค่าติดลบ และหัว `Final Conc.` แยกจาก `RT`/`Area` ใช้ catalog 41 ชนิดของ Go โดยตรง

**เกณฑ์ผ่าน** fixture ที่เข้ากติกาได้ผลตรงกันตามสเปก ส่วนไฟล์ที่ต้องแก้ให้แสดงหัว ค่าหรือรหัสที่ผู้ใช้ต้องแก้ก่อนส่งใหม่ เก็บผลเทียบ legacy ในงาน review ก่อนเปิดให้ใช้กับไฟล์แล็บ

## งาน 2 เพิ่มทางเข้าและตรวจสิทธิ์

- [ ] เพิ่ม lazy route และสถานะ active workspace ใน [AppRoutes.tsx](../../frontend/src/app/AppRoutes.tsx) วาง route ตรงให้ [SamplesBoundary.tsx](../../frontend/src/features/samples/SamplesBoundary.tsx) รับผู้ใช้ที่มี `sample:import_create` **หรือ** `sample:import_results` โดยไม่ผูก route Import กับสิทธิ์ List หรือ Export ให้ `GET`/`POST` ตรวจสิทธิ์ใน Go ซ้ำ
- [ ] ส่งสิทธิ์ของแต่ละโหมดจาก permission list ให้ UI ใช้ร่วมกัน คำนวณสิทธิ์ Overwrite จาก `sample:import_results` และให้ Go ตัดสินเจ้าของรายแถว `sample:import_create` ของ Admin มี scope `own_samples` สำหรับรายการที่สร้างเอง แต่สิทธิ์อัปเดตของ Admin มี scope `lab_all_samples` จึงต้องใช้ action ให้ถูกตัว
- [ ] เพิ่มลิงก์ Import Data ข้าง Export ใน [SamplesPage.tsx](../../frontend/src/features/samples/SamplesPage.tsx) ส่งเฉพาะ query ของรายการที่ผ่าน parser เดิม ปุ่มกลับรองรับทั้งการเปิดตรงและมาจากรายการ URL เก็บ query กับโหมดได้ เก็บไฟล์ token และ Preview/Commit response ในหน่วยความจำของบัญชีที่กำลังใช้งาน และทิ้งเมื่อเปลี่ยนบัญชีหรือ scope
- [ ] เพิ่ม `ImportPage.tsx` และ `ImportPage.test.tsx` ใช้ `Samples.css` และ design tokens ปัจจุบัน วางตัวเลือกโหมด แม่แบบ ช่องไฟล์ และผลตรวจเป็นส่วนต่อกันบนพื้นเดียว ใช้หัวข้อกับเส้นคั่น ตารางรายงานเลื่อนในแนวนอนบนจอเล็กและแบ่งหน้าตามจำนวนแถว ใช้ input ที่มี label และใช้งานผ่านคีย์บอร์ด แสดงสถานะผ่าน live region และย้าย focus ไปหัวข้อผลเมื่อขั้นตอนเปลี่ยน เพิ่มข้อความ TH/EN ใน `copy.ts` กับเทสคู่กัน

**เกณฑ์ผ่าน** Guest เปิดลิงก์ตรงแล้ว Sign in ต่อที่ URL เดิม บัญชีที่ถูกปฏิเสธไม่ยิง Import API บัญชีที่มีสิทธิ์เพียงโหมดเดียวเห็นและใช้ได้เฉพาะโหมดนั้น และกดกลับรายการแล้วยังได้ filter/หน้าเดิม

## งาน 3 เชื่อมแม่แบบและ Multipart API

- [ ] ขยาย `frontend/src/shared/api/client.ts` และ `client.test.ts` ให้รับ `FormData` ด้วยทางเดียวกับ JSON โดยให้ browser ตั้ง multipart boundary คง bearer token, RFC 9457, `request_id` และการยกเลิก ตรวจว่า JSON calls เดิมส่ง header/body เหมือนเดิม
- [ ] เพิ่ม `frontend/src/features/samples/importApi.ts` กับ `importApi.test.ts` ตรวจ DTO จาก `unknown` ทั้งตัวนับ รายการรหัส และ `failed_rows` ซึ่งมี `row_number`, `sample_id`, `code`, `import_error`, `raw_row` ใช้ `apiDownload` กับ `GET /api/v1/import-templates?mode=create|update&format=csv|xlsx` ตรวจชื่อไฟล์จาก `Content-Disposition` และเคลียร์ object URL หลังสั่งดาวน์โหลด ใช้รูปแบบเดียวกับ [SampleExportButton.tsx](../../frontend/src/features/samples/SampleExportButton.tsx)
- [ ] ให้เลือกหรือลากไฟล์ได้หนึ่งไฟล์ ใช้ validator เดียวกันสำหรับทั้งสองทาง ตรวจชนิดจากนามสกุลแบบไม่สนตัวพิมพ์ ไฟล์ว่างและขนาดเกิน `20 MiB` ก่อนส่ง Go เป็นผู้ตัดสินรูปแบบจริง ส่ง `File` เดิมใน `FormData` ทั้ง Preview และ Commit ให้ browser อ่าน payload ผลลัพธ์ครั้งเดียว ตรวจ timeout ของคำขออัปโหลดและรับรายงานผ่าน Caddy/CloudFront ก่อนเลือกค่าฝั่ง UI แยกจากค่าเริ่มต้น 15 วินาทีของ shared client

| ขั้นตอน | ฟิลด์ Multipart ที่ส่ง |
| --- | --- |
| `POST /api/v1/imports/preview` | `mode`, `file` |
| `POST /api/v1/imports` โหมด Create | `mode`, `file`, `preview_token`, `confirmed_duplicate_ids` เป็น JSON string array, `duplicate_policy=skip` หรือ `overwrite` ส่ง `[]` และ `skip` เมื่อไม่พบรหัสซ้ำ |
| `POST /api/v1/imports` โหมด Update | `mode`, `file` |

**เกณฑ์ผ่าน** ดาวน์โหลดได้ครบสี่ชุด CSV/XLSX × Create/Update และส่งไฟล์ TSV ที่เปลี่ยนนามสกุลหรือ XLSX เสียแล้วได้ข้อความจาก Go ตามจริง ตรวจ `400/401/403/413/422/429/503` และ JSON ที่ตอบมาไม่ครบ

## งาน 4 ทำ Preview และยืนยันรหัสซ้ำ

- [ ] ใช้ discriminated union ใน `ImportPage.tsx` สำหรับไฟล์พร้อมตรวจ, กำลังตรวจ, ตรวจแล้ว, กำลังบันทึก, ผลยืนยันแล้ว และผลยังยืนยันไม่ได้ ยกเลิก Preview เดิมเมื่อเปลี่ยนไฟล์หรือโหมดและทิ้งผลจากคำขอเก่า คำขอดาวน์โหลดแม่แบบใช้สถานะของปุ่มเอง
- [ ] ให้ทั้งสองโหมดเริ่มจาก **ตรวจไฟล์ → บันทึก** เพื่อให้ผู้ใช้เห็นผลก่อนเขียน Create ต้องใช้ token สำหรับไฟล์เดิมเสมอ อายุ 15 นาที Update ใช้ Preview ใน UI เพื่อตรวจแถวก่อนส่ง โดย Commit อัปโหลดไฟล์เดิมพร้อมโหมดตามสัญญาและตรวจสิทธิ์อีกครั้ง ระบุว่ายอด Preview อาจเปลี่ยนตอนบันทึกจริง
- [ ] แสดงยอดแถวทั้งหมด แถวที่ผ่านการตรวจ แถวผิด รหัสไม่พบ และรหัสซ้ำ ชุด `duplicate_sample_ids` มีรหัสเดิมที่ Go พบในโหมด Create และ `valid_rows` นับแถวซ้ำที่ผ่าน parse ด้วย จึงแยกป้าย **ผ่านการตรวจ** จาก **บันทึกสำเร็จ** สำหรับ duplicate ภายในไฟล์ใช้ `DUPLICATE_IN_FILE` ในรายงานแถวผิด
- [ ] ใช้ตัวเลือก Skip/Overwrite หนึ่งค่าต่อชุดรหัสที่ยืนยัน ให้ผู้ใช้เลือกเมื่อเจอรหัสซ้ำ ส่งชุดที่ตรงกับ token ทุกค่าแม้แบ่งหน้ารายการ Overwrite มีคำอธิบายว่าจะเขียนข้อมูลตัวอย่างและผลตามไฟล์ ช่อง metadata ว่างบางช่องอาจล้างค่าเดิม ส่วน Update คง metadata และอัปเดตเฉพาะผลที่ระบุ แสดงขอบเขตเจ้าของที่ Go จะตรวจ
- [ ] แยก `PREVIEW_INVALID` ให้กลับไปตรวจไฟล์อีกครั้ง กรณีรหัสเพิ่งซ้ำหรือหายไประหว่าง Preview/Commit ให้รายงาน `DUPLICATE_REQUIRES_CONFIRMATION` เฉพาะแถวและคงผลของแถวอื่นไว้

**เกณฑ์ผ่าน** เปลี่ยนไฟล์ โหมด หรือบัญชีแล้วใช้ Preview เก่าไม่ได้ ทดสอบ token หมดอายุ ชุดรหัสไม่ตรง และการชนระหว่างสองบัญชีด้วย API จริง

## งาน 5 บันทึกและรับมือผลได้บางแถว

- [ ] กันกด Commit ซ้ำทั้งที่ handler และปุ่ม จำกัดการเปลี่ยนโหมด/ไฟล์ระหว่างส่ง แสดงข้อความว่ากำลังบันทึก ใช้ `beforeunload` เฉพาะระหว่าง Commit และให้ปุ่มกลับรายการในหน้านี้ขอยืนยันก่อนออก ใช้ `BrowserRouter` ที่มีอยู่ คำขอ Commit ส่งจาก user action ครั้งเดียว คำขอ Preview ที่ล้มเหลวชั่วคราวให้ผู้ใช้ลองใหม่ได้
- [ ] แสดง `created_count`, `overwritten_count`, `updated_count`, `skipped_count`, จำนวนแถวผิด และจำนวนรหัสไม่พบจาก Commit แยกผลสำเร็จบางแถวกับกรณีที่ไม่มีแถวบันทึกได้ แสดงเลขแถว Sample ID และสาเหตุ แยกกลุ่มรหัสไม่พบ และคงสรุปให้ตรวจจนผู้ใช้เริ่มรอบใหม่
- [ ] หาก timeout, ขาดเครือข่าย หรือ response อ่านไม่ครบหลังเริ่มส่ง ให้ขึ้น **ยังยืนยันผลไม่ได้** พร้อมทางกลับไปดูรายการล่าสุดและ `request_id` ถ้ามี `502/503/504` จาก proxy หลังส่งให้จัดในกลุ่มเดียวกันเมื่อยืนยันไม่ได้ว่า Go รับคำขอหรือยัง คำตอบ `PREVIEW_INVALID` จาก Go พากลับ Preview ได้ กรณีผลสำเร็จบางแถว ให้ส่งใหม่เฉพาะแถวที่แก้แล้ว
- [ ] ทำเทสตอบ Commit ช้า กดซ้ำ สลับบัญชีระหว่างคำขอ และตัดการรับ response หลัง Go เริ่มเขียน ยืนยันกับ `updated_at` และ audit ว่าไม่มีการบันทึกซ้ำจาก UI ต่อให้ browser ยกเลิกการรอ ผลในฐานอาจมีได้เพราะ Go บันทึกทีละแถว

**เกณฑ์ผ่าน** ไฟล์ที่มีแถวดีและแถวผิดได้ผลตามจริง PostgreSQL และ audit ตรงกับรายงาน แถวของผู้อื่นคงเจ้าของ ข้อมูล ผลตรวจ และ audit เดิมสำหรับ Researcher ที่ถูกปฏิเสธ

## งาน 6 ตรวจการอัปเดต Samples และ Dashboard

- [ ] ตรวจ lifecycle ของ QueryClient ใน `SamplesBoundary.tsx` และ [DashboardPage.tsx](../../frontend/src/features/dashboard/DashboardPage.tsx) ปัจจุบัน cache ถูกสร้างในแต่ละ route boundary และจะถูกสร้างใหม่เมื่อออกจาก boundary แล้วกลับมา ใช้พฤติกรรมนี้สำหรับ route ที่ remount หากมีส่วนที่ยัง mount อยู่ ให้ invalidate query ที่เป็นของบัญชีนั้น (`sample-list`, `sample-detail`, `sample-locations`, `dashboard`) หลังมีแถวเขียนสำเร็จหรือผล Commit ยังยืนยันไม่ได้ ใช้ callback ที่ app เป็นผู้ประกอบเมื่อจำเป็น
- [ ] ทดสอบ List/Filter Options/Detail/Dashboard เปิดแล้วได้ข้อมูลใหม่ การ Update ผลอย่างเดียวคง location/date และหากมี weather query ที่ยัง mount ให้คง cache เดิม ส่วน Create/Overwrite ต้องตรวจว่าการเปลี่ยนพื้นที่หรือวันที่สะท้อนใน weather criteria ถูกต้องเมื่อเปิด Dashboard

**เกณฑ์ผ่าน** หลังสร้างและแก้ผลแล้ว ตรวจได้จาก Samples → Detail → Dashboard → Export CSV/XLSX โดยผู้ใช้ที่มีสิทธิ์ ตัวกรองและผลของแต่ละบัญชียังคงกติกา scope เดิม

## งาน 7 คืนความสามารถแม่แบบ Update ที่เติม Sample ID

- [ ] รักษาแม่แบบมาตรฐานจาก Go เป็นปุ่มดาวน์โหลดหลัก เพิ่ม **แม่แบบผลตรวจพร้อมรหัสจากหน้าปัจจุบัน** เป็นตัวเลือก เรียก List ด้วย query เดิมและสิทธิ์อ่านใน Go ให้ผู้ใช้เห็นจำนวนและขอบเขต ปิดตัวเลือกเมื่อเปิดโดยตรงไม่มีบริบทรายการหรือเมื่อไม่มีสิทธิ์อ่าน ใช้ Go ตรวจสิทธิ์และ scope ต่อรหัสก่อนส่งออกแม่แบบ
- [x] ให้ผู้ใช้เลือกคอลัมน์ที่จะกรอกอย่างน้อยหนึ่งคอลัมน์ ใช้ Screening Result และรหัสจาก catalog เดียวกับ parser `GET /api/v1/import-templates?mode=update&format=columns` คืนคอลัมน์ให้เลือก `POST /api/v1/import-templates` รับ `{ sample_ids, columns }` จำกัดชุดรหัสตามขนาดหน้าสูงสุดและตรวจสิทธิ์ทั้งอ่านและอัปเดตก่อนคืน XLSX ตาม [API Contract](../APIContract/README.md)
- [ ] แจ้งข้างตัวเลือกและไฟล์ Update ว่าช่องสารพิษว่างในคอลัมน์ที่ส่งจะบันทึกเป็น `<LOD>` ถ้าไม่ต้องการเปลี่ยนผลของสารนั้นต้องเอาคอลัมน์ออก ทดสอบด้วยไฟล์ที่เลือก AFB1 อย่างเดียวแล้ว DON/OTA คงเดิม และทดสอบการอัปโหลดแม่แบบที่เติมรหัสแต่ยังไม่ได้กรอกค่า ให้ผู้ใช้เห็นคำเตือนก่อนกดบันทึกใน Update เสมอ

**เกณฑ์ผ่าน** ไม่มีรหัสของบัญชีอื่นในไฟล์แม่แบบและการดาวน์โหลดแม่แบบธรรมดายังได้หัวเดิม ตรวจความต่างระหว่างคอลัมน์ไม่ถูกส่ง ช่องว่าง และศูนย์จริงกับ Go และฐานหลัง Commit

## งาน 8 รายงาน CSV สำหรับแก้แถวที่ผิด

- [x] ทำ CSV เฉพาะ `failed_rows` ของ Preview หรือ Commit รอบนั้นตาม [US-IMP-03](../UserStory/Import.md#us-imp-03) แสดงรหัสไม่พบและจำนวนที่ข้ามแยกตาม API ปัจจุบัน ใช้รายงานเพื่อแก้ไฟล์ต้นฉบับ
- [x] ใช้ `frontend/src/features/samples/importDownload.ts` และเทสคู่กัน รักษาเลขแถว สาเหตุ และคอลัมน์ที่มีในผลตอบกลับ รองรับ UTF-8 BOM, comma, quotes, newline และภาษาไทย พร้อม escape ข้อมูลที่ spreadsheet ตีความเป็นสูตรและแยกหัวที่ชนชื่อคอลัมน์รายงาน
- [x] แยกคอลัมน์ชื่อซ้ำใน `raw_row` ด้วยเลขคอลัมน์เพื่อให้รายงานมีค่าทั้งสองช่อง รายงาน CSV ใช้ชี้จุดที่ต้องแก้ในไฟล์ต้นฉบับ การกู้ลำดับ ค่าก่อน trim และโครงหัวสองแถวเพื่อ round-trip จะต้องมีข้อมูลโครงไฟล์เพิ่มจาก parser

**เกณฑ์ผ่าน** แก้แถวผิดและนำกลับเข้าได้ตามประเภทไฟล์ที่ระบุใน UI ทุกคอลัมน์ที่สัญญาว่ารองรับคงรายละเอียด และรายงานของผู้ใช้เดิมหายเมื่อเปลี่ยน session

## ตรวจรับและปล่อยใช้งาน

| ด่าน | วิธีตรวจ |
| --- | --- |
| Backend | จาก `backend/` ชี้ `DATABASE_URL` ไปที่ PostgreSQL 16 สำหรับทดสอบที่ลง migration แล้ว รัน `go test -race -count=1 -v -coverprofile=coverage.out ./...`, `go tool cover -func=coverage.out`, `golangci-lint run ./...` ต้องได้ coverage 100% และ lint 0 issues ดูว่า store integration tests รันจริง รัน `go test -run='^$' -bench='^BenchmarkPreviewCSV20MB$' -benchmem ./internal/ingestion` เพื่อวัด baseline |
| Frontend | จาก `frontend/` รัน `bun run build`, `bun run lint`, `bun run test` และ `bun run test:mutation` ในส่วน transition, RBAC และ multipart ที่เปลี่ยน ตรวจ bundle ว่า Import ถูกโหลดเมื่อเข้า route และไม่มี parser Excel/CSV ในชุด JS ของ Samples |
| Playwright ผ่าน Docker | ใช้ stack ของ migration บนพอร์ต `5174` และ DB ทดสอบเท่านั้น ทำวงจรดาวน์โหลดแม่แบบ → Preview → Commit → Detail → Dashboard → Export ด้วย Guest, Researcher A/B และ Admin ใช้ไฟล์ใหม่ต่อการทดสอบ ตรวจข้อมูล/audit ใน DB และ capture 1440 × 1000 กับ ~390 × 844 ทั้ง TH/EN, light/dark, คีย์บอร์ด, error และ partial success เทียบกับภาพอ้างอิง |
| ขนาดและ timeout | ทดสอบ CSV/XLSX ใกล้และเกิน 20 MiB, ไฟล์มีแถวผิดจำนวนมาก, 429 จาก limiter และการตัด response ระหว่าง Commit ผ่าน proxy จริง วัด TTFB, เวลาทั้งหมด, memory ฝั่ง browser/API, ขนาด diagnostic และพื้นที่ `/tmp` เทียบกับ Go `ReadTimeout=30s` / `WriteTimeout=60s` และ timeout ของ CloudFront ตัวจริง จำกัด DOM ด้วย pagination ส่วนการปรับ API ให้แบ่ง diagnostics ใช้ผลวัดเป็นเกณฑ์ |
| การปล่อย | เปิดให้ Researcher/Admin กลุ่มทดสอบหลังงาน 1–6 ผ่านและมีข้อมูลทดสอบครบ เปิดทั่วไปเมื่อทดสอบไฟล์จริงและสรุปการรองรับงาน 7–8 แล้ว ใช้ build ของ preview สำหรับทยอยตรวจ และถอย frontend ไป image ก่อนเปิด Import เมื่อพบเขียนข้อมูลผิด สิทธิ์หลุด หรือ timeout ซ้ำ ผู้ดูแลระบบตรวจ audit ของรอบที่ได้รับผลกระทบก่อนตัดสินใจแก้ข้อมูล |

**สถานะ Backup** API Contract ระบุการตั้งสำรองหลังมีแถวเขียนสำเร็จ และ [entrypoint ปัจจุบัน](../../backend/cmd/agriscan/main.go) ยังไม่ได้ wire backup งานนี้ตรวจสถานะรอบนำเข้าและ audit แยกจาก backup ทีม Backend ต้องยืนยันการตั้งสำรองก่อนปิดเกณฑ์ MVP เต็ม

**การ review** เมื่อทำจริง แบ่ง commit ตามด่านที่ทดสอบได้ ได้แก่ compatibility, route/API, Preview/Commit, diagnostics และ Playwright/rollout ตรวจแต่ละ diff ด้วย code review และ ponytail โดยดูว่ามี workflow ซ้ำ, nested cards, client-side spreadsheet parser, query client ที่เพิ่มโดยไม่จำเป็น หรือการ retry Commit หรือไม่

**ผลตรวจใน Docker** ใช้ port `5174` และ PostgreSQL 16 แยก ทดสอบด้วยข้อมูลจำลองที่ใช้หัว `Sample ID,Type,Sub-type,Result (positive/negative)` ของ Legacy และหัว LC-MS/MS สองแถว ตรวจ Skip, Overwrite ตาม scope, รายงานแถวผิด, ค่าทศนิยมและ `<LOD`, แม่แบบ XLSX ที่เลือก AFB1, Detail, Dashboard และ Export CSV/XLSX เพิ่มกรณีรหัสชนหลัง Preview และผล Commit ที่ browser รับไม่ครบ CSV 19.93 MiB จำนวน 5,100 แถว Preview ผ่าน Caddy ใน 0.59 วินาทีในการวัดหนึ่งรอบ ยังต้องตรวจไฟล์จริงของแล็บและ timeout ของ CloudFront ก่อนปล่อยทั่วไป
