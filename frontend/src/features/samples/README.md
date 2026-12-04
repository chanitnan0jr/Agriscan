# `src/features/samples` — Samples, Mycotoxin Detail, Import & Export

ฟีเจอร์รายการตัวอย่าง (`/samples`) และรายละเอียดผลตรวจสารพิษจากเชื้อรา (`/samples/detail?sample_id=...`) ภายใต้สิทธิ์ `sample:view_list_detail` (`own_samples` / `lab_all_samples`), จัดการแคชด้วย **TanStack Query v5**, คงความละเอียดทศนิยมเป็น exact decimal string และแสดง `"<LOD"` ตาม `is_below_lod`

`/samples/export` ใช้สิทธิ์ `sample:export_records` ของตัวเอง รองรับ CSV/XLSX สำหรับทั้งหมดในขอบเขตสิทธิ์หรือทั้งหมดที่ตรงกับตัวกรองจากหน้า Samples ลิงก์กลับใช้ URL เดิม ส่วนคำขอดาวน์โหลดตัด `page` และ `page_size` ออก ตัวเลือก CSV/XLSX อ้างจาก `frontend/src/features/samples/components/SampleList.tsx` ของ Legacy ที่ commit `a660f88266f2` ไฟล์จริงและ audit มาจาก Go Export API หน้า Detail แสดงทางลัด CSV/XLSX เมื่อโหลดตัวอย่างสำเร็จและบัญชีมีสิทธิ์ส่งออก ใช้ `sample_id` ของตัวอย่างนั้น ส่วนเงื่อนไขเดิมใช้คืนหน้า Detail และรายการเท่านั้น

`/samples/import` ใช้สิทธิ์ `sample:import_create` หรือ `sample:import_results` ตามโหมด ดาวน์โหลดแม่แบบ CSV/XLSX ตรวจและบันทึกไฟล์เดิมผ่าน Go หลังตรวจโหมด Create ให้เลือกข้ามหรือเขียนทับเมื่อพบรหัสซ้ำ โหมด Update ใช้แม่แบบ XLSX ที่เติมรหัสจากหน้ารายการเดิมและเลือกคอลัมน์ผลตรวจได้ ผลแถวผิดมีเลขแถวและ CSV สำหรับตรวจไฟล์ต้นฉบับ [แผนและการเทียบ Legacy](../../../../doc/plans/samples-import-migration.md)

> **เอกสารอ้างอิง:** [Backend `internal/samples`](../../../../backend/internal/samples/README.md) · [API Contract](../../../../doc/APIContract/README.md) · [Frontend README](../../../README.md)

---

## 1. โครงสร้างไฟล์ (1:1 Test Pairing)

