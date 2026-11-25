# `src/features/samples` — Scoped Sample List, Filters & Mycotoxin Detail

ฟีเจอร์รายการตัวอย่าง (`/samples`) และรายละเอียดผลตรวจสารพิษจากเชื้อรา (`/samples/detail?sample_id=...`) ภายใต้สิทธิ์ `sample:view_list_detail` (`own_samples` / `lab_all_samples`), จัดการแคชด้วย **TanStack Query v5**, คงความละเอียดทศนิยมเป็น exact decimal string และแสดง `"<LOD"` ตาม `is_below_lod`

> **เอกสารอ้างอิง:** [Backend `internal/samples`](../../../../backend/internal/samples/README.md) · [API Contract](../../../../doc/APIContract/README.md) · [Frontend README](../../../README.md)

---

## 1. โครงสร้างไฟล์ (1:1 Test Pairing)

| ไฟล์ | ไฟล์เทสคู่กัน | หน้าที่หลัก |
|---|---|---|
| [`SamplesBoundary.tsx`](./SamplesBoundary.tsx) | [`SamplesBoundary.test.tsx`](./SamplesBoundary.test.tsx) | Route gate 4 สถานะ (`loading`, `signInRequired`, `accessDenied`, authorized), อ่าน `data_scope` จาก `session.permissions` โดยตรง (ไม่ยิง `/auth/me` ซ้ำ), ครอบ `QueryClientProvider` ต่อ `session.user.id` และส่ง `SamplesOutletContext` |
| [`SamplesPage.tsx`](./SamplesPage.tsx) | [`SamplesPage.test.tsx`](./SamplesPage.test.tsx) | ตาราง Sample แบบ server-paginated, แยกสถานะ `empty` ใน scope กับ `noMatches` ของตัวกรอง, คงแถบตัวกรองเมื่อได้ `0` รายการ และซ่อมเลขหน้าที่เกินช่วงอัตโนมัติ |
| [`SampleDetailPage.tsx`](./SampleDetailPage.tsx) | [`SampleDetailPage.test.tsx`](./SampleDetailPage.test.tsx) | แสดงข้อมูลตัวอย่างและตาราง `mycotoxin_results` (คง decimal string ดิบ เช่น `0.00001`, แยก `0` จาก `<LOD`), คง URL filters ในลิงก์กลับ และแจ้ง `role="alert"` เมื่อ `sample_id` ไม่ถูกต้อง |
| [`SampleFilters.tsx`](./SampleFilters.tsx) | [`SampleFilters.test.tsx`](./SampleFilters.test.tsx) | ฟอร์มกรอง 10 ฟิลด์ (`search`, `region`, `province`, `sub_type`, `food_feed_type`, `status`, `from`, `to`, `sort`, `page_size`) ที่ซิงก์กับ URL search params และตรวจวันที่กลับด้านฝั่ง client |
| [`SampleError.tsx`](./SampleError.tsx) | [`SampleError.test.tsx`](./SampleError.test.tsx) | แสดง error state (`role="alert"`) พร้อม `Request ID`, แสดงปุ่ม `Sign in` เฉพาะ `401` และปุ่ม `Retry` เฉพาะ transient errors |
| [`sampleCriteria.ts`](./sampleCriteria.ts) | [`sampleCriteria.test.ts`](./sampleCriteria.test.ts) | ตรวจและ normalize URL query params (`parseSampleCriteria`, ตัดค่า default `page=1`, `sort=received_at_desc`, `page_size=25`, clamp `page_size <= 100`), `samplesUrl` และ `sampleDetailUrl` |
| [`samplesApi.ts`](./samplesApi.ts) | [`samplesApi.test.ts`](./samplesApi.test.ts) | เรียก `GET /api/v1/samples` และ `GET /api/v1/sample-details?sample_id=...` พร้อม runtime type guards (`isSummary`, `isDetail`, `isToxin`) และส่งต่อ `AbortSignal` |
| [`copy.ts`](./copy.ts) | [`copy.test.ts`](./copy.test.ts) | พจนานุกรมคำแปล TH/EN (`sampleCopy`, `statusCopy`, `foodCopy`, `sortCopy`) ล็อกคีย์ตรงกัน 100% |

---

## 2. การทดสอบและการตรวจสอบ

```bash
cd frontend
bun run test -- src/features/samples
bun run lint
```

