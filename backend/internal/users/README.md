# `internal/users` — การจัดการบัญชีผู้ใช้โดย Administrator

สร้าง แก้ไข ปิดใช้งาน reset รหัสผ่าน และลบบัญชี รวมถึงสร้าง Administrator คนแรก แยก 3 Layer (`Handler → Service → Store`) ระบบเป็นแบบเชิญเท่านั้นและไม่ส่งอีเมลเชิญ (ลิงก์ตั้งรหัสผ่านใหม่ทางอีเมลอยู่ใน [`auth`](../auth/README.md))

> **เอกสารอ้างอิง:** [API Contract §2.3](../../../doc/APIContract/README.md#accounts) · [`internal/auth`](../auth/README.md) · [`internal/rbac`](../rbac/README.md)

---

## 1. โครงสร้างไฟล์ (1:1 Test Pairing)

| Layer / Role | ไฟล์ | ไฟล์เทสคู่กัน | หน้าที่หลัก |
|---|---|---|---|
| Transport | [`handler.go`](./handler.go) | [`handler_test.go`](./handler_test.go) | 6 routes ใต้ `/api/v1/users` (`NoStore` + `rbac.Require(user:manage)`) |
| Business Logic | [`service.go`](./service.go) | [`service_test.go`](./service_test.go) | paging, ออกรหัสผ่านชั่วคราว (`Config.TemporaryPasswordTTL`, ค่าเริ่มต้น 72 ชั่วโมง), Administrator คนแรก |
| Validation | [`validate.go`](./validate.go) | [`validate_test.go`](./validate_test.go) | อีเมล, ชื่อ, role และ `errors[]` ของ `USER_INVALID` |
| Persistence (อ่าน) | [`store.go`](./store.go) | [`store_test.go`](./store_test.go) | list/get, `neverUsed` (นิยามเดียวของ `deletable`) |
| Persistence (เขียน) | [`store_write.go`](./store_write.go) | [`store_write_test.go`](./store_write_test.go) | create/update/reset/delete พร้อม `audit_logs` ใน transaction เดียว |
| Persistence (`create-admin`) | [`store_admin.go`](./store_admin.go) | [`store_admin_test.go`](./store_admin_test.go) | สร้างหรือแทนที่ Administrator ที่ยังไม่มีใครรับไป |

## 2. กติกาที่บังคับใน transaction

- ทุกการเขียน (create/update/reset/delete) ล็อกแถวเป้าหมายและแถว Administrator ตามลำดับ `id` แบบ `FOR NO KEY UPDATE` (`lockUser`) แล้วตรวจว่าผู้ทำยังเป็น Administrator ที่ใช้งานอยู่ (`ErrActorRevoked` → `401`) จึงไม่บล็อกการบันทึก Sample ที่อ้างถึง Administrator
- การลบล็อกเป้าหมายเพิ่มแบบ `FOR UPDATE` เพื่อรอ Sample หรือ audit แถวแรกที่กำลังอ้างถึงบัญชีนั้น
- การตรวจผู้ทำร่วมกับ `SELF_CHANGE_FORBIDDEN` ทำให้มี Administrator ที่ใช้งานอยู่เหลืออย่างน้อยหนึ่งคนเสมอ
- `create-admin` ใช้ advisory transaction lock แล้วล็อกแถว Administrator ก่อนอ่านสถานะในคำสั่งถัดไป ผู้ที่ตั้งรหัสหรือผูก Google ทันก่อนจึงชนะ
- งาน Argon2id ทำก่อนเปิด transaction ไม่ทำขณะถือ row lock
- บัญชีใช้บทบาท `administrator`, `head_researcher`, `researcher`, `research_assistant` หรือ `user` ค่าที่ส่งมาอย่าง `guest` คืน `INVALID_ENUM` บทบาท `user` ใช้หน้าบัญชีและจัดการรหัสผ่านกับเซสชันของตนเองได้
- เปลี่ยนอีเมลเป็นที่อยู่อื่นลบการผูก Google (เปลี่ยนแค่ตัวพิมพ์ไม่ลบ) เปลี่ยน role/อีเมล/สถานะ หรือ reset เพิ่ม `token_version` จึงจบทุก session ของบัญชีนั้น
- การเข้าสู่ระบบสำเร็จเขียน audit ในชื่อเจ้าของบัญชี จึงทำให้ลบไม่ได้ ส่วนการเข้าสู่ระบบไม่สำเร็จ (`actor_id` ว่าง) ไม่นับ · ตาราง `audit_logs` โตตามการเข้าสู่ระบบ จึงอ่านเพียงหนึ่งรายการจาก index แทนการนับ
- ลบได้เฉพาะบัญชีที่ไม่มีตารางใดอ้างถึง `neverUsed` อ่าน `samples` กับ `sample_process_logs` แบบเดียวกับ audit คือช่วง `>= u.id AND <= u.id` แล้วหยุดที่แถวแรกจาก index เพราะ `OR` ของสองคอลัมน์ทำให้ planner สแกนทั้งตารางเมื่อบัญชีเดียวนำเข้าเกือบทุก Sample และ `NOT EXISTS` ทำให้อ่านทั้งตารางเมื่อบัญชีไม่เคยถูกใช้ ตารางที่เล็กกว่ายังใช้ `COUNT(*) = 0` เมื่อ migration เพิ่ม foreign key ไป `users(id)` ต้องเพิ่มใน `neverUsed` (`TestEveryUserForeignKeyIsCovered` จะ fail) และเพิ่มสิทธิ์ `SELECT` ของคอลัมน์นั้นให้ `agriscan_app` ใน [`db-grants.sql`](../../../infra/aws/db-grants.sql)

## 3. การทดสอบ

Store tests สร้าง schema ชั่วคราวจาก migration จริง จึงไม่กระทบบัญชีในฐานข้อมูล dev และใช้ trigger ทดสอบความล้มเหลวได้โดยไม่ชนกับแพ็กเกจอื่น

```bash
cd backend
set -a && source ../.env && set +a
go test -race -count=1 -coverprofile=coverage.out ./internal/users
```
