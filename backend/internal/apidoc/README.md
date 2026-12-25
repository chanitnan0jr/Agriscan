# `internal/apidoc`

`GET /api/v1/openapi.json` คืนคำอธิบาย API (OpenAPI 3.1) ที่เขียนด้วยมือใน [`openapi.json`](openapi.json) และ embed ลงใน binary ด้วย `go:embed` ไฟล์นี้เป็นแหล่งจริงระดับฟิลด์ของ API ส่วนกติกาการทำงานอธิบายไว้ใน [API Contract](../../../doc/APIContract/README.md) ไม่มี service หรือ store เพราะไม่มีกติกาหรือข้อมูลให้จัดการ

## พฤติกรรม

| คำขอ | ผล |
|---|---|
| ผู้ใช้ที่เข้าสู่ระบบ (ทุกบทบาท) | `200 application/json` พร้อม `ETag` (SHA-256 ของเนื้อหา) และ `Cache-Control: private, no-cache` |
| ส่ง `If-None-Match` ตรงกับ `ETag` | `304` ไม่มี body |
| ไม่เข้าสู่ระบบ | `401 MISSING_TOKEN` |
| session ที่ยังใช้รหัสผ่านชั่วคราว | `403 PASSWORD_CHANGE_REQUIRED` จาก `auth.Middleware` |

ไม่มี RBAC action เฉพาะ เพราะการตรวจ identity พอแล้ว

## ส่วนขยายในเอกสาร

- `x-summary-th`, `x-description-th` คู่กับทุก `summary` และ `description`
- `x-access`: `public`, `refresh_cookie`, `signed_in`, `permission` และ `x-rbac-actions` (มีเฉพาะ `permission`, ได้ action ใด action หนึ่งตามโหมด)
- `x-rate-limit`: `{ requests_per_second, burst, bucket }` เส้นทางที่ `bucket` เดียวกันใช้โควตาร่วมกัน
- `x-error-codes` ในแต่ละ error response คือรายชื่อ code ส่วนความหมายอยู่ใน `x-error-codes`, `x-field-error-codes`, `x-row-error-codes` ระดับบนสุด

## เมื่อเปลี่ยน API

แก้ `openapi.json` ใน commit เดียวกัน เทสจะล้มเมื่อ

- route ที่ลงทะเบียนกับเอกสารไม่ตรงกัน, สิทธิ์ที่ระบุไม่ตรงกับคำตอบของ route (guest/researcher) หรือ `burst` ไม่ตรงกับ rate limit จริง ([`main_test.go`](../../cmd/agriscan/main_test.go))
- ชื่อ ชนิด หรือการรับ `null` ของฟิลด์ใน schema ไม่ตรงกับ struct ของ Go (รวม array และ map ซ้อนใน; ฟิลด์ของ `PATCH` sample ถามจาก `Normalize` ว่ารับ `null` ไหม), `maxLength`, `minLength`, `maximum`, `maxItems` หรือ `default` ไม่ตรงกับค่าคงที่ใน Go, example มีฟิลด์ที่ไม่มีหรือขาดฟิลด์บังคับ, `$ref` หาไม่พบ, `operationId` ซ้ำ, ไม่มีข้อความไทย หรือรายการ error code ไม่ตรงกับ code ในซอร์ส ([`handler_test.go`](handler_test.go))

เทสไม่ตรวจว่าแต่ละเส้นทางระบุ error code ครบหรือถูกข้อ, `enum`, `format` ของวันที่, พารามิเตอร์ที่เป็นชนิดอะไร, หรือค่าของ `page`, `page_size`, `sort` ที่ service เขียนเป็น literal (เทสเทียบกับตัวเลขในเทสเอง) ให้ตรวจเองตอนแก้
