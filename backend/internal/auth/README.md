# `internal/auth` — Authentication, Session Revocation & Invite-Only Google OIDC

โมดูลยืนยันตัวตนแบบ Greenfield (Argon2id + Invite-Only Google OIDC), Access Token อายุสั้น และ `httpOnly` Refresh Cookie ที่เพิกถอนได้ทันที ทีละอุปกรณ์ผ่าน `user_sessions` หรือทั้งบัญชีผ่าน `users.token_version` แยก 3 Layer (`Handler → Service → Store`)

> **เอกสารอ้างอิง:** [API Contract](../../../doc/APIContract/README.md) · [`internal/platform`](../platform/README.md) · [`internal/rbac`](../rbac/README.md)

---

## 1. โครงสร้างไฟล์ (1:1 Test Pairing)

| Layer / Role | ไฟล์ | ไฟล์เทสคู่กัน | หน้าที่หลัก |
|---|---|---|---|
| Transport | [`handler.go`](./handler.go) | [`handler_test.go`](./handler_test.go) | HTTP controller 13 routes, Bearer `Middleware` และจัดการ cookies (ไม่ถือ `Store` หรือ crypto) |
| Business Logic | [`service.go`](./service.go) | [`service_test.go`](./service_test.go) | Login, Refresh, Logout ของอุปกรณ์เดียวหรือทุกอุปกรณ์, `/me` profile, บัญชีของตนและเปลี่ยนรหัสผ่าน, Google OIDC orchestration |
| Persistence | [`store.go`](./store.go) | [`store_test.go`](./store_test.go) | `PGStore` ใช้ PostgreSQL 16 เปิด ต่ออายุ และจบ session ใน `user_sessions`, ผูก Google subject, แก้ชื่อ/รหัสผ่านพร้อม `audit_logs` ใน transaction (ผ่าน [`internal/audit`](../audit/README.md)) |
| ลืมรหัสผ่าน | [`handler_reset.go`](./handler_reset.go) · [`reset.go`](./reset.go) · [`store_reset.go`](./store_reset.go) | [`handler_reset_test.go`](./handler_reset_test.go) · [`reset_test.go`](./reset_test.go) · [`store_reset_test.go`](./store_reset_test.go) | สาม route ของ `password-reset`, คิวและตัวส่งลิงก์ `RunPasswordResets`, ตาราง `password_resets` ส่งผ่าน interface `Mailer` ([`internal/mail`](../mail/README.md)) |
| Crypto / Hashing | [`password.go`](./password.go) | [`password_test.go`](./password_test.go) | ตรวจและสร้าง Argon2id PHC (`VerifyPassword`, `HashPassword`), สุ่มรหัสผ่านชั่วคราว พร้อมเพดานทรัพยากรและ concurrency semaphore |
| Policy | [`policy.go`](./policy.go) | [`policy_test.go`](./policy_test.go) | กติกาชื่อและรหัสผ่าน, `InvalidError` / `errors[]` ที่ `users` ใช้ร่วม |
| Tokens | [`token.go`](./token.go) | [`token_test.go`](./token_test.go) | ออกและตรวจ Access (`15m`), Refresh (`7d`), OAuth State (`10m`) tokens ผ่าน `*platform.HMACSigner` ที่รับจากภายนอก |
| External Client | [`google.go`](./google.go) | [`google_test.go`](./google_test.go) | `GoogleExchanger` interface + HTTP OIDC code exchange และดึง userinfo |

---

## 2. Endpoints & Middleware