| ไฟล์ | ไฟล์เทสคู่กัน | หน้าที่หลัก |
|---|---|---|
| [`SamplesBoundary.tsx`](./SamplesBoundary.tsx) | [`SamplesBoundary.test.tsx`](./SamplesBoundary.test.tsx) | Route gate 4 สถานะ (`loading`, `signInRequired`, `accessDenied`, authorized) ในสไตล์ CoE-GFS card, อ่าน `data_scope` จาก `session.permissions` โดยตรง (ไม่ยิง `/auth/me` ซ้ำ), ครอบ `QueryClientProvider` ต่อ `session.user.id` และส่ง `SamplesOutletContext` |
| [`SamplesPage.tsx`](./SamplesPage.tsx) | [`SamplesPage.test.tsx`](./SamplesPage.test.tsx) | พื้นที่ทำงาน Samples พร้อม KPI, แท็บสถานะ, ตารางที่เลือกคอลัมน์ได้, แบ่งหน้าฝั่งเซิร์ฟเวอร์ และส่งออก CSV ตามตัวกรองเมื่อมีสิทธิ์ |
| [`SampleExportPage.tsx`](./SampleExportPage.tsx) | [`SampleExportPage.test.tsx`](./SampleExportPage.test.tsx) | เลือกขอบเขตและรูปแบบไฟล์ พร้อมแสดงตัวกรองที่จะส่งไปยัง Go |
| [`SampleExportButton.tsx`](./SampleExportButton.tsx) | [`SampleExportButton.test.tsx`](./SampleExportButton.test.tsx) | ดาวน์โหลดจากหน้า Samples และ Export ใช้การยกเลิกคำขอ กันกดซ้ำ และแสดงข้อผิดพลาดชุดเดียวกัน |
| [`ImportPage.tsx`](./ImportPage.tsx) | [`ImportPage.test.tsx`](./ImportPage.test.tsx) | เลือกโหมดและไฟล์ คุม Preview/Commit การยืนยันรหัสซ้ำและผลที่ยังยืนยันไม่ได้ |
| [`ImportTemplate.tsx`](./ImportTemplate.tsx) | [`ImportTemplate.test.tsx`](./ImportTemplate.test.tsx) | ดาวน์โหลดแม่แบบและเลือกคอลัมน์สำหรับแม่แบบเติมรหัส |
| [`ImportReport.tsx`](./ImportReport.tsx) | [`ImportReport.test.tsx`](./ImportReport.test.tsx) | แสดงจำนวน รหัสซ้ำ รหัสไม่พบ และตารางแถวผิดแบ่งหน้า |
| [`importApi.ts`](./importApi.ts) | [`importApi.test.ts`](./importApi.test.ts) | ตรวจ response และส่งไฟล์เดิมเป็น Multipart ผ่าน API client |
| [`importDownload.ts`](./importDownload.ts) | [`importDownload.test.ts`](./importDownload.test.ts) | สร้าง CSV รายงานพร้อม escape ค่า spreadsheet |
| [`importCopy.ts`](./importCopy.ts) | [`importCopy.test.ts`](./importCopy.test.ts) | ข้อความ Import ภาษาไทยและอังกฤษ |
| [`SampleDetailPage.tsx`](./SampleDetailPage.tsx) | [`SampleDetailPage.test.tsx`](./SampleDetailPage.test.tsx) | หน้ารายละเอียดแบบเต็มหน้าในสไตล์ CoE-GFS (ปุ่มกลับ pill คง URL filters, การ์ด Key Information แยก tile, badge สถานะ/ผลคัดกรอง, ตาราง `mycotoxin_results` คง decimal string ดิบ เช่น `0.00001` และแยก `0` จาก `<LOD` ด้วย semantic tone) |
| [`SampleFilters.tsx`](./SampleFilters.tsx) | [`SampleFilters.test.tsx`](./SampleFilters.test.tsx) | กรองขณะใช้งาน โดยรอ 350 ms สำหรับช่องพิมพ์ ตรวจวันที่ก่อนส่ง และเลือกจังหวัดตามภูมิภาค พร้อมชิปที่ลบทีละค่าได้ |
| [`SampleDisclosure.tsx`](./SampleDisclosure.tsx) | [`SampleDisclosure.test.tsx`](./SampleDisclosure.test.tsx) | แผงควบคุมที่เปิดจาก toolbar และเมนูรายละเอียด ปิดด้วย Escape หรือคลิกด้านนอก |
| [`SampleError.tsx`](./SampleError.tsx) | [`SampleError.test.tsx`](./SampleError.test.tsx) | การ์ดแจ้งเตือน (`role="alert"`) พร้อมไอคอน, ป้าย monospace `Request ID`, ปุ่ม pill `Sign in` เฉพาะ `401` และ `Retry` เฉพาะ transient errors |
| [`Samples.css`](./Samples.css) | — | พาเลตและตัวอักษรของพื้นที่ทำงาน ตารางและแผงตัวกรอง responsive พร้อมธีมสว่างและมืด |
| [`sampleCriteria.ts`](./sampleCriteria.ts) | [`sampleCriteria.test.ts`](./sampleCriteria.test.ts) | ตรวจ URL ตัวกรอง กำหนดลำดับที่ใช้ได้บนหัวคอลัมน์ และใช้เวลารับล่าสุดก่อนและ 25 ตัวอย่างต่อหน้าเป็นค่าเริ่มต้น เลือก 50 หรือ 100 รายการได้ |
| [`samplesApi.ts`](./samplesApi.ts) | [`samplesApi.test.ts`](./samplesApi.test.ts) | อ่านรายการ รายละเอียด และตัวเลือกพื้นที่ รวมคำขอส่งออก CSV/XLSX ตรวจรูปแบบข้อมูล ส่งต่อ `AbortSignal` และใช้การบันทึกไฟล์ร่วมกับ Import |
| [`copy.ts`](./copy.ts) | [`copy.test.ts`](./copy.test.ts) | พจนานุกรมคำแปล TH/EN (`sampleCopy`, `statusCopy`, `foodCopy`, `sortCopy`) ล็อกคีย์ตรงกัน 100% |

---

## 2. การทดสอบและการตรวจสอบ

```bash
cd frontend
bun run test -- src/features/samples
bun run lint
```

