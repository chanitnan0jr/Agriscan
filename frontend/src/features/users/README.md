# `src/features/users` — จัดการผู้ใช้

`/users` สำหรับผู้ที่มีสิทธิ์ `user:manage` เท่านั้น ระบบเป็นแบบเชิญ: ผู้ดูแลสร้างบัญชีและส่งมอบรหัสผ่านชั่วคราวเอง ไม่มีการส่งอีเมล

> **อ้างอิง:** [API Contract](../../../../doc/APIContract/README.md) · [Account Feature](../account/README.md)

## โครงสร้างไฟล์ (1:1 Test Pairing)

| ไฟล์ | หน้าที่ |
|---|---|
| [`UsersPage.tsx`](./UsersPage.tsx) | ด่านสิทธิ์และ `QueryClient` ของฟีเจอร์ |
| [`UsersWorkspace.tsx`](./UsersWorkspace.tsx) | ลิสต์และตัวกรองใน URL, วาง dialog |
| [`useUserActions.ts`](./useUserActions.ts) | ฟอร์ม, การยืนยัน, โหลดเวอร์ชันล่าสุด, รหัสผ่านชั่วคราว และประกาศผล |
| [`shared/ui/useModalDialog.ts`](../../shared/ui/useModalDialog.ts) | เปิด dialog, คืน focus และให้เจ้าของตัดสินการกด Escape |
| [`UsersTable.tsx`](./UsersTable.tsx) | ตาราง ปุ่มต่อแถว และแบ่งหน้า |
| [`UserFilters.tsx`](./UserFilters.tsx) | ค้นหา (debounce), บทบาท, สถานะ เก็บใน URL |
| [`UserFormDialog.tsx`](./UserFormDialog.tsx) | สร้าง/แก้ไข; แก้ไขส่ง `updated_at` กับช่องที่เปลี่ยนเท่านั้น |
| [`UserConfirmDialog.tsx`](./UserConfirmDialog.tsx) | ยืนยันรีเซ็ต ปิด/เปิดใช้งาน ลบ |
| [`TemporaryPasswordDialog.tsx`](./TemporaryPasswordDialog.tsx) | แสดงรหัสผ่านชั่วคราวครั้งเดียว คัดลอกได้ |
| [`usersApi.ts`](./usersApi.ts), [`usersCriteria.ts`](./usersCriteria.ts), [`usersWrite.ts`](./usersWrite.ts), [`usersCopy.ts`](./usersCopy.ts) | API, URL filter, ตรวจฟอร์มและจัดประเภท error, ข้อความ TH/EN |

## กติกา

- รหัสผ่านชั่วคราวอยู่ใน state ของหน้าเท่านั้น ห้ามเข้า URL, web storage, log หรือ cache ของ react-query (การเขียนเรียก API ตรง ไม่ใช้ `useMutation`) ปิด dialog แล้วทิ้ง
- แถวของตัวเองมีเฉพาะ "แก้ไข" (เปลี่ยนได้แค่ชื่อ) และลิงก์ไป `/account`
- ปุ่มลบมีเฉพาะบัญชีที่ `deletable`
- ไอคอน "ดูประวัติการใช้งาน" อยู่ในช่องชื่อ (ไม่เพิ่มความสูงแถว) เปิด `/audit?user_id=`
- `VERSION_CONFLICT`: ข้อมูลที่พิมพ์ยังอยู่จนกว่าจะกด "โหลดเวอร์ชันล่าสุด" ซึ่งอ่าน `GET /api/v1/users/{id}` (ผู้ใช้ที่หลุดตัวกรองไม่ถือว่าหายไป); `404` ปิดฟอร์มและแจ้งว่าไม่มีผู้ใช้นี้แล้ว
- คอลัมน์การเข้าสู่ระบบ: รอเปลี่ยนรหัสผ่านชั่วคราว, Google, รหัสผ่าน, ทั้งสองอย่าง หรือ "ไม่มีวิธีเข้าสู่ระบบ" พร้อมคำแนะนำให้รีเซ็ต
- Escape ไม่ทิ้งรหัสผ่านชั่วคราวที่ยังไม่ได้คัดลอก ต้องกด "ปิด"
