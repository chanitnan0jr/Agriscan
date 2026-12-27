# `internal/mail`: ส่งอีเมลผ่าน SMTP

ส่งข้อความธรรมดาหนึ่งฉบับถึงผู้รับหนึ่งคนด้วย `net/smtp` ใช้กับผู้ให้บริการใดก็ได้ที่มี SMTP ผู้ใช้ตอนนี้คือลิงก์ตั้งรหัสผ่านใหม่ของ [`auth`](../auth/README.md)

| ไฟล์ | ไฟล์เทสคู่กัน | หน้าที่ |
|---|---|---|
| [`smtp.go`](./smtp.go) | [`smtp_test.go`](./smtp_test.go) | `NewSMTP(Config)` และ `Send(ctx, to, subject, body)` |

- พอร์ต `465` ใช้ TLS ตั้งแต่เริ่ม พอร์ตอื่นต้องมี STARTTLS ถ้าเซิร์ฟเวอร์ไม่มีจะไม่ส่ง (`ErrNoTLS`) ยกเว้นเซิร์ฟเวอร์บนเครื่องเดียวกัน (`localhost`) สำหรับการพัฒนา
- ตรวจใบรับรองกับ CA ของเครื่องและชื่อใน `SMTP_HOST` เสมอ
- เข้าสู่ระบบด้วย `PLAIN` เมื่อตั้งชื่อผู้ใช้
- การส่งหยุดเมื่อ `ctx` หมดเวลาหรือถูกยกเลิก ไม่ลองส่งซ้ำเอง

ตัวแปรที่ใช้ตั้งค่าอยู่ใน [README ของ CLI](../../cmd/agriscan/README.md#environment-variables)

ลองในเครื่องด้วยเซิร์ฟเวอร์ที่รับอีเมลไว้ดูเอง แล้วตั้ง `SMTP_HOST=127.0.0.1`, `SMTP_PORT=1025`, `MAIL_FROM=no-reply@example.test`, `SITE_URL=http://localhost:5173` ให้ API ที่รันบนเครื่อง (ใน container `127.0.0.1` คือ container เอง)

```bash
docker run --rm -p 127.0.0.1:1025:1025 -p 127.0.0.1:8025:8025 axllent/mailpit
```