| Endpoint / Middleware | Rate Limit (Wiring ใน `main.go`) | คำอธิบาย |
|---|---|---|
| `POST /api/v1/auth/login` | `loginLimiter` (`1 req/s, burst 5`) | รับเฉพาะ `Content-Type: application/json` ขนาดไม่เกิน `16 KiB` (`DisallowUnknownFields`), ตรวจ email/Argon2id, ออก `Session` + cookie `ag_refresh` · ฐานข้อมูลล้มเหลวเป็น `503 SERVICE_UNAVAILABLE` (ไม่ตรวจรหัส ไม่บันทึก audit) |
| `POST /api/v1/auth/refresh` | `authLimiter` (`10 req/s, burst 20`) | ตรวจ cookie `ag_refresh` กับแถวใน `user_sessions`, `users.token_version` และ `is_active` แล้วเลื่อนวันหมดอายุของ session เดิมไปอีก `7d` พร้อมออก `Session` และ cookie ใหม่ · token ใช้ไม่ได้/ถูกเพิกถอน `401 INVALID_TOKEN` และล้าง cookie · ฐานข้อมูลล้มเหลว `503 SERVICE_UNAVAILABLE` โดยไม่ล้าง cookie และไม่ทำให้ session หลุด |
| `POST /api/v1/auth/logout` | `authLimiter` (`10 req/s, burst 20`) | จบเฉพาะ session ของอุปกรณ์นี้ (ลบแถวใน `user_sessions`) อุปกรณ์อื่นยังใช้งานต่อได้ ใช้ session จาก cookie `ag_refresh` ที่ตรวจผ่านเป็นอันดับแรก แล้วใช้ของ Bearer ที่ middleware ตรวจแล้วเป็นทางเลือก เมื่อเสร็จจะล้าง cookie และคืน `204` คำขอที่ไม่มีทั้งสองอย่างได้ `204` โดยไม่แตะ cookie หากการเขียนล้มเหลวจะคืน `503` พร้อมเก็บ cookie ไว้สำหรับลองใหม่ |
| `POST /api/v1/auth/logout-all` | `authLimiter` (`10 req/s, burst 20`) | จบทุก session ของบัญชี สำหรับอุปกรณ์หายหรือเครื่องสาธารณะ ต้องมี Bearer (`401 MISSING_TOKEN` เมื่อไม่ล็อกอิน) คำตอบเหมือน `logout` |
| `GET /api/v1/auth/me` | — | คืน `User` และ `Permissions` จาก `rbac.PermissionsFor` (`401 MISSING_TOKEN` เมื่อไม่ล็อกอิน) |
| `GET` / `PATCH /api/v1/auth/account` | — | บัญชีของตน (`401 MISSING_TOKEN` เมื่อไม่ล็อกอิน) `PATCH { name }` ผิดกติกาได้ `422 ACCOUNT_INVALID` |
| `POST /api/v1/auth/password` | `loginLimiter` (bucket เดียวกับ login) | เปลี่ยนรหัสผ่าน จบ session อื่น และคืน session ใหม่แบบ login (`422 PASSWORD_INVALID`) |
| `GET /api/v1/auth/password-reset` | — | `{ enabled }` เป็น `true` เมื่อเซิร์ฟเวอร์ตั้งค่าอีเมลไว้ |
| `POST /api/v1/auth/password-reset` | `loginLimiter` (bucket เดียวกับ login) | รับ `{ email }` ใส่คิวแล้วตอบ `202` ทันทีโดยไม่ค้นบัญชี |
| `POST /api/v1/auth/password-reset/confirm` | `loginLimiter` (bucket เดียวกับ login) | รับ `{ token, new_password }` ตั้งรหัสและจบทุก session แล้วตอบ `204` ไม่เปิด session |
| `GET /api/v1/auth/google/start` | `authLimiter` (`10 req/s, burst 20`) | สร้าง OAuth `state` + sanitize `redirect_to` ลง cookie `ag_oauth_state` (`Path=/api/v1/auth/google`) → `302` · เกิน rate limit จะ `302 /?signin_error=RATE_LIMIT_EXCEEDED` |
| `GET /api/v1/auth/google/callback` | `authLimiter` (`10 req/s, burst 20`) | ตรวจ OAuth `state` แลก token แล้วค้นบัญชีด้วย Google subject การผูกครั้งแรกด้วยอีเมลรับเฉพาะ Gmail หรือ Google Workspace ที่ยืนยันอีเมลแล้ว เมื่อสำเร็จจะตั้ง `ag_refresh` และคืน `302 redirect_to` · เกิน rate limit จะ `302 /?signin_error=RATE_LIMIT_EXCEEDED` |
| `Handler.Middleware(next)` | ทุก route | หากมี `Authorization` จะตรวจ Bearer กับแถวใน `user_sessions`, `is_active` และ `token_version` ล่าสุดด้วยคำสั่งเดียว แล้วแนบ identity และเลข session ลง context คำขอที่ไม่มี header ส่งต่อได้ตามนโยบายของแต่ละ route · ตรวจฐานข้อมูลไม่ได้ `503 SERVICE_UNAVAILABLE` โดยไม่ส่งต่อ route |

