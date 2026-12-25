# Security ของ AgriScan Pro รุ่น Rewrite (MVP)

เอกสารนี้สรุปมาตรการความปลอดภัย **ตามที่มีในโค้ดจริง** (ตรวจที่ commit `8929e77`) แยกจากแผนที่ยังไม่ทำ ทุกข้ออ้างอิง path ในโค้ด ไม่ใช่รายงาน compliance และ **ไม่ได้อ้างว่าผ่าน OWASP ASVS** การโยงหัวข้อกับ ASVS ในตารางท้ายเอกสารเป็น *reference only* [Architecture](../ArchitectureDiagram/README.md) · [Sequence](../SequenceDiagram/README.md) · [Permission Matrix](../PermissionMatrix/README.md#matrix) · [Backend Tech Stack](../TechStack/Backend.md)

สถานะ: **IMPLEMENTED** = มีโค้ดและต่อ route แล้ว · **PLANNED** = ยังไม่มีโค้ดหรือยังไม่ deploy · **GAP** = ตรวจแล้วไม่พบมาตรการ

---

## 1. Security Architecture

```mermaid
flowchart LR
  B["Browser SPA"] -->|"HTTPS PLANNED at edge"| E["Edge: CloudFront PLANNED or local Caddy"]
  E -->|"X-Origin-Verify when set"| A["Go API"]
  A -->|"parameterized SQL pgx"| D[("PostgreSQL 16")]
  A -->|"HTTPS timeout 8s"| X["Google OAuth and NASA POWER"]
```

ลำดับ middleware จริง (นอก → ใน) ใน [`main.go` `newHandler`](../../backend/cmd/agriscan/main.go): `RequestID` → `Logger` → `SecurityHeaders` → `Recover` → `OriginVerify` → `auth.Middleware` → route (`NoStore` → `IPRateLimiter` → `rbac.Require`) Handler ไม่ถือ pool/store โดยตรง (3-layer ตาม [`AGENTS.md`](../../AGENTS.md) §1)

TLS: API ฟังเฉพาะ HTTP `:8080`; `infra/aws/README.md` ระบุว่าต้องเพิ่ม TLS ที่ origin ก่อนเปิด traffic ([L73](../../infra/aws/README.md)) และ CloudFront/AWS **PLANNED ไม่ deploy** ในเครื่อง Compose bind ทุกพอร์ตที่ `127.0.0.1` และ `sslmode=disable` ระหว่าง `api` กับ `db` (เครือข่าย Docker ภายใน)

---

## 2. Authentication

| หัวข้อ | สิ่งที่ทำจริง | ที่มา | สถานะ |
|---|---|---|---|
| รหัสผ่าน | **Argon2id** เท่านั้น รูปแบบ PHC `$argon2id$v=19$m=65536,t=3,p=4$...` ไม่มี PBKDF2/legacy migration; ตรวจด้วย `subtle.ConstantTimeCompare` | [`password.go`](../../backend/internal/auth/password.go) `VerifyPassword` | IMPLEMENTED |
| เพดานพารามิเตอร์ hash | ปฏิเสธ hash ที่ `m > 128 MiB`, `t > 10`, `p > 8`, key `> 64 byte` กัน DoS จาก hash ที่ถูกแก้ และจำกัด Argon2 พร้อมกัน 2 งาน (`argonSem`) | `password.go` L14-L26 | IMPLEMENTED |
| กัน user enumeration | ผู้ใช้ไม่พบ/inactive/ไม่มี hash ยังคำนวณ dummy Argon2id (พารามิเตอร์เดียวกับ production) แล้วตอบ `401 INVALID_CREDENTIALS` เหมือนรหัสผิด | [`service.go` `Login`](../../backend/internal/auth/service.go) | IMPLEMENTED |
| Access token | HMAC-SHA256 `base64url(JSON).base64url(sig)` อายุ **15 นาที** (`typ=access`) ส่งเป็น `Authorization: Bearer` frontend เก็บใน React state (`AuthProvider`) ไม่พบการเขียน token ลง `localStorage`/`sessionStorage` | [`token.go`](../../backend/internal/auth/token.go) · [`signer.go`](../../backend/internal/platform/signer.go) · [`AuthProvider.tsx`](../../frontend/src/features/auth/AuthProvider.tsx) | IMPLEMENTED |
| Refresh token | cookie `ag_refresh` อายุ **7 วัน** `HttpOnly`, `SameSite=Lax`, `Path=/api/v1/auth`, `Secure` เมื่อ `COOKIE_SECURE=true` (ค่าเริ่มต้นใน Compose = `false`) | [`handler.go` `setCookie`](../../backend/internal/auth/handler.go) | IMPLEMENTED (`Secure` ต้องเปิดเองใน production) |
| Revocation | token ผูก `sid` = แถวใน `user_sessions` (หนึ่งแถวต่อหนึ่งอุปกรณ์) และ `tv` = `users.token_version`; ทุก request ตรวจกับ DB ด้วยคำสั่งเดียว (แถวยังอยู่, `is_active`, `tv` ตรง) `logout` ลบแถวเดียว อุปกรณ์อื่นยังใช้งานต่อได้ `logout-all` ลบทุกแถวของบัญชี การเปลี่ยน/reset รหัสผ่าน role อีเมล หรือสถานะเพิ่ม `token_version` ทำให้ token ทุกใบใช้ไม่ได้ทันที | `service.go` `AuthenticateToken`/`Logout`/`LogoutEverywhere` · [`store.go`](../../backend/internal/auth/store.go) | IMPLEMENTED |
| Google OIDC | Authorization code flow, scope `openid email profile`, state สุ่มลงใน cookie `ag_oauth_state` (ลงนาม HMAC, 10 นาที, `Path=/api/v1/auth/google`) เทียบ state ด้วย constant-time, ต้อง `email_verified`, **invite-only**: ต้องมี `users` อยู่แล้ว (จับคู่ `provider_user_id` หรืออีเมลเฉพาะ `@gmail.com`/Workspace `hd`) ไม่พบ = `403 ACCOUNT_NOT_INVITED` ไม่สร้างผู้ใช้ใหม่ | `service.go` `FinishGoogleOAuth` · [`google.go`](../../backend/internal/auth/google.go) · `store.go` `SignInWithGoogle` | IMPLEMENTED |
| Open redirect | `redirect_to` ยอมเฉพาะ path ภายใน (ขึ้นต้น `/`, ไม่ใช่ `//`, ไม่มี `\` CR LF TAB) ไม่งั้นใช้ `/dashboard` | `token.go` `SanitizeRedirectTo` | IMPLEMENTED |
| การจำกัดการลองรหัส | login 1 rps burst 5 ต่อ IP | `main.go` L188 | IMPLEMENTED (ดู GAP IP ในข้อ 6) |
| รหัสผ่านชั่วคราว | สุ่ม 100 บิต แสดงครั้งเดียว เก็บเป็น Argon2id อายุ 72 ชั่วโมง; session ที่ยังใช้รหัสนี้เข้าได้เฉพาะ `/api/v1/auth/` (ตรวจทั้ง escaped path และ path ที่ resolve `..` แล้ว); Google sign-in ล้างรหัสทิ้ง | [`password.go`](../../backend/internal/auth/password.go) · [`handler.go` `underAuthPath`](../../backend/internal/auth/handler.go) · [`users/service.go`](../../backend/internal/users/service.go) | IMPLEMENTED |
| นโยบายรหัสผ่าน | 12–128 ตัวอักษร, ห้ามมีชื่อ/ส่วนหน้าอีเมล (4 ตัวขึ้นไป) หรือซ้ำรหัสเดิม; `POST /auth/password` ใช้ bucket เดียวกับ login และจบ session อื่นทั้งหมด | [`policy.go`](../../backend/internal/auth/policy.go) · [`store.go` `ChangePassword`](../../backend/internal/auth/store.go) | IMPLEMENTED |

**ข้อสังเกต/ช่องว่างของ session (ตรวจจากโค้ด):**
- `Refresh` **ไม่ทำ one-time refresh token**: refresh token ที่รั่วใช้ต่ออายุได้เรื่อย ๆ จนกว่า session นั้นจะจบ (logout ของอุปกรณ์นั้น, `logout-all`, เปลี่ยนรหัสผ่าน หรือปิดบัญชี) ไม่มี reuse detection (`service.go` `Refresh`)
- `logout` ของอุปกรณ์หนึ่งไม่ตัดอุปกรณ์อื่นอีกแล้ว ผู้ที่ทำอุปกรณ์หายต้องใช้ปุ่ม "ออกจากระบบทุกอุปกรณ์" ใน `/account` หรือเปลี่ยนรหัสผ่าน ยังไม่มีรายการอุปกรณ์ให้เลือกตัดทีละเครื่อง (ระบบไม่เก็บ IP หรือ browser)
- Google flow ใช้ access token เรียก userinfo endpoint ไม่ตรวจ ID token/`nonce`/PKCE ใน `google.go` (ความเสี่ยงต่ำเพราะใช้ `client_secret` แบบ server-side + state cookie แต่ไม่ใช่การตรวจ OIDC ID token เต็มรูป)
- ไม่มี account lockout (มีแต่ rate limit ต่อ IP) และไม่มีการรีเซ็ตรหัสผ่านทางอีเมล Administrator เป็นผู้ออกรหัสชั่วคราว ([API Contract §2.3](../APIContract/README.md#accounts))

---

## 3. Authorization (RBAC + DataScope)

- 3 Role × 13 Action → DataScope อยู่ในตาราง Go เดียว [`rbac/policy.go`](../../backend/internal/rbac/policy.go) (`policy` map) และ **ไม่ทำซ้ำที่นี่** ดูตารางสิทธิ์ที่ [Permission Matrix](../PermissionMatrix/README.md#matrix)
- `rbac.Require(action)` ตัดสิน Guest (ไม่มี Bearer) ด้วย `401 MISSING_TOKEN` และผู้ล็อกอินที่ไม่มีสิทธิ์ด้วย `403 INSUFFICIENT_PERMISSION` แล้วใส่ `DataScope` ใน context; Role ไม่อยู่ใน DB เป็น `guest` (DB `CHECK` อนุญาตเฉพาะ `administrator`, `researcher`: [`00001_initial_schema.sql` L17](../../backend/db/migrations/00001_initial_schema.sql))
- `own_samples` บังคับที่ SQL (`recorded_by_id = actor.UserID`) ผ่าน `samples.QueryFilter` ใช้ร่วมกันใน list/detail, dashboard, weather, export และ import (`ScopeFilter.CanAccessOwner`) ตัวกรองซ้ำ `region/province/sub_type` เป็น AND กับ scope เสมอ
- Export ระบุ `sample_id` นอก scope = `403 SCOPE_FORBIDDEN` ก่อนส่ง byte แรก ([`export/store.go` `checkOwnSampleScope`](../../backend/internal/export/store.go))
- สถานะ: IMPLEMENTED; ทดสอบด้วย `_test.go` คู่ไฟล์ (coverage 100% ตามกติกา `scripts/verify.sh`: ไม่ได้รันซ้ำในการเขียนเอกสารนี้)

---

## 4. Session Management

| ประเด็น | พฤติกรรม |
|---|---|
| โครงสร้าง | HMAC token ที่ระบุแถวใน `user_sessions` + ตรวจแถวนั้นและ `users.token_version` ต่อ request [ADR-005](../ArchitectureDiagram/README.md#4-บันทึกการตัดสินใจสถาปัตยกรรมสำคัญ-adrs) |
| ฝั่ง browser | `AuthProvider` เรียก `POST /api/v1/auth/refresh` ตอนเริ่มแอป เก็บ access token ในหน่วยความจำ |
| หมดอายุ | access 15 นาที, refresh 7 วัน, OAuth state 10 นาที, preview_token 15 นาที ([`token.go`](../../backend/internal/auth/token.go), [`ingestion/token.go`](../../backend/internal/ingestion/token.go)) |
| ยกเลิก | `logout` (อุปกรณ์เดียว), `logout-all` (ทุกอุปกรณ์), เปลี่ยน/reset รหัสผ่าน, `is_active=false`, ปรับ role/สิทธิ์มีผลทันทีเพราะอ่านจาก DB ทุก request |
| Cache | ทุก route สำคัญตอบ `Cache-Control: no-store` ผ่าน `platform.NoStore` และ `WriteProblem` ยกเว้น `GET /api/v1/openapi.json` ที่ตอบ `private, no-cache` + `ETag` เพราะเป็นเอกสาร API เดียวกันทุกผู้ใช้ ไม่มีข้อมูลของใคร (ต้องเข้าสู่ระบบจึงอ่านได้) |
| CSRF | API ใช้ Bearer header ไม่ใช่ cookie; cookie refresh เป็น `SameSite=Lax` + `Path` แคบ ไม่มี CSRF token แยก (`NEEDS CONFIRMATION` ว่ายอมรับความเสี่ยงของ `POST /auth/refresh`/`logout` ข้ามไซต์แบบ Lax) |

---

## 5. Secret Management

| Secret | วิธีจัดการจริง | ที่มา |
|---|---|---|
| `JWT_SECRET` | ต้อง `>= 32` ตัวอักษรหลัง trim ไม่งั้น process start ไม่ขึ้น; Compose บังคับตั้งค่า (`${JWT_SECRET:?...}`) ใช้ทั้งลงนาม access/refresh/OAuth state/preview token (คีย์เดียว แยกชนิดด้วย claim `typ`/โครงสร้าง) | [`signer.go` L20-L26](../../backend/internal/platform/signer.go) · [`docker-compose.yml`](../../docker-compose.yml) |
| `ORIGIN_VERIFY_SECRET` | ตรวจด้วย `subtle.ConstantTimeCompare` ที่ header `X-Origin-Verify`; ว่าง = ปิดการตรวจ (ใช้ในเครื่อง dev) | [`platform.go` `OriginVerify`](../../backend/internal/platform/platform.go) |
| `GOOGLE_CLIENT_ID/SECRET/REDIRECT_URI` | env ไม่ตั้ง = ปิด OIDC (503) | [`main.go`](../../backend/cmd/agriscan/main.go) |
| `POSTGRES_PASSWORD`, `DATABASE_URL` | env; ค่าเริ่มต้น dev `agriscan` ใน Compose (ห้ามใช้ production) | `docker-compose.yml` |
| ใน repo | [`.env.example`](../../.env.example) มีเฉพาะตัวแปร ไม่มี secret จริง (ไม่ได้สแกนประวัติ git: `NEEDS CONFIRMATION`); `.env` ไม่ถูก commit | |
| ค่าการหมุนคีย์ | ไม่มีกลไกหมุน `JWT_SECRET` (เปลี่ยนค่า = ทุก session และ preview token ใช้ไม่ได้) | GAP |

---

## 6. Edge Protections

### 6.1 Security headers

| Header | API (Go `SecurityHeaders`) | Static (Caddy) | หมายเหตุ |
|---|---|---|---|
| `X-Content-Type-Options: nosniff` | ใช่ | ใช่ | |
| `X-Frame-Options: DENY` | ใช่ | ใช่ | |
| `Referrer-Policy: no-referrer` | ใช่ | ใช่ | |
| `Content-Security-Policy` | **ไม่มี** (API ตอบ JSON) | ใช่: `default-src 'self'; img-src 'self' data: https://tile.openstreetmap.org; frame-src https://www.openstreetmap.org; frame-ancestors 'none'; base-uri 'self'; form-action 'self'` | CSP ตั้งเฉพาะ `/assets/*` และหน้า SPA ไม่ตั้งบน `/api/*` |
| `Permissions-Policy` | ไม่มี | `camera=(), microphone=(), geolocation=()` | |
| `Strict-Transport-Security` | **ไม่มี** | **ไม่มี** (`auto_https off`) | GAP: ต้องตั้งที่ edge เมื่อมี HTTPS (PLANNED CloudFront) |

ที่มา: [`platform.go` `SecurityHeaders`](../../backend/internal/platform/platform.go) · [`frontend/Caddyfile`](../../frontend/Caddyfile) CSP ไม่มี `connect-src` จึงตกที่ `default-src 'self'` (snapshot จาก origin อื่นต้องแก้ CSP ก่อนใช้ `VITE_SNAPSHOT_URL` ข้าม origin: `NEEDS CONFIRMATION`)

### 6.2 Origin verify, rate limit, ขนาด body

| มาตรการ | ค่า | ที่มา |
|---|---|---|
| Origin verify | `X-Origin-Verify` ตรงกับ secret ไม่งั้น `403 ORIGIN_VERIFY_FAILED` (ครอบทั้ง `/health`; healthcheck CLI ส่ง header ให้) | `platform.go`, `main.go` `runHealthcheck` |
| Rate limit (token bucket ต่อ IP) | login 1 rps/5; auth อื่น 10/20; import 2/5; export 2/5; dashboard และ weather 5/10; ตอบ `429 RATE_LIMIT_EXCEEDED` + `Retry-After`; map ถูกล้างเมื่อเกิน 4096 IP | `main.go` L184-L188 · `platform.go` `IPRateLimiter` |
| GAP | `GET /samples*` และ `GET /auth/me` **ไม่มี rate limiter**; `trustedProxyHops=0` เมื่อไม่ตั้ง `ORIGIN_VERIFY_SECRET` (ใช้ `RemoteAddr`) ดังนั้นหลัง Caddy ในเครื่อง ทุกคนถูกนับเป็น IP เดียวกัน (container proxy) | `main.go` L178-L181 |
| ขนาด body | login 16 KiB (`DisallowUnknownFields`); import JSON 64 KiB; multipart = `MaxFileBytes 20 MiB + 2 MiB` ผ่าน `MaxBytesReader` เกิน = `413 FILE_TOO_LARGE`; ทีละ 1 upload (`tryStartUpload`); XLSX unzip `<= 50 MiB` / XML `<= 32 MiB` | `auth/handler.go` L74 · `ingestion/handler.go` L27,75,195 · `parser.go` L50-L51 |
| Timeout | `ReadHeaderTimeout 10s`, `ReadTimeout 30s`, `WriteTimeout 60s`, `IdleTimeout 120s`, `MaxHeaderBytes 64 KiB` | `main.go` L134-L141 |
| Export limit | พร้อมกัน 2 งาน, XLSX `<= 10000` แถว, `sample_id` `<= 1000` ค่า | `export/service.go` L17-L19 |
| ตัวกรองซ้ำ | `SAMPLES_MAX_FILTER_VALUES` (1..1000, ค่าเริ่มต้น 20) เกิน = `400 VALIDATION_ERROR` | `main.go` L99 |

### 6.3 Injection และ upload

- SQL: parameterized ผ่าน `pgx` ทุก store (ไม่พบ string concat จากข้อมูลผู้ใช้ในไฟล์ที่ตรวจ: `auth`, `ingestion`, `export` store; ไม่ได้ audit ทุกบรรทัดของ `samples`/`dashboard`/`weather` store: `NEEDS CONFIRMATION` ด้วย `gosec` ใน CI)
- Import: ตรวจ `sample_id` ห้าม `TEST-` ทั้งชั้นแอปและ DB `CHECK` ([`00001_initial_schema.sql` L43](../../backend/db/migrations/00001_initial_schema.sql)); parser ตรวจรูปแบบไฟล์/zip limit
- **CSV/XLSX formula injection: GAP (ไม่มีการ escape)** [`export/writer.go`](../../backend/internal/export/writer.go) เขียนคอลัมน์ metadata (`sample_id`, `collected_by`, `additional_info`, `region` ฯลฯ) ลง CSV (`encoding/csv`) และ XLSX เป็นข้อความตามที่เก็บ ไม่มีการเติม `'` หน้า `= + - @ TAB CR` ผู้ใช้ที่นำเข้าได้จึงฝังสูตรที่ทำงานเมื่อผู้อื่นเปิดไฟล์ใน Excel ได้ (ค่าสารพิษผ่าน `excelNumericOrText` แยกเป็นตัวเลข/ข้อความ แต่ไม่ใช่ข้อกำหนดด้านความปลอดภัย) ข้อเสนอ: escape เซลล์ข้อความที่ขึ้นต้นด้วยอักขระข้างต้นใน writer ทั้งสอง (ไม่ได้แก้โค้ดตามขอบเขตงาน)
- Export ตั้ง `Content-Disposition` จากชื่อไฟล์ที่เซิร์ฟเวอร์สร้างเอง (`samples_export_<UTC time>.<format>`) ไม่รับชื่อจากผู้ใช้

---

## 7. Audit Logging

ตาราง `audit_logs` (`actor_id`, `action`, `resource_type`, `resource_id`, `metadata JSONB`, `created_at`; index ตาม `created_at`, `actor_id`, `action` และ `resource`) [`00001_initial_schema.sql`](../../backend/db/migrations/00001_initial_schema.sql) · [`00005_audit_log_indexes.sql`](../../backend/db/migrations/00005_audit_log_indexes.sql) ทุกแถวเขียนผ่าน [`audit/write.go`](../../backend/internal/audit/write.go) และ Administrator อ่านผ่าน `GET /api/v1/audit-logs` (`audit:view`)

| เหตุการณ์ | `action` | ที่มา |
|---|---|---|
| Import แต่ละแถว (ใน transaction เดียวกับการเขียน) | `sample.import_create`, `sample.import_overwrite`, `sample.import_results` (สองตัวหลังเก็บค่าก่อนและหลัง) | [`ingestion/store.go`](../../backend/internal/ingestion/store.go) |
| Export | `sample.export_records` + format, scope, `row_count`, filters, `aborted` (เขียนด้วย context ที่ไม่ถูก cancel, timeout แยก) | [`export/store.go`](../../backend/internal/export/store.go) |
| บัญชีผู้ใช้ (ใน transaction เดียวกับการเปลี่ยน ไม่มีรหัสผ่านหรือ hash) | `user.create`, `user.update`, `user.reset_password`, `user.delete`, `account.update`, `account.password_change`, `account.temporary_password_cleared` | [`users/store_write.go`](../../backend/internal/users/store_write.go) · [`auth/store.go`](../../backend/internal/auth/store.go) |
| เข้าสู่ระบบ/ออกจากระบบ/ผูก Google (ไม่เก็บอีเมลที่ไม่รู้จัก, IP หรือ browser) | `auth.sign_in`, `auth.sign_in_failed` (อย่างมากหนึ่งแถวต่อบัญชีต่อนาที), `auth.sign_out`, `account.google_linked` | [`auth/store.go`](../../backend/internal/auth/store.go) · [API Contract §2.3](../APIContract/README.md#accounts) |
| **GAP** | ไม่มี audit ของการปฏิเสธสิทธิ์ และการเข้าสู่ระบบด้วยอีเมลที่ไม่มีในระบบมีเพียง log | มีเฉพาะ access log `http_request` ที่ไม่บันทึก actor/body |

role ของแอปบน production มีเพียง `SELECT`, `INSERT` บนตารางนี้ ([`db-grants.sql`](../../infra/aws/db-grants.sql), ตรวจใน [`test_roles.sh`](../../scripts/ci/test_roles.sh)) แต่เจ้าของตารางยังแก้ได้ และ `actor_id` เป็น `ON DELETE SET NULL` ไม่มีนโยบายเก็บรักษา/ลบ log (`NEEDS CONFIRMATION`) Log ฝั่งแอปเป็น JSON ผ่าน `slog` มี `request_id`; panic ถูกบันทึกโดยไม่ส่งรายละเอียดให้ client (`Recover`)

---

## 8. Container Hardening

ตรวจจาก [`docker-compose.yml`](../../docker-compose.yml), [`backend/Dockerfile`](../../backend/Dockerfile), [`frontend/Dockerfile`](../../frontend/Dockerfile)

| ข้อกำหนด (AGENTS.md §4) | `api` | `frontend` | `db` |
|---|---|---|---|
| non-root uid `10001` | ใช่ (`useradd --uid 10001`) | ใช่ (`adduser -u 10001`) | ไม่ได้ตั้ง uid ในไฟล์นี้ (image `postgres:16-alpine` ใช้ user ภายในของ image: `NEEDS CONFIRMATION` ว่าตรงกฎ uid 10001) |
| `no-new-privileges:true` | ใช่ | ใช่ | ใช่ |
| `cap_drop: [ALL]` | ใช่ | ใช่ | ใช่ + `cap_add` CHOWN, DAC_OVERRIDE, FOWNER, SETGID, SETUID (ให้ initdb ทำงาน) |
| `read_only: true` | ใช่ + tmpfs `/tmp` (`noexec,nosuid,64m`) | ใช่ | **ไม่** (ต้องเขียน data dir) |
| `mem_limit` | 512m (`GOMEMLIMIT=400MiB`) | 128m | 512m |
| พอร์ต | `127.0.0.1` เท่านั้น | `127.0.0.1` เท่านั้น | `127.0.0.1` เท่านั้น |

อื่นๆ: build ด้วย `CGO_ENABLED=0 -trimpath` และ runtime `debian:bookworm-slim` (ลบ `curl`/`gnupg` หลังติดตั้ง `postgresql-client-16`), Caddy ถอด file capability เพื่อรันพอร์ต 8080 ภายใต้ `cap_drop=ALL`; HEALTHCHECK ทั้งสองบริการ; log rotation `json-file` 10m×5 ภาพ image ไม่ถูก pin ด้วย digest (GAP เล็ก) การสแกน image/dependency: `govulncheck` และ `golangci-lint` (gosec) ใน [`scripts/verify.sh`](../../scripts/verify.sh)

---

## 9. Data Privacy

| เรื่อง | สถานะ | หลักฐาน |
|---|---|---|
| ข้อมูล Sample/ผลตรวจ เป็นข้อมูลภายใน เข้าถึงได้เฉพาะ Researcher/Administrator ตาม DataScope | IMPLEMENTED | ข้อ 3 |
| PII ที่เก็บ: `email`, `name`, `provider_user_id` (Google sub), `password_hash` (Argon2id) ไม่ส่ง hash ออก API | IMPLEMENTED | `auth/store.go`, `Session` |
| Public Snapshot v2 ปกปิดกลุ่ม `sample_count < 5` + complementary suppression | **IMPLEMENTED** (publisher ใน `internal/snapshot` + CLI `snapshot publish`); ยังไม่ได้ยืนยันว่าเผยแพร่ขึ้น production แล้ว | [`snapshot/README.md`](../../backend/internal/snapshot/README.md) |
| ฝั่ง frontend อ่าน snapshot พร้อมตรวจ schema | IMPLEMENTED (consumer) | [`snapshotApi.ts`](../../frontend/src/features/dashboard/snapshotApi.ts) |
| Dashboard ภายในไม่ปกปิดกลุ่มเล็ก (ใช้ DataScope แทน) | IMPLEMENTED โดยออกแบบ | `dashboard/service.go` |
| นโยบายเก็บรักษา/ลบข้อมูลส่วนบุคคล, PDPA | UNKNOWN: ไม่มีเอกสาร/โค้ดในขอบเขตที่ตรวจ | `NEEDS CONFIRMATION` |

---

## 10. STRIDE Threat Model

| # | Threat (STRIDE) | Mitigation + code path | Status | Residual gap |
|---|---|---|---|---|
| 1 | **S** ปลอมตัวด้วยรหัสผ่านเดา | Argon2id + dummy hash, rate limit login 1 rps/5 (`auth/password.go`, `service.go`, `main.go` L188) | IMPLEMENTED | ไม่มี lockout/MFA; rate limit ต่อ IP เท่านั้น และอาจนับ IP ผิดหลัง proxy เมื่อไม่ตั้ง `ORIGIN_VERIFY_SECRET` |
| 2 | **S** ปลอม/แก้ token | HMAC-SHA256 + `hmac.Equal`, ตรวจ `typ`/`exp`/`tv` (`platform/signer.go`, `auth/token.go`) | IMPLEMENTED | คีย์เดียวทุกชนิด token ไม่มี key rotation |
| 3 | **S** ใช้ Google account ที่ไม่ได้รับเชิญ | invite-only `SignInWithGoogle`, `email_verified`, state cookie (`auth/service.go`, `store.go`) | IMPLEMENTED | ไม่ตรวจ ID token/nonce/PKCE |
| 4 | **S** ข้าม edge โดยยิง API ตรง | `OriginVerify` constant-time (`platform.go`) | IMPLEMENTED (เมื่อตั้ง secret) | ว่าง = ปิด; AWS/SG ที่จำกัด CloudFront เป็น PLANNED |
| 5 | **T** แก้ข้อมูลข้ามเจ้าของ | `own_samples` ใน SQL + `CanAccessOwner`, ตรวจใน transaction ของแถว (`rbac/policy.go`, `ingestion/service.go`) | IMPLEMENTED | Administrator ยก scope ทั้งแล็บโดยออกแบบ |
| 6 | **T** แก้ไฟล์หลัง Preview / สลับรายการซ้ำ | `preview_token` ผูก uid, mode, sha256 ไฟล์, ชุดรหัสซ้ำ, exp 15m (`ingestion/token.go`) | IMPLEMENTED | token ไม่ one-time (ใช้ซ้ำได้ภายใน 15 นาที กับไฟล์เดิม) |
| 7 | **T** SQL injection | parameterized pgx; DB CHECK/constraints (`00001_initial_schema.sql`) | IMPLEMENTED | ยังไม่ audit ทุก store ด้วยมือ |
| 8 | **T** CSV/XLSX formula injection ในไฟล์ export | ไม่มี | **GAP** | ดูข้อ 6.3 |
| 9 | **R** ปฏิเสธการกระทำ | `audit_logs` ของ import/export/sample/บัญชี/การเข้าสู่ระบบ พร้อม actor (`internal/audit`); role ของแอปแก้หรือลบแถวไม่ได้ | IMPLEMENTED (บางส่วน) | ไม่มี audit ของการปฏิเสธสิทธิ์; เจ้าของฐานข้อมูลยังแก้ได้; ไม่เก็บ IP |
| 10 | **I** อ่านข้อมูลเกินสิทธิ์ | `rbac.Require` + DataScope ทุก route ข้อมูล; export preflight `SCOPE_FORBIDDEN` | IMPLEMENTED | ไม่ได้ทดสอบ penetration |
| 11 | **I** เปิดเผยข้อมูลผ่าน error/log | RFC 9457 `WriteProblem` ข้อความทั่วไป, `Recover` ไม่ส่ง panic; ข้อผิดพลาด DB ถูก log ไม่ส่ง client | IMPLEMENTED | `ErrValidation` ส่ง `err.Error()` ให้ client |
| 12 | **I** แกะข้อมูลสาธารณะย้อนกลับ | suppression `< 5` + complementary | **IMPLEMENTED** | ฝั่ง publisher (`internal/snapshot`) ในไฟล์ JSON สาธารณะ |
| 13 | **I** token/refresh ถูกขโมย | access ในหน่วยความจำ, refresh `HttpOnly`, `no-store`, CSP บน static | IMPLEMENTED | `Secure` ต้องตั้ง `COOKIE_SECURE=true`; ไม่มี HSTS; refresh ไม่หมุน/ไม่มี reuse detection |
| 14 | **D** ท่วม request | rate limit ต่อ route, timeout server, `MaxBytesReader`, จำกัด upload/export พร้อมกัน, `MaxHeaderBytes` | IMPLEMENTED | `GET /samples*` และ `/auth/me` ไม่มี limiter; ตาราง limiter ล้างทั้งหมดที่ 4096 IP |
| 15 | **D** Zip bomb / ไฟล์ใหญ่ | unzip limit 50/32 MiB, 20 MiB upload, report cost cap (`ingestion/parser.go`, `service.go`) | IMPLEMENTED | |
| 16 | **D** Argon2 exhaustion | `argonSem` 2 งาน + เพดานพารามิเตอร์ | IMPLEMENTED | คิวรอเพิ่มความหน่วงภายใต้โจมตี |
| 17 | **D** NASA POWER ล่ม | timeout 8s, cache 6h, stale/unavailable (`weather/service.go`) | IMPLEMENTED | |
| 18 | **E** ยกระดับสิทธิ์ผ่าน role/บัญชี | role มาจาก DB ทุก request (ไม่ใช่ใน token), `is_active`, `tv` | IMPLEMENTED | ไม่มี UI/endpoint จัดการ role (ทำนอก API) |
| 19 | **E** Container breakout | non-root, `cap_drop ALL`, `no-new-privileges`, `read_only` (api/frontend) | IMPLEMENTED | `db` ไม่ read-only; image ไม่ pin digest |
| 20 | **E** Supply chain | `govulncheck`, `golangci-lint` ใน verify/CI; dependency น้อยตามปรัชญา stdlib-first | IMPLEMENTED | `ci.yml` pin `golangci-lint v2.16.0` และ `govulncheck v1.11.0` (build ด้วย Go จาก `go.mod`) |

---

## 11. ASVS Reference (reference only, ไม่ใช่การรับรอง)

| พื้นที่ ASVS | หัวข้อในเอกสารนี้ |
|---|---|
| V2 Authentication | ข้อ 2 |
| V3 Session Management | ข้อ 4 |
| V4 Access Control | ข้อ 3 |
| V5 Validation, Sanitization, Encoding | ข้อ 6.3 |
| V7 Error Handling and Logging | ข้อ 7 |
| V8/V9 Data Protection, Communications | ข้อ 5, 6.1, 9 |
| V12 Files and Resources | ข้อ 6.2-6.3 |
| V14 Configuration | ข้อ 5, 8 |

ไม่มีการประเมินระดับ (L1/L2/L3) หรือการทดสอบตาม checklist ใดๆ

---

## 12. รายการที่ควรทำต่อ (เรียงตามความเสี่ยง)

1. **P1** escape formula injection (`= + - @ TAB CR`) ใน CSV/XLSX export
2. **P1** เปิด `COOKIE_SECURE=true` และ HSTS ที่ edge ก่อนใช้งานจริง; ทำ TLS ที่ origin
3. **P1** ใส่ rate limiter ให้ `GET /samples*`, `/auth/me`; ตรวจการนับ IP หลัง proxy เมื่อ `ORIGIN_VERIFY_SECRET` ว่าง
4. **P2** หมุน refresh token / ตรวจ reuse; ตรวจ ID token + nonce ของ Google
5. **P2** audit event ของการปฏิเสธสิทธิ์ และนโยบายเก็บรักษา log
6. **P3** pin เวอร์ชันเครื่องมือและ digest ของ image ใน CI/Compose
