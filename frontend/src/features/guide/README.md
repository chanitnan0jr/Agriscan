# `src/features/guide` — คู่มือผู้ใช้และเอกสาร API

- `/guide` เปิดได้ทุกคนรวมผู้เยี่ยมชม (lazy) เนื้อหาเป็นข้อมูลมีชนิดต่อภาษา วาดด้วย renderer เดียว ไม่ใช้ Markdown หรือ HTML ดิบ
- `/guide/api` สำหรับผู้ที่เข้าสู่ระบบ อ่าน `GET /api/v1/openapi.json` อย่างเดียว ไม่มีปุ่มลองเรียก

> **อ้างอิง:** [API Contract](../../../../doc/APIContract/README.md) · [Permission Matrix](../../../../doc/PermissionMatrix/README.md) · [App Shell](../../app/README.md)

## โครงสร้างไฟล์ (1:1 Test Pairing)

| ไฟล์ | หน้าที่ |
|---|---|
| [`GuidePage.tsx`](./GuidePage.tsx) | สารบัญ + หัวข้อ |
| [`guideContent.ts`](./guideContent.ts) | เนื้อหา TH/EN และชนิด `GuideLabels` |
| [`GuideBlocks.tsx`](./GuideBlocks.tsx) | วาด block; ลิงก์ไปหน้าที่ผู้อ่านเปิดไม่ได้จะไม่แสดง |
| [`GuideTable.tsx`](./GuideTable.tsx) | ตารางเลื่อนได้ใช้ร่วมกัน (caption แสดงในคู่มือ แต่เป็น `sr-only` ในเอกสาร API) |
| [`guideCopy.ts`](./guideCopy.ts) | หัวเรื่องของหน้าคู่มือ |
| [`useHashTarget.ts`](./useHashTarget.ts) | `#anchor` เลื่อนและ focus (เปิด `<details>` ให้ด้วย) |
| [`ApiDocsPage.tsx`](./ApiDocsPage.tsx) | ด่านเข้าสู่ระบบ โหลดเอกสาร กรอง จัดกลุ่มตาม tag |
| [`ApiOperationCard.tsx`](./ApiOperationCard.tsx), [`ApiTables.tsx`](./ApiTables.tsx), [`ApiExample.tsx`](./ApiExample.tsx) | หนึ่ง endpoint, ตาราง, ตัวอย่าง JSON พร้อมปุ่มคัดลอก |
| [`apiSpec.ts`](./apiSpec.ts), [`apiSchema.ts`](./apiSchema.ts), [`apiCopy.ts`](./apiCopy.ts) | อ่านเอกสาร OpenAPI, ตาม `$ref` (รวม schema ที่อ้างตัวเอง), ข้อความ TH/EN |

## กติกา

- ชื่อปุ่ม ช่อง และขีดจำกัดของฟีเจอร์อื่นส่งเข้ามาจาก [`app/guideLabels.ts`](../../app/guideLabels.ts) ห้ามพิมพ์ซ้ำใน feature นี้
- ค่าที่ frontend ไม่มีค่าคงที่ พิมพ์ไว้ใน `guideContent.ts` และต้องแก้ตาม backend: สิทธิ์ (`rbac/policy.go`), กติการหัส (`samples/mutation.go`), คอลัมน์นำเข้า (`ingestion/parser.go`), อายุ preview 15 นาที (`ingestion/token.go`), prefill 100 รหัส (`ingestion/service.go`), Excel 10,000 แถว (`export/service.go`), รหัสผ่านชั่วคราว 72 ชั่วโมง (`users/service.go`), ชื่อภูมิภาคที่ไฟล์รับ (`locations/locations.go`), กลุ่มขั้นต่ำ 5 ของแดชบอร์ดสาธารณะ (`snapshot/payload.go`)
- พิมพ์ (print) ได้เฉพาะเนื้อหา ไม่มี header, sidebar, footer หรือสารบัญ
