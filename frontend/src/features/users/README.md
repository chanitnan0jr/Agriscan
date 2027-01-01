# `src/features/users` — จัดการผู้ใช้

`/users` สำหรับผู้ที่มีสิทธิ์ `user:manage` เท่านั้น ระบบเป็นแบบเชิญ: ผู้ดูแลสร้างบัญชีและส่งมอบรหัสผ่านชั่วคราวเอง ไม่มีการส่งอีเมล

> **อ้างอิง:** [API Contract](../../../../doc/APIContract/README.md) · [Account Feature](../account/README.md)

## โครงสร้างไฟล์ (1:1 Test Pairing)

| ไฟล์ | หน้าที่ |
|---|---|
| [`UsersPage.tsx`](./UsersPage.tsx) | ด่านสิทธิ์และ `QueryClient` ของฟีเจอร์ |
| [`UsersWorkspace.tsx`](./UsersWorkspace.tsx) | หัวหน้า (left accent bar), แถบสรุป 4 ตัวเลข, แถบตัวกรอง, ตาราง, ตัวกรองใน URL, วาง dialog |
| [`UsersKpis.tsx`](./UsersKpis.tsx), [`useUserCounts.ts`](./useUserCounts.ts) | การ์ดสรุป 4 ใบคลิกกรองตารางได้ (`Total User`, `Active User`, `Inactive User`, `Researcher`) พร้อมไอคอนและสัดส่วนทศนิยม 1 ตำแหน่ง การ์ด Researcher นับและกรองเฉพาะบทบาท `researcher` |
| [`shared/i18n/initials.ts`](../../shared/i18n/initials.ts) | อักษรย่อของ avatar (รองรับชื่อไทย) |
| [`useUserActions.ts`](./useUserActions.ts) | ฟอร์ม, การยืนยัน, โหลดเวอร์ชันล่าสุด, รหัสผ่านชั่วคราว และประกาศผล |
| [`shared/ui/useModalDialog.ts`](../../shared/ui/useModalDialog.ts) | เปิด dialog, คืน focus และให้เจ้าของตัดสินการกด Escape |
| [`UsersTable.tsx`](./UsersTable.tsx) | ตาราง, สวิตช์สถานะ, ปุ่มต่อแถว และแบ่งหน้า |
| [`UserFilters.tsx`](./UserFilters.tsx) | ค้นหา (debounce), บทบาทและสถานะด้วย `SingleChoice` เก็บใน URL |
| [`UserFormDialog.tsx`](./UserFormDialog.tsx) | pop-up (`shared/ui/ModalDialog`) สร้าง/แก้ไข เลือกได้ห้าบทบาทพร้อมคำอธิบายสิทธิ์ ค่าเริ่มต้นคือ Researcher แก้ไขส่ง `updated_at` กับช่องที่เปลี่ยนเท่านั้น |
| [`UserConfirmDialog.tsx`](./UserConfirmDialog.tsx) | ยืนยันรีเซ็ต ปิด/เปิดใช้งาน ลบ |
| [`TemporaryPasswordDialog.tsx`](./TemporaryPasswordDialog.tsx) | แสดงรหัสผ่านชั่วคราวครั้งเดียว คัดลอกได้ |
| [`usersApi.ts`](./usersApi.ts), [`usersCriteria.ts`](./usersCriteria.ts), [`usersWrite.ts`](./usersWrite.ts), [`usersCopy.ts`](./usersCopy.ts) | API, URL filter, ตรวจฟอร์มและจัดประเภท error, ข้อความ TH/EN |

## กติกา

- รหัสผ่านชั่วคราวอยู่ใน state ของหน้าเท่านั้น ห้ามเข้า URL, web storage, log หรือ cache ของ react-query (การเขียนเรียก API ตรง ไม่ใช้ `useMutation`) ปิด dialog แล้วทิ้ง
- แถวของตัวเองมีเฉพาะ "แก้ไข" (เปลี่ยนได้แค่ชื่อ) ลิงก์ไป `/account` และแสดงสถานะอย่างเดียว
- ปิด/เปิดใช้งานด้วยสวิตช์ในคอลัมน์สถานะ กดแล้วต้องยืนยันก่อนจึงส่งคำขอ
- การ์ดสรุปนับทุกบัญชีโดยไม่ขึ้นกับตัวกรอง API ไม่มี summary จึงอ่าน `total` จาก `GET /api/v1/users?…&page_size=1` สามครั้ง (query key ขึ้นต้น `users` จึงรีเฟรชหลังการเปลี่ยนแปลง) ถ้านับไม่สำเร็จแสดง `—`
- ปุ่มลบมีเฉพาะบัญชีที่ `deletable`
- ไอคอน "ดูประวัติการใช้งาน" อยู่ในช่องการดำเนินการ เปิด `/audit?user_id=`
- `VERSION_CONFLICT`: ข้อมูลที่พิมพ์ยังอยู่จนกว่าจะกด "โหลดเวอร์ชันล่าสุด" ซึ่งอ่าน `GET /api/v1/users/{id}` (ผู้ใช้ที่หลุดตัวกรองไม่ถือว่าหายไป); `404` ปิดฟอร์มและแจ้งว่าไม่มีผู้ใช้นี้แล้ว
- คอลัมน์วิธีเข้าสู่ระบบ: รอเปลี่ยนรหัสผ่านชั่วคราว, Google, รหัสผ่าน, Google + รหัสผ่าน หรือ "ไม่มีวิธีเข้าสู่ระบบ" พร้อมลิงก์กดรีเซ็ตทันที (บัญชีอื่น)
- ปุ่มจัดการต่อแถวเป็นไอคอน (`Edit`, `Reset password`, `View activity`, `Delete`) พร้อมปุ่ม `My account` บนแถวตัวเอง และ pagination แสดงช่วง `Showing X–Y of Z users`, `Rows per page` (`10`, `25`, `50`, `100`) และเลขหน้า
- Escape ไม่ทิ้งรหัสผ่านชั่วคราวที่ยังไม่ได้คัดลอก ต้องกด "ปิด"
- โหลดรายชื่อซ้ำไม่สำเร็จ ตารางยังอยู่และมีข้อความผิดพลาดพร้อมปุ่มลองอีกครั้งอยู่ด้านบน ยกเว้น `401`/`403` ที่นำตารางออก