Session ที่ยังใช้รหัสผ่านชั่วคราว (`user.must_change_password`) ถูก `Middleware` ปฏิเสธ `403 PASSWORD_CHANGE_REQUIRED` ทุก route นอก `/api/v1/auth/` โดยตรวจทั้ง escaped path (แบบที่ `ServeMux` เลือก route) และ path ที่ resolve `..` แล้ว (`underAuthPath`) การสร้าง/reset บัญชีอยู่ใน [`users`](../users/README.md)

Login และ Refresh คืน `access_token`, `expires_in`, `user` และ `permissions` ส่วน Refresh Token ส่งผ่าน cookie `ag_refresh` ที่ใช้ `Path=/api/v1/auth` ทั้ง `ag_refresh` และ `ag_oauth_state` ตั้ง `HttpOnly`, `SameSite=Lax` และใช้ `Secure` เมื่อ `COOKIE_SECURE=true` ดูตัวแปรตั้งค่า Google OIDC ใน [README ของ CLI](../../cmd/agriscan/README.md)

---

## 3. Authentication Flows

```mermaid
sequenceDiagram
    actor U as Client
    participant H as Auth Handler
    participant S as Auth Service
    participant DB as PostgreSQL 16

    U->>H: "POST /api/v1/auth/login (email, password)"
    H->>S: Login(ctx, email, password)
    S->>DB: "GetUserByEmail(LOWER(email))"
    alt User not found, inactive, or Google-only
        S->>S: "VerifyPassword(password, dummyArgon2Hash)"
        S-->>H: ErrInvalidCredentials
        H-->>U: "401 INVALID_CREDENTIALS"
    else Valid Argon2id hash
        S->>S: VerifyPassword
        S->>DB: "StartSession: user_sessions + auth.sign_in in one transaction"
        S->>S: Sign Access (15m) + Refresh (7d) naming the session
        S-->>H: Session
        H-->>U: "200 Session + Set-Cookie ag_refresh (HttpOnly, SameSite=Lax)"
    end
```

```mermaid
sequenceDiagram
    actor U as Browser
    participant H as Auth Handler
    participant S as Auth Service
    participant G as Google OIDC
    participant DB as PostgreSQL 16

    U->>H: "GET /api/v1/auth/google/start?redirect_to=/samples"
    H->>S: StartGoogleOAuth(redirectTo)
    S-->>H: authURL + signed state token
    H-->>U: "302 Google + Set-Cookie ag_oauth_state (10m)"
    U->>H: "GET /api/v1/auth/google/callback?state=...&code=..."
    H->>S: FinishGoogleOAuth(cookieState, queryState, code)
    S->>S: parse oauth_state + ConstantTimeCompare
    S->>G: "ExchangeCode (POST /token -> GET /userinfo)"
    S->>S: "Check verified email and first-link eligibility"
    S->>DB: "Look up linked subject or eligible invite"
    Note over DB: "Lock user row and check subject in upsert"
    Note over DB: "Open the session and record auth.sign_in in the same transaction"
    DB-->>S: User + session id
    S-->>H: refreshToken + sanitized local path
    H-->>U: "302 redirectTo + Set-Cookie ag_refresh + clear ag_oauth_state"
```

หลัง Google Callback สำเร็จ ให้เรียก `POST /api/v1/auth/refresh` พร้อม cookie เพื่อรับ Access Token

