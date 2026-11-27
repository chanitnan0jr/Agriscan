# `src/features/samples` — Scoped Sample List, Filters & Mycotoxin Detail

ฟีเจอร์รายการตัวอย่าง (`/samples`) และรายละเอียดผลตรวจสารพิษจากเชื้อรา (`/samples/detail?sample_id=...`) ภายใต้สิทธิ์ `sample:view_list_detail` (`own_samples` / `lab_all_samples`), จัดการแคชด้วย **TanStack Query v5**, คงความละเอียดทศนิยมเป็น exact decimal string และแสดง `"<LOD"` ตาม `is_below_lod`

> **เอกสารอ้างอิง:** [Backend `internal/samples`](../../../../backend/internal/samples/README.md) · [API Contract](../../../../doc/APIContract/README.md) · [Frontend README](../../../README.md)

---

## 1. โครงสร้างไฟล์ (1:1 Test Pairing)

| ไฟล์ | ไฟล์เทสคู่กัน | หน้าที่หลัก |
|---|---|---|
| [`SamplesBoundary.tsx`](./SamplesBoundary.tsx) | [`SamplesBoundary.test.tsx`](./SamplesBoundary.test.tsx) | Route gate 4 สถานะ (`loading`, `signInRequired`, `accessDenied`, authorized) ในสไตล์ CoE-GFS card, อ่าน `data_scope` จาก `session.permissions` โดยตรง (ไม่ยิง `/auth/me` ซ้ำ), ครอบ `QueryClientProvider` ต่อ `session.user.id` และส่ง `SamplesOutletContext` |
| [`SamplesPage.tsx`](./SamplesPage.tsx) | [`SamplesPage.test.tsx`](./SamplesPage.test.tsx) | พื้นที่ทำงาน Samples พร้อม KPI, แท็บสถานะ, ตารางที่เลือกคอลัมน์ได้, แบ่งหน้าฝั่งเซิร์ฟเวอร์ และส่งออก CSV ตามตัวกรองเมื่อมีสิทธิ์ |
| [`SampleDetailPage.tsx`](./SampleDetailPage.tsx) | [`SampleDetailPage.test.tsx`](./SampleDetailPage.test.tsx) | หน้ารายละเอียดแบบเต็มหน้าในสไตล์ CoE-GFS (ปุ่มกลับ pill คง URL filters, การ์ด Key Information แยก tile, badge สถานะ/ผลคัดกรอง, ตาราง `mycotoxin_results` คง decimal string ดิบ เช่น `0.00001` และแยก `0` จาก `<LOD` ด้วย semantic tone) |
| [`SampleFilters.tsx`](./SampleFilters.tsx) | [`SampleFilters.test.tsx`](./SampleFilters.test.tsx) | กรองขณะใช้งาน โดยรอ 350 ms สำหรับช่องพิมพ์ ตรวจวันที่ก่อนส่ง และเลือกจังหวัดตามภูมิภาค พร้อมชิปที่ลบทีละค่าได้ |
| [`SampleDisclosure.tsx`](./SampleDisclosure.tsx) | [`SampleDisclosure.test.tsx`](./SampleDisclosure.test.tsx) | แผงควบคุมที่เปิดจาก toolbar และเมนูรายละเอียด ปิดด้วย Escape หรือคลิกด้านนอก |
| [`SampleError.tsx`](./SampleError.tsx) | [`SampleError.test.tsx`](./SampleError.test.tsx) | การ์ดแจ้งเตือน (`role="alert"`) พร้อมไอคอน, ป้าย monospace `Request ID`, ปุ่ม pill `Sign in` เฉพาะ `401` และ `Retry` เฉพาะ transient errors |
| [`Samples.css`](./Samples.css) | — | พาเลตและตัวอักษรของพื้นที่ทำงาน ตารางและแผงตัวกรอง responsive พร้อมธีมสว่างและมืด |
| [`sampleCriteria.ts`](./sampleCriteria.ts) | [`sampleCriteria.test.ts`](./sampleCriteria.test.ts) | ตรวจ URL ตัวกรอง กำหนดลำดับที่ใช้ได้บนหัวคอลัมน์ และใช้เวลารับล่าสุดก่อนและ 25 ตัวอย่างต่อหน้าเป็นค่าเริ่มต้น เลือก 50 หรือ 100 รายการได้ |
| [`samplesApi.ts`](./samplesApi.ts) | [`samplesApi.test.ts`](./samplesApi.test.ts) | อ่านรายการ รายละเอียด และตัวเลือกพื้นที่ รวมคำขอส่งออก CSV ตรวจรูปแบบข้อมูลและส่งต่อ `AbortSignal` |
| [`copy.ts`](./copy.ts) | [`copy.test.ts`](./copy.test.ts) | พจนานุกรมคำแปล TH/EN (`sampleCopy`, `statusCopy`, `foodCopy`, `sortCopy`) ล็อกคีย์ตรงกัน 100% |

---

## 2. การทดสอบและการตรวจสอบ

```bash
cd frontend
bun run test -- src/features/samples
bun run lint
```

