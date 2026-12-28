# `internal/platform` — Core HTTP Platform, Security Middleware & HMAC Signer

แพ็กเกจโครงสร้างพื้นฐานกลางสำหรับ HTTP transport, RFC 9457 error response, correlation ID, origin verification, security headers, per-IP rate limiting และ HMAC-SHA256 signing

> **เอกสารอ้างอิง:** [API Contract](../../../doc/APIContract/README.md) · [Backend Tech Stack](../../../doc/TechStack/Backend.md)

---

## 1. โครงสร้างไฟล์ (1:1 Test Pairing)

| ไฟล์ | ไฟล์เทสคู่กัน | หน้าที่หลัก |
|---|---|---|
| [`platform.go`](./platform.go) | [`platform_test.go`](./platform_test.go) | RFC 9457 `WriteProblem`, `WriteJSON`, `JSONStream`, middleware และ `IPRateLimiter` |
| [`signer.go`](./signer.go) | [`signer_test.go`](./signer_test.go) | `HMACSigner` สำหรับ sign/verify JSON payload ด้วย `HMAC-SHA256` |
| [`spreadsheet.go`](./spreadsheet.go) | [`spreadsheet_test.go`](./spreadsheet_test.go) | `EscapeFormula` / `UnescapeFormula` กันข้อความในไฟล์ CSV ถูกรันเป็นสูตร โดยอ่านกลับได้ค่าเดิม |

---

## 2. Middleware & HTTP Helpers ([`platform.go`](./platform.go))

| Component | ลักษณะการทำงานและกติกาสำคัญ |
|---|---|
| `WriteProblem(w, r, status, code, detail)` | ตอบ `Content-Type: application/problem+json` และ `Cache-Control: no-store` กำหนด `type` เป็น `about:blank`, แนบ `request_id` จาก context |
| `WriteJSON(w, status, v)` | เขียน status และ `Content-Type: application/json` แล้ว encode ค่าทั่วไปด้วย `json.Encoder` หรือเรียก `JSONStream` เมื่อส่ง callback ชนิดนี้ |
| `DecodeJSONBody(w, r, dst, maxBytes)` | อ่าน JSON object เดียวแบบเข้มงวด (`MaxBytesReader`, `DisallowUnknownFields`, ห้ามมีข้อมูลต่อท้าย) ผิดแล้วตอบ `400 VALIDATION_ERROR` และคืน `false` ใช้ใน samples, auth และ users |
| `ContainsPattern(s)` | pattern `ILIKE` ที่ค้น `s` แบบตัวอักษรตรงตัว (ใช้คู่กับ `ESCAPE '\'`) ใช้ใน samples และ users |
| `ParsePositiveInt(raw, key)` | อ่าน query จำนวนเต็มบวกแบบไม่บังคับ: ว่าง = `0`, ค่าอื่นคืน error ที่ระบุ `key` ใช้ใน samples และ users |
| `ParseCalendarDate(layout, value, loc)` | อ่านวันที่ตาม layout และเขตเวลาที่กำหนด รับปีตั้งแต่ `0001` ใช้ Bangkok สำหรับ audit และ UTC สำหรับ samples กับ ingestion |
| `JSONStream` | รับ `func(io.Writer) error` ที่จัดโครง JSON เอง Ingestion ใช้เขียน `failed_rows` ทีละรายการ |
| `RequestID(next)` | ตัดช่องว่างรอบค่า `X-Request-ID` และใช้ `crypto/rand.Text()` สร้างค่าใหม่เมื่อค่าว่างหรือยาวเกิน `128` ไบต์ เก็บค่าใน context และส่งจาก response header |
| `OriginVerify(secret)` | ตรวจ `X-Origin-Verify` ด้วย `subtle.ConstantTimeCompare` เมื่อมี secret หาก header ขาดหรือไม่ตรงจะได้ `403 ORIGIN_VERIFY_FAILED` |
| `StrictURL(next)` | ตรวจ query ด้วย `url.ParseQuery` หากอ่านไม่ได้จะตอบ `400 VALIDATION_ERROR` พร้อมรายละเอียดจาก parser และตอบรหัสเดียวกันเมื่อ path หรือ query มีข้อความที่ไม่ใช่ UTF-8 หรือมี NUL |
| `SecurityHeaders(next)` | แนบ `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` และ `Referrer-Policy: no-referrer` |
| `NoStore(next)` | ตั้งค่า `Cache-Control: no-store` |
| `Recover(logger)` | จับ panic (ส่งต่อ `http.ErrAbortHandler` โดยไม่กลืน, early-return เมื่อ `rec == nil`) และบันทึก structured error log พร้อม `request_id`, `method` และ `path` เมื่อยังไม่ได้ส่ง status จะตอบ `500 INTERNAL_ERROR` |
| `Logger(logger)` | บันทึก structured JSON access log (`request_id`, `method`, `path`, `status`, `duration`) ผ่าน `log/slog` `statusRecorder` มี `Unwrap` เพื่อให้ `http.NewResponseController` ตั้ง deadline ของการเชื่อมต่อจริงได้ |

