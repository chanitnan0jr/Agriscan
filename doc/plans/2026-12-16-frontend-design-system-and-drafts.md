# แผน Design System และ Draft รายหน้า (Frontend Migration รอบ 2)

ทำให้ทุกหน้าใช้ภาษาออกแบบเดียวกันตาม [Frontend Design System](../../.agents/rules/frontend-design-system.md) แล้วให้ subagent (Sonnet) แต่ละตัว redesign หน้าของตัวเองใน git worktree แยกกัน หลังจากนั้นผู้ดูแลหลักจะ review โดยเทียบกับภาพ legacy ใน [frontend-reference](frontend-reference/README.md)

## สิ่งที่ตัดสินแล้ว (2026-12-16)

- ใช้ **Workspace shell** กับทุกหน้า รวมถึง Home
- **Editorial shell** ยังเก็บไว้ สลับได้ที่ `SHELL_VARIANT` ใน [`app/shell.ts`](../../frontend/src/app/shell.ts)
- Merge `feat/legacy-frontend-migration` เข้า main แล้ว (`30ca35e`) งาน Export, Import และ Internal Dashboard ที่มีอยู่ใช้เป็นฐานของ draft
- ตัวอ่าน Snapshot v2 ที่ยังทำไม่เสร็จถูกพักไว้ที่ `9436d63` agent ที่ทำ Public Dashboard จะนำกลับมาใช้
- ภาพ legacy ใช้กำหนดข้อมูลและลำดับ ส่วนหน้าตาต้องเป็น workspace ทั้งหมด
- ฟีเจอร์ legacy นอก MVP ห้ามนำมา ได้แก่ EU, threshold simulation, LLM summary และ Real-time

## Draft รายหน้า

| Agent | หน้า / route | ฐานโค้ด | ภาพ legacy |
|---|---|---|---|
| A | Internal Dashboard `/dashboard` (มี `dashboard:view_internal`) | `features/dashboard/DashboardPage.tsx` และ component กราฟที่มีอยู่ | [internal](frontend-reference/legacy-dashboard-internal.jpg) · [map](frontend-reference/legacy-dashboard-map.jpg) · [mobile](frontend-reference/legacy-dashboard-mobile.jpg) · [empty](frontend-reference/legacy-dashboard-empty.jpg) |
| B | Public Dashboard `/dashboard` (Guest และบัญชีที่ไม่มีสิทธิ์ internal) | `features/dashboard/PublicDashboardPage.tsx` (ตอนนี้เป็น draft slot) + `snapshotApi` จาก `9436d63` | [public](frontend-reference/legacy-dashboard-public.jpg) |
| C | Import `/samples/import` | `features/samples/ImportPage.tsx`, `ImportTemplate`, `ImportReport` | [create](frontend-reference/legacy-import-create.jpg) · [update](frontend-reference/legacy-import-update.jpg) · [mobile](frontend-reference/legacy-import-mobile.jpg) |
| D | Export `/samples/export` + เมนู Export ในหน้า Samples | `features/samples/SampleExportPage.tsx`, `SampleExportButton` | [export menu](frontend-reference/legacy-export-menu.jpg) |

**เกณฑ์ของ draft**
- ผ่าน `scripts/verify.sh frontend` (pairing, typecheck, lint, test coverage 100%, build)
- ส่งภาพ Playwright 1440×1000 และ 390×844 ทั้ง TH/EN และ light/dark พร้อมภาพสถานะ empty และ error
- ยังไม่ต้องรัน mutation (`--full`) จะรันตอน harden

## Review และ harden

1. เทียบภาพ draft กับภาพ legacy และ checklist §8 ของ [Design System](../../.agents/rules/frontend-design-system.md)
2. ส่ง feedback ให้ agent เดิมแก้ ไม่เกิน 2 รอบ
3. Merge ทีละ branch แล้วรัน `scripts/verify.sh --full` (mutation ≥ 90%) และ commit ทีละ feature โดยไม่ push
4. Public Dashboard สำหรับ Guest เปิดใช้จริงได้หลัง publisher v2 ผ่าน privacy tests ตาม [แผนหลัก](2026-11-25-legacy-frontend-migration.md#7-public-dashboard-และการสลับไป-v2) เท่านั้น