---

## 4. Security & Robustness Controls

- **Argon2id และเพดานทรัพยากร** ตัวตรวจจำกัด `m <= 128 MiB`, `t <= 10`, `p <= 8`, key `<= 64 B` และประมวลผลได้พร้อมกันสองงาน [`password.go`](./password.go)
- **เวลาตรวจรหัสผ่าน** เมื่อหาบัญชีไม่พบ บัญชีถูกปิด หรือไม่มี password hash ระบบตรวจเทียบกับ `dummyArgon2Hash` (`$argon2id$v=19$m=65536,t=3,p=4`) ก่อนคืน `ErrInvalidCredentials` [`service.go`](./service.go)
- **ฐานข้อมูลล้มเหลวไม่ทำให้หลุด** ข้อผิดพลาดจาก store ที่ไม่ใช่ `ErrUserNotFound` หรือสถานะบัญชีถูกคืนเป็น error ที่ wrap ไว้ใน `Login`, `AuthenticateToken`, `Refresh` แล้ว handler ตอบ `503 SERVICE_UNAVAILABLE` · `refresh` ไม่ล้าง cookie · `login` ไม่ตรวจรหัสผ่านและไม่เขียน audit · Bearer ไม่ส่งต่อ route · บันทึก log ครั้งเดียวพร้อม `request_id` และไม่บันทึกเมื่อ client ยกเลิกคำขอ [`service.go`](./service.go) · [`handler.go`](./handler.go)
- **การผูก Google subject** ระบบตรวจ `email_verified` แล้วใช้ `sub` หา link เดิมก่อนค้นอีเมลของบัญชีที่ได้รับเชิญแบบ case-insensitive การผูกครั้งแรกรับอีเมลที่ลงท้าย `@gmail.com` หรือมี `hd` จาก Google Workspace เมื่อเกิด conflict ระบบอัปเดตข้อมูล provider เฉพาะ subject เดิม [`service.go`](./service.go) · [`store.go`](./store.go)
- **Google sign-in ที่ต้องรอ lock** `lockGoogleUser` ค้นซ้ำในคำสั่งใหม่หลังได้ lock เพราะ READ COMMITTED ตรวจซ้ำเฉพาะแถว `users` ไม่ใช่แถว provider ที่ join ไว้ หากบัญชีเปลี่ยนไปได้ `ErrAccountNotInvited` [`store.go`](./store.go)
- **หนึ่งแถวต่อหนึ่งอุปกรณ์** การเข้าสู่ระบบทุกครั้งเปิดแถวใน `user_sessions` และ token ทุกใบระบุเลขแถว (`sid`) เมื่อแถวหายไป token ของอุปกรณ์นั้นใช้ไม่ได้ทันที Logout ลบแถวเดียว `logout-all` ลบทุกแถวของบัญชี ส่ง Logout ซ้ำด้วย cookie ที่ยังไม่หมดอายุได้ `204` เหมือนเดิม token ที่ไม่มี `sid` (ออกก่อน migration `00008`) ใช้ไม่ได้ ผู้ใช้ต้องเข้าสู่ระบบใหม่หนึ่งครั้ง [`service.go`](./service.go) · [`store.go`](./store.go)
- **สวิตช์ปิดทั้งบัญชี** `users.token_version` ยังอยู่ใน token (`tv`) และเพิ่มเมื่อเปลี่ยนหรือ reset รหัสผ่าน เปลี่ยน role อีเมล หรือสถานะ จึงจบทุก session พร้อมกันได้โดยโมดูล [`users`](../users/README.md) ไม่ต้องรู้จักตาราง session การเข้าสู่ระบบที่ตรวจรหัสเก่าผ่านก่อนรหัสถูกเปลี่ยนก็ใช้ไม่ได้ด้วยเหตุนี้
- **แถวที่หมดอายุ** ใช้ยืนยันตัวตนและต่ออายุไม่ได้ การเข้าสู่ระบบลบแถวที่หมดอายุของบัญชีนั้นในคำสั่งเดียวกับที่เปิด session ใหม่ จึงไม่ต้องมีงานล้างข้อมูล [`store.go`](./store.go)
- **รหัสผ่านชั่วคราว** Login ด้วยรหัสที่ถูกต้องแต่หมดอายุได้ `ErrTemporaryPasswordExpired` และ Refresh ไม่ต่ออายุเกินเวลานั้น Google sign-in ที่ยืนยันแล้วล้างรหัสชั่วคราว จบ session เดิม และเขียน `account.temporary_password_cleared` [`store.go`](./store.go)
- **บันทึกการเข้าสู่ระบบ** สำเร็จแล้วเปิด session และเขียน `auth.sign_in` ใน transaction เดียวกันก่อนคืน token (เขียนไม่ได้ = `503 SERVICE_UNAVAILABLE` และไม่มี session ค้าง) Logout จบ session และ commit ก่อน แล้วจึงเขียน `auth.sign_out` เมื่อมีแถวหายไปจริง (`logout-all` เขียนทุกครั้งพร้อม `everywhere: true`) ถ้าเขียนไม่ได้จะลง log และ logout ยังสำเร็จ การปฏิเสธเขียน `auth.sign_in_failed` ด้วยคำสั่งเดียวทั้งบัญชีที่มีและไม่มี ความล้มเหลวของการเขียนนั้นลง log เท่านั้น [API Contract §2.3](../../../doc/APIContract/README.md#accounts)
- **เปลี่ยนรหัสพร้อมกัน** `ChangePassword` เขียนเฉพาะเมื่อ `token_version` และ hash ที่ตรวจไว้ยังเป็นค่าปัจจุบัน ผู้แพ้ได้ `ErrPasswordChangeConflict` ผู้ชนะลบทุก session เดิมและเปิด session ใหม่ใน transaction เดียวกัน งาน Argon2id ทำก่อนเปิด transaction [`service.go`](./service.go) · [`store.go`](./store.go)
- **ลิงก์ตั้งรหัสผ่านใหม่** token สุ่ม 130 บิตอยู่ในอีเมลเท่านั้น ฐานข้อมูลเก็บ SHA-256 บัญชีละหนึ่งแถว อายุ 30 นาที ใช้ได้ครั้งเดียว และผูกกับ `users.token_version` ตอนขอ การเปลี่ยนรหัสผ่าน อีเมล role หรือสถานะจึงทำให้ลิงก์ใช้ไม่ได้ [`store_reset.go`](./store_reset.go)
- **ไม่บอกว่ามีบัญชีหรือไม่** คำขอเข้าคิว 64 ช่องแล้วตอบ `202` ก่อนค้นฐานข้อมูล ตัวทำงานเบื้องหลังหนึ่งตัวค้นบัญชีและส่งอีเมล บัญชีหนึ่งได้อย่างมากหนึ่งฉบับใน 2 นาที คิวอยู่ในหน่วยความจำ คำขอที่ค้างตอนเซิร์ฟเวอร์หยุดหายไป ผู้ใช้ขอใหม่ได้ ส่งไม่สำเร็จขอใหม่ได้โดยไม่ต้องรอ 2 นาที และจะลง log ด้วย `user_id` และข้อความจากเซิร์ฟเวอร์อีเมล ไม่มี token [`reset.go`](./reset.go)
- **เพดาน HTTP response จาก Google** อ่านได้สูงสุด `1 MiB` [`google.go`](./google.go)
- **ปลายทางหลังล็อกอิน** `SanitizeRedirectTo` อนุญาต path ภายในที่ขึ้นต้นด้วย `/` เดียวและผ่านการตรวจอักขระกับ `url.Parse` เมื่อปลายทางไม่ผ่านเงื่อนไขจะใช้ `/dashboard` [`token.go`](./token.go)
- **Cache และ Secure Cookie** Auth endpoint และ problem response ตั้ง `Cache-Control: no-store` โดย `Handler` รับค่า `secureCookies` แยกออกจาก `Service` [`handler.go`](./handler.go)

---

## 5. Error Mapping

| Domain Error | HTTP Status | Problem `code` |
|---|---|---|
| Bad JSON / missing field | `400` | `VALIDATION_ERROR` |
| Refresh ไม่มี cookie หรือ `/me`, `/logout-all` ไม่มี identity | `401` | `MISSING_TOKEN` |
| Expired/invalid/revoked token / malformed Bearer | `401` | `INVALID_TOKEN` |
| `ErrInvalidCredentials` | `401` | `INVALID_CREDENTIALS` |
| `ErrTemporaryPasswordExpired` | `401` | `TEMPORARY_PASSWORD_EXPIRED` |
| PostgreSQL ล้มเหลวระหว่าง login/refresh/Bearer ผ่าน store | `503` | `SERVICE_UNAVAILABLE` (refresh เก็บ cookie, login ไม่ตรวจรหัส/ไม่บันทึก audit, Bearer ไม่ส่งต่อ route, log ครั้งเดียวพร้อม `request_id`) |
| Session ที่ต้องเปลี่ยนรหัสเรียกนอก `/api/v1/auth/` | `403` | `PASSWORD_CHANGE_REQUIRED` |
| `InvalidError` (บัญชี / รหัสผ่าน) | `422` | `ACCOUNT_INVALID` / `PASSWORD_INVALID` |
| `ErrResetLinkInvalid` | `400` | `RESET_LINK_INVALID` |
| `ErrResetUnavailable` (ไม่ได้ตั้งค่าอีเมล หรือคิวเต็ม) | `503` | `SERVICE_UNAVAILABLE` |
| `ErrPasswordChangeConflict` | `401` | `INVALID_TOKEN` |
| Rate limiter exceeded (ยกเว้น `/google/*` ซึ่งตอบ `302`) | `429` | `RATE_LIMIT_EXCEEDED` |
| ความล้มเหลวอื่นของ route บัญชี | `503` | `SERVICE_UNAVAILABLE` |

`GET /google/start` และ `/google/callback` เปิดด้วยการนำทางของเบราว์เซอร์ จึงไม่ตอบ problem+json: ตอบ `302 /?signin_error=CODE` แทน โดย `ErrOAuthUnconfigured` → `SERVICE_UNAVAILABLE`, `ErrInvalidOAuthState` → `VALIDATION_ERROR`, `ErrInvalidCredentials` / `ErrProviderMismatch` → `INVALID_CREDENTIALS`, `ErrAccountNotInvited` / `ErrAccountInactive` → `ACCOUNT_NOT_INVITED`, อื่นๆ → `INTERNAL_ERROR` (บันทึกลง log) และเมื่อเกิน rate limit → `RATE_LIMIT_EXCEEDED`
| Logout write failure | `503` | `SERVICE_UNAVAILABLE` |

---

## 6. การทดสอบและการตรวจสอบ

รันจาก root ของ repo โดยใช้ Go เวอร์ชันใน [`go.mod`](../../go.mod) เริ่ม PostgreSQL 16 สำหรับ dev ที่ `127.0.0.1:5436` และ apply [migrations](../../db/migrations) ก่อนรันเทส Store ชุด Google HTTP ใช้ loopback server สำหรับจำลองการตอบกลับจาก Google

```bash
cd backend
set -a && source ../.env && set +a
go test -race -count=1 -v -coverprofile=coverage.out ./internal/auth
go tool cover -func=coverage.out
golangci-lint run ./internal/auth
```

ใช้ผล `TestPGStoreIntegration` ตรวจว่าทดสอบกับฐานข้อมูลสำเร็จ เทสจะแจ้ง `SKIP` เมื่อเชื่อมต่อฐานข้อมูลไม่ได้

Mutation test สำหรับเครื่องที่ติดตั้ง `gremlins`

```bash
gremlins unleash --timeout-coefficient=5 --workers=4 --threshold-efficacy=90 ./internal/auth
```