### Middleware Pipeline (`cmd/agriscan` + `platform`)

```mermaid
flowchart LR
    REQ["HTTP Request"] --> RID["RequestID (X-Request-ID)"]
    RID --> LOG["Logger (slog JSON)"]
    LOG --> SEC["SecurityHeaders (nosniff / DENY / no-referrer)"]
    SEC --> REC["Recover (panic -> 500 INTERNAL_ERROR)"]
    REC --> ORG["OriginVerify"]
    ORG --> QUERY["StrictURL (400 VALIDATION_ERROR)"]
    QUERY --> AUTH["Auth middleware ตรวจ Bearer token เมื่อส่งมา"]
    AUTH --> MUX["ServeMux เลือก route"]
    MUX --> ROUTE["Middleware ของ route เช่น NoStore, RBAC หรือ IPRateLimiter"]
    ROUTE --> HND["Feature handler"]
```

ดูค่าที่ใช้ประกอบ middleware และ endpoint ที่ใช้ limiter ใน [คู่มือคำสั่ง `agriscan`](../../cmd/agriscan/README.md)

`JSONStream` ต้องเขียน JSON ที่สมบูรณ์ผ่าน writer และหยุดเมื่อพบข้อผิดพลาดในการเขียน `WriteJSON` ส่ง status ก่อนเรียก callback ดังนั้นความผิดพลาดระหว่างส่งข้อมูลอาจทำให้ body ไปถึง client เพียงบางส่วน [ตัวอย่างใน Ingestion](../ingestion/handler.go)

### `IPRateLimiter`

- สร้างด้วย `NewIPRateLimiter(rps float64, burst, trustedProxyHops int)` ใช้ Token Bucket ต่อ IP ผ่าน `golang.org/x/time/rate`
- เมื่อ `trustedProxyHops > 0` ระบบใช้ `forwardedIP` เลือกค่า `X-Forwarded-For` ที่ตำแหน่ง `len(parts) - trustedProxyHops` หลังตัดช่องว่าง หากตำแหน่งนั้นใช้ไม่ได้หรือกำหนดเป็น `0` จะใช้ IP จาก `r.RemoteAddr`
- `(*IPRateLimiter)(nil).Wrap(next)` ใช้ handler `next` โดยตรง
- เมื่อ bucket มีมากกว่า `4096` รายการ ระบบจะล้างทั้งหมดก่อนตรวจคำขอถัดไป เมื่อ token หมดจะคืน `429 RATE_LIMIT_EXCEEDED` พร้อม `Retry-After` อย่างน้อย `1` วินาที
- `WrapWith(next, limited)` ใช้ขีดจำกัดเดียวกันแต่ให้ `limited` ตอบคำขอที่เกินเอง (route เข้าสู่ระบบด้วย Google ใช้ redirect กลับหน้าเว็บ)

---

## 3. `HMACSigner` ([`signer.go`](./signer.go))

รูปแบบ token คือ `<base64url(json)>.<base64url(hmac-sha256)>` ใช้ร่วมกันใน [Auth](../auth/README.md) และ [Ingestion](../ingestion/README.md)

- `NewHMACSigner(secret string)` ตัดช่องว่างหัวท้ายด้วย `strings.TrimSpace` แล้วตรวจว่า secret ยาวอย่างน้อย `32` ไบต์
- `Sign(payload any) string` ลงนามส่วน payload ที่ encode เป็น `base64.RawURLEncoding` แล้วด้วย HMAC-SHA256
- `Verify(raw string, dst any) error` ตรวจรูปแบบและลายเซ็นด้วย `hmac.Equal` แล้ว decode JSON เข้า `dst` หากขั้นตอนใดล้มเหลวจะคืน `ErrInvalidSignature` ผู้เรียกตรวจ claims เช่น วันหมดอายุ และชนิด token ต่อ

---

## 4. การทดสอบและการตรวจสอบ

รันจาก `backend/` ด้วย Go เวอร์ชันใน [`go.mod`](../../go.mod) เทสของแพ็กเกจใช้ `httptest.ResponseRecorder` กับ HTTP handlers และรันได้โดยไม่ต้องเปิด PostgreSQL หรือ TCP listener

```bash
go test -race -count=1 -coverprofile=coverage.out ./internal/platform
go tool cover -func=coverage.out
```

รัน mutation testing เมื่อมี `gremlins`

```bash
gremlins unleash --timeout-coefficient=5 --workers=4 --threshold-efficacy=90 ./internal/platform
```

