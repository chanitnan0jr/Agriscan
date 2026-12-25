# `internal/audit` — Activity Log

เจ้าของตาราง `audit_logs`: รายชื่อ action, ตัวเขียนตัวเดียว และ `GET /api/v1/audit-logs` (`audit:view`) แยก 3 Layer (`Handler → Service → Store`)

> **เอกสารอ้างอิง:** [API Contract §2.4](../../../doc/APIContract/README.md#audit-log) · [`internal/auth`](../auth/README.md) · [`internal/rbac`](../rbac/README.md)

---

## 1. โครงสร้างไฟล์ (1:1 Test Pairing)

| Layer / Role | ไฟล์ | ไฟล์เทสคู่กัน | หน้าที่หลัก |
|---|---|---|---|
| Transport | [`handler.go`](./handler.go) | [`handler_test.go`](./handler_test.go) | อ่าน query และตอบ JSON (`NoStore` + `rbac.Require`) |
| Business Logic | [`service.go`](./service.go) | [`service_test.go`](./service_test.go) | ตรวจตัวกรอง, วันตามเวลา Bangkok, `next_before` |
| Persistence | [`store.go`](./store.go) | [`store_test.go`](./store_test.go) | สร้าง query ตามตัวกรอง และ join ผู้กระทำ/บัญชีเป้าหมาย |
| Catalog | [`catalog.go`](./catalog.go) | [`catalog_test.go`](./catalog_test.go) | ค่าคงที่ของ action และการจับคู่กับกลุ่ม |
| Writer | [`write.go`](./write.go) | [`write_test.go`](./write_test.go) | `Write`, `WriteAll` (หลายแถวใน SQL เดียว), `WriteUser`, `WriteSignInFailure` |

## 2. กติกา

- ทุกแพ็กเกจเขียน `audit_logs` ผ่าน `write.go` โดยส่ง transaction ของตนมา (หรือ pool เมื่อไม่มีการเปลี่ยนที่ต้องผูกด้วย)
- เพิ่ม action ใหม่ต้องประกาศใน `catalog.go` และใส่กลุ่ม ตัวเขียนปฏิเสธ action ที่ไม่อยู่ใน catalog ก่อนส่ง SQL ส่วนการอ่านยอมรับและจัดเป็น `other` · `TestOnlyThisPackageInsertsAuditRows` ล้มเมื่อพบ `INSERT INTO audit_logs` นอกแพ็กเกจนี้
- `resource_exists` ตรวจ `users` หรือ `samples` ตาม `resource_type` เฉพาะแถวของหน้าที่คืน
- กรองตาม action อ่านช่วง index ของแต่ละ action แยกกัน เงื่อนไข `>=` กับ `<=` แทน `=` มีผลกับแผน query อย่าเปลี่ยนกลับ (ดูคอมเมนต์ใน `store.go`)

## 3. การทดสอบ

```bash
cd backend
set -a && source ../.env && set +a
go test -race -count=1 -coverprofile=coverage.out ./internal/audit
```
