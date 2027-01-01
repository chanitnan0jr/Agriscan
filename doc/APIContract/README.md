# API Contract & CSV/XLSX File Specification (AgriScan Pro รุ่น Rewrite MVP)

เอกสารสัญญา API ฉบับกระชับระหว่าง **Frontend (React/Bun)** และ **Backend (Go `net/http`)** — รายละเอียดระดับฟิลด์ (พารามิเตอร์, request/response, error code ของแต่ละเส้นทาง) อยู่ใน [`openapi.json`](../../backend/internal/apidoc/openapi.json) ซึ่งเทสใน backend บังคับให้ตรงกับ route และ DTO ส่วนหน้านี้เก็บกติกาการทำงาน และรวมสเปก Endpoints, JSON DTOs, Error Catalog, Public Snapshot v2 และคอลัมน์ CSV/XLSX ไว้ในหน้าเดียว [Sequence Diagrams](../SequenceDiagram/README.md) · [Database ERD](../DatabaseERD/README.md) · [บันทึกส่งต่อ](../agent.md)

**สถานะเอกสาร:** ตรวจเทียบกับโค้ดที่ `backend/cmd/agriscan/main.go`, `backend/internal/*/handler.go` และ `backend/internal/rbac/policy.go` (ส่วนบทบาท/ขอบเขตอัปเดตตามมติ 26–27 ธันวาคม 2026 และ Public Snapshot ตามมติ 27 ธันวาคม 2026) สถานะที่ใช้: **IMPLEMENTED** (มี route และทดสอบในโค้ด) · **PLANNED** (ยังไม่มีโค้ด/route) ถ้าตารางด้านล่างกับ `openapi.json` ต่างกันในชื่อหรือชนิดของฟิลด์ ให้ถือ `openapi.json` และโค้ดเป็นหลัก

---

## 1. กติกามาตรฐานของ API

- **Versioning & URIs:** ใช้ prefix **`/api/v1/`** + คำนามพหูพจน์/kebab-case ยกเว้น `GET /health`
- **Naming:** **`snake_case` 100%** ทุก JSON field และ query parameter (ไม่มี `camelCase` ปนเหมือนระบบเดิม)
- **Auth & Caching:** Access Token (เก็บใน Memory) + Signed `httpOnly` Refresh Cookie (`ag_refresh`) ทั้งสองผูกกับ session ของอุปกรณ์หนึ่งเครื่อง (`user_sessions`) และรุ่นของบัญชี (`users.token_version`) · ทุก authenticated endpoint และ RFC 9457 error response ส่ง `Cache-Control: no-store` ยกเว้นคำตอบสำเร็จของ `GET /api/v1/openapi.json` (`private, no-cache` + `ETag`)
- **Security Headers:** ทุก response แนบ `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` และ `Referrer-Policy: no-referrer` ผ่าน [`internal/platform`](../../backend/internal/platform/README.md)
- **Pagination:** `{ data, total, page, page_size }` (`page=1`, `page_size=25`, max `100`) — Frontend คำนวณ `total_pages = Math.ceil(total / page_size)` เอง `page`/`page_size` ที่ไม่ใช่จำนวนเต็มบวกได้ `400 VALIDATION_ERROR` แต่ `page_size > 100` ถูกลดเหลือ `100` เงียบๆ (ไม่ใช่ error) ([`samples/handler.go`](../../backend/internal/samples/handler.go) `parsePositiveIntParam`, [`samples/service.go`](../../backend/internal/samples/service.go) `List`)
- **Errors (RFC 9457):** `application/problem+json` → `{ type: "about:blank", title, status, code, detail, request_id }` พร้อม header `X-Request-ID` (`errors[] { field, code, message }` มีเฉพาะ `422` แบบรายฟิลด์ เช่น `SAMPLE_INVALID`, `USER_INVALID` และ `404 RESOURCE_NOT_FOUND` ของ `POST /sample-deletions` ที่ระบุทุกรหัสที่ขาด — รายละเอียดแถวผิดของ Import อยู่ใน `failed_rows` ของ response `200` ไม่ใช่ใน problem) เมื่อไฟล์นำเข้าขาดคอลัมน์ที่จำเป็น `422 INVALID_FILE_FORMAT` มี `missing_columns[]` เป็นชื่อคอลัมน์ที่ขาดตามสัญญาไฟล์ (`sample_id`, `sub_type`, `province` หรือ `Final Conc.` เมื่อหัวไฟล์เครื่องไม่มีคอลัมน์ความเข้มข้นที่รองรับ) ไม่ใส่ชื่อที่มีอยู่แล้ว
- **Middleware chain (นอก → ใน):** `RequestID` → `Logger` → `SecurityHeaders` → `Recover` → `OriginVerify` (เฉพาะเมื่อตั้ง `ORIGIN_VERIFY_SECRET` ครอบทุก route รวม `/health`) → `StrictURL` → `auth.Middleware` → `ServeMux` ([`main.go` `newHandler`](../../backend/cmd/agriscan/main.go)) `StrictURL` ตอบ `400 VALIDATION_ERROR` เมื่อ `url.ParseQuery` อ่าน query ไม่ได้ หรือ path หรือ query มีข้อความที่ไม่ใช่ UTF-8 หรือมี NUL รวมถึง Google OAuth ทั้งสองเส้นทาง `auth.Middleware` ไม่มี `Authorization` = Guest ผ่านต่อ, มี header แต่ผิดรูปแบบหรือ token ใช้ไม่ได้ = `401 INVALID_TOKEN` ทันทีแม้เป็น route สาธารณะ, ตรวจฐานข้อมูลไม่ได้ = `503 SERVICE_UNAVAILABLE` โดยไม่ส่งต่อ route
- **Server timeouts:** `ReadHeaderTimeout 10s`, `ReadTimeout 30s`, `WriteTimeout 60s`, `IdleTimeout 120s`, `MaxHeaderBytes 64 KiB` (`main.go` `runServe`) · `POST /api/v1/imports/preview` และ `POST /api/v1/imports` หลังมีบัญชีและได้ที่อัปโหลดแล้ว ขยายเป็น `UploadReadTimeout 75s` และ `UploadWriteTimeout 90s` นับจากเริ่มรับไฟล์ (`WriteTimeout` ของเซิร์ฟเวอร์นับจากจบ header ไม่ใช่จบ body) ไฟล์ที่มาไม่ทันได้ `408 UPLOAD_TIMEOUT` คำขออื่นและคำขอถัดไปบนการเชื่อมต่อเดิมใช้เพดานของเซิร์ฟเวอร์
- **Cookie `ag_refresh`:** `httpOnly`, `SameSite=Lax`, `Path=/api/v1/auth`, `Secure` ตาม env `COOKIE_SECURE`, อายุ 7 วัน · Access Token อายุ 15 นาที (`expires_in = 900`) ([`auth/token.go`](../../backend/internal/auth/token.go))

---

## 2. รายการ Endpoints ฉบับ MVP (41 route ที่ลงทะเบียนใน `ServeMux`, สถานะ IMPLEMENTED ทั้งหมด)

นับจาก `mux.Handle`/`HandleFunc` ใน `main.go` และ `Register` ของแต่ละ handler: Health 1 · Auth 13 · Users 6 · Audit 1 · Samples 10 (`GET`/`POST /samples`, `GET`/`PATCH`/`DELETE /samples/{sample_id}`, `POST /samples/{sample_id}/process-steps`, `POST /samples/{sample_id}/process-step-reversals`, `/sample-details`, `/sample-filter-options`, `POST /sample-deletions`) · Export 1 · Import 6 (`GET`/`POST /import-templates`, `/imports/preview`, `GET`/`POST /imports`, `GET /imports/{id}`) · Dashboard 2 · Reference 1 ตารางด้านล่างรวมบางแถวที่ใช้หลาย path/โหมดไว้ด้วยกัน จึงมีจำนวนแถวน้อยกว่าจำนวน route ส่วน Public Snapshot v2 **ไม่มี route ใน backend** (ดูหัวข้อ 3.1)

| กลุ่ม | Method & Path | สิทธิ์ / DataScope | สรุป Request → Response |
|---|---|---|---|
| **Health** | `GET /health` | Public (ต้องมี `X-Origin-Verify` เมื่อตั้ง secret) | `pgxpool.Ping()` timeout 2 วินาที → `200 { status: "ok" }` หรือ `503 SERVICE_UNAVAILABLE` (problem+json) ไม่มี rate limit |
| **Reference** | `GET /api/v1/openapi.json` | ผู้ใช้ที่เข้าสู่ระบบ (ทุกบทบาทบัญชี รวม `user`) ไม่มี rate limit | OpenAPI 3.1 พร้อม `ETag` · `If-None-Match` ตรงได้ `304` · Guest `401 MISSING_TOKEN` · รหัสผ่านชั่วคราว `403 PASSWORD_CHANGE_REQUIRED` ([`internal/apidoc`](../../backend/internal/apidoc/README.md)) |
| **Auth** | `POST /api/v1/auth/login` | Public (rate limit) | JSON `{ email, password }` (body ≤ 16 KiB, `DisallowUnknownFields`, ขาดฟิลด์/JSON ผิด หรือ `Content-Type` ไม่ใช่ `application/json` → `400 VALIDATION_ERROR`) → `200 { access_token, expires_in, user: { id, email, name, role, must_change_password }, permissions[] }` + `Set-Cookie: ag_refresh` · ผิดพลาด `401 INVALID_CREDENTIALS` · รหัสผ่านชั่วคราวที่ถูกต้องแต่หมดอายุ `401 TEMPORARY_PASSWORD_EXPIRED` (รหัสผิดได้ `INVALID_CREDENTIALS` เสมอ) · ฐานข้อมูลล้มเหลว `503 SERVICE_UNAVAILABLE` (ไม่ตรวจรหัสผ่าน ไม่บันทึก audit) |
| **Auth** | `GET /api/v1/auth/google/start` · `/google/callback` | Public (Invite-Only, rate limit) | `start?redirect_to=` → `302` ไป Google + cookie state (10 นาที) · `callback?state&code` → ตรวจ state/บัญชีใน `users` → ตั้ง cookie `ag_refresh` → `302` กลับ `redirect_to` ที่ผ่าน `SanitizeRedirectTo` · ทั้งสองเส้นเปิดด้วยการนำทางของเบราว์เซอร์ หาก query ผิดรูปแบบ ไม่ใช่ UTF-8 หรือมี NUL จะได้ `400 VALIDATION_ERROR` หากการเข้าสู่ระบบล้มเหลวจะได้ `302 /?signin_error=CODE` (หน้าเว็บเปิดกล่องเข้าสู่ระบบพร้อมคำอธิบาย) โดย `CODE` คือ `SERVICE_UNAVAILABLE` (ไม่ได้ตั้งค่า Google), `VALIDATION_ERROR` (state ผิด/หมดอายุ), `INVALID_CREDENTIALS`, `ACCOUNT_NOT_INVITED`, `RATE_LIMIT_EXCEEDED` (เกิน rate limit) หรือ `INTERNAL_ERROR` (บันทึกลง log) |
| **Auth** | `POST /api/v1/auth/refresh` | Cookie `ag_refresh` | ตรวจลายเซ็น + session ยังเปิดอยู่ + `users.token_version` + `is_active` → `200 { access_token, expires_in, user, permissions[] }` + ต่อ cookie และ session อีก 7 วัน · ไม่มี cookie `401 MISSING_TOKEN` · ใช้ไม่ได้/ถูกเพิกถอน `401 INVALID_TOKEN` พร้อมล้าง cookie · ฐานข้อมูลล้มเหลว `503 SERVICE_UNAVAILABLE` โดยไม่ล้าง cookie |
| **Auth** | `POST /api/v1/auth/logout` | Cookie `ag_refresh` หรือ Bearer | จบเฉพาะ session ของอุปกรณ์นี้ (อุปกรณ์อื่นยังใช้งานต่อได้) แล้วล้าง cookie → `204 No Content` ส่งซ้ำได้ ถ้าไม่มีทั้ง cookie และ Bearer จะตอบ `204` โดยไม่แตะ cookie ถ้าเพิกถอนในฐานข้อมูลไม่ได้ให้คืน `503` และไม่ล้าง cookie |
| **Auth** | `POST /api/v1/auth/logout-all` | Bearer | จบทุก session ของบัญชี รวมอุปกรณ์นี้ แล้วล้าง cookie → `204 No Content` · Guest `401 MISSING_TOKEN` · `503` เหมือน `logout` |
| **Auth** | `GET /api/v1/auth/me` | Authenticated (ไม่ผ่าน `rbac.Require` ตรวจ identity ใน handler, ไม่มี rate limit) | `200 { user, permissions: [{ action, data_scope }] }` (ไม่มี `access_token`) สำหรับ FE `can(action)` · Guest `401 MISSING_TOKEN` |
| **Account** | `GET /api/v1/auth/account` | ผู้ใช้ที่เข้าสู่ระบบ (บัญชีของตนเท่านั้น) ดูหัวข้อ [2.3](#accounts) | `200 { email, name, role, has_password, must_change_password, google_email: string\|null, created_at }` |
| **Account** | `PATCH /api/v1/auth/account` | ผู้ใช้ที่เข้าสู่ระบบ | `{ name }` → body เดียวกับ `GET` · ชื่อไม่ผ่าน `422 ACCOUNT_INVALID` |
| **Account** | `POST /api/v1/auth/password` | ผู้ใช้ที่เข้าสู่ระบบ + rate limit (bucket เดียวกับ login) | `{ current_password?, new_password }` → `200` session ใหม่ (body และ cookie เหมือน login) · `422 PASSWORD_INVALID` |
| **Account** | `GET /api/v1/auth/password-reset` | Public | `200 { enabled }` บอกว่าเซิร์ฟเวอร์ตั้งค่าอีเมลไว้หรือไม่ ดู [ลืมรหัสผ่าน](#password-reset) |
| **Account** | `POST /api/v1/auth/password-reset` | Public + rate limit (bucket เดียวกับ login) | `{ email }` → `202` ไม่มี body เหมือนกันทุกอีเมล · `503 SERVICE_UNAVAILABLE` เมื่อไม่ได้ตั้งค่าอีเมลหรือคิวเต็ม |
| **Account** | `POST /api/v1/auth/password-reset/confirm` | Public + rate limit (bucket เดียวกับ login) | `{ token, new_password }` → `204` · `400 RESET_LINK_INVALID` · `422 PASSWORD_INVALID` |
| **Users** | `GET /api/v1/users` | `user:manage` (`all_accounts`, เฉพาะ Administrator) | Query: `search`, `role` (`administrator\|head_researcher\|researcher\|research_assistant\|user` ค่าอื่นรวม `guest` ได้ `400 VALIDATION_ERROR`), `status=active\|inactive`, `page`, `page_size` → `{ data: User[], total, page, page_size }` เรียงตามชื่อแล้ว `id` |
| **Users** | `POST /api/v1/users` | `user:manage` | `{ email, name, role }` (`role` ต้องเป็นหนึ่งใน 5 บทบาทบัญชี ดู [2.3](#accounts)) → `201 { user, temporary_password, temporary_password_expires_at }` |
| **Users** | `GET /api/v1/users/{id}` | `user:manage` | `200 { user }` · `404 USER_NOT_FOUND` |
| **Users** | `PATCH /api/v1/users/{id}` | `user:manage` | `{ updated_at, email?, name?, role?, is_active? }` → `200 { user }` · `409 VERSION_CONFLICT` |
| **Users** | `POST /api/v1/users/{id}/reset-password` | `user:manage` | ไม่มี body → `200 { user, temporary_password, temporary_password_expires_at }` |
| **Users** | `DELETE /api/v1/users/{id}` | `user:manage` | `204` เฉพาะบัญชีที่ไม่เคยใช้งาน ไม่งั้น `409 USER_HAS_ACTIVITY` |
| **Audit** | `GET /api/v1/audit-logs` | `audit:view` (`all_accounts`, เฉพาะ Administrator) ดูหัวข้อ [2.4](#audit-log) | Query: `group` (ซ้ำได้), `user_id`, `resource_type` + `resource_id`, `date_from`, `date_to`, `before`, `limit` → `200 { data[], next_before }` |
| **Samples** | `GET /api/v1/samples` | `sample:view_list_detail` (`lab` = `lab_all_samples` ทั้ง 4 บทบาทแล็บ) | Query: `page`, `page_size`, `search` (ILIKE บน `sample_id`/`sub_type`/`province`), `region`, `province`, `sub_type`, `sample_type` (ทั้งสี่ซ้ำได้ ดูกติกา Multi-value Filter ด้านล่าง), `food_feed_type` (`food\|feed`), `status` (`pending\|in_progress\|completed\|flagged\|in_analysis`), `from`, `to` (`YYYY-MM-DD` กรองที่ `collection_date`), `sort` (ดูรายการค่าด้านล่าง), `recorded_by=me` (เฉพาะตัวอย่างที่ผู้เรียกบันทึก; เซิร์ฟเวอร์ใช้รหัสจาก session ไม่รับรหัสบัญชีจาก query; ค่าอื่น ซ้ำ หรือไม่ใช่ UTF-8 → `400 VALIDATION_ERROR`; ลิงก์เดียวกันที่คนอื่นเปิดกรองของคนที่เปิด) → `{ data, total, status_counts: { pending, in_progress, completed, flagged }, page, page_size }` โดย `total` นับตาม scope + ทุก filter ส่วน `status_counts` นับตาม scope + ทุก filter ยกเว้น `status` (เลือกสถานะหนึ่งแล้วสถานะอื่นไม่กลายเป็น `0`) ครบทั้งสี่คีย์และเป็น `0` เมื่อไม่มี รับตัวกรอง `status=in_analysis` เพื่อค้น `pending` และ `in_progress` พร้อมกัน ค่า `status` ในแต่ละแถวใช้สถานะเดิม แต่ละแถวใน `data[]` คือ `SampleListItem` (`id, sample_id, food_feed_type, sub_type, region, province, district, collection_date, purpose, sample_type, processing_type, status, process_state, screening_result, collected_by, recorded_by_id, recorded_by_name, updated_by_id, received_at, updated_at, tested_toxin_count, positive_toxin_count`) โดย `process_state` คือ `state` ของแถวล่าสุดใน `sample_process_logs` (ตาม `id` สูงสุด) หรือ `null` เมื่อไม่มี และ `recorded_by_name` คือชื่อบัญชีผู้บันทึก (`users.name`) หรือ `null` ไม่ส่งอีเมล ค่าที่ไม่รองรับของ enum/`sort`/วันที่/`from > to` → `400 VALIDATION_ERROR` |
| **Samples** | `GET /api/v1/sample-filter-options` | `sample:view_list_detail` (`lab` = `lab_all_samples` ทั้ง 4 บทบาทแล็บ) | คืน `{ locations[], sub_types[], toxins[], provinces[] }` โดย `provinces[]` คือ catalog จังหวัดกลาง 77 จังหวัดจาก `internal/locations` เรียงตามภูมิภาค (เหนือลงใต้ตามลำดับด้านล่าง) แล้วตามชื่ออังกฤษ แต่ละรายการ `{ province, province_th, region, districts[] }` (`province` คือชื่อ canonical ภาษาอังกฤษที่ระบบเก็บ, `region` เป็นหนึ่งในหกภูมิภาค `Northern`/`Northeastern`/`Central`/`Eastern`/`Western`/`Southern`, `districts[]` เป็นข้อเสนอแนะอำเภอจากข้อมูลเดิม 38 จังหวัด อีก 39 จังหวัดเป็น `[]` และไม่ถูกตรวจ) ค่าชุดเดียวกันทุก scope และไม่ขึ้นกับข้อมูลใน DB ส่วน `toxins[]` คือ `{ code, label, family }` ของสารพิษที่เขียนได้ โดย `family` เป็นหนึ่งใน `aflatoxin`/`trichothecene`/`fumonisin`/`ochratoxin`/`other` (catalog เดียวกับ `internal/samples/toxins.go` เรียงตามลำดับ catalog ไม่รวม `UNKNOWN` ซึ่ง `POST`/`PATCH` ปฏิเสธด้วย `INVALID_TOXIN_CODE`) ฟอร์มเพิ่ม/แก้ไขใช้สร้างช่องกรอกผล และ `locations[]` เป็นคู่ `region` และ `province` ที่ไม่ซ้ำจากข้อมูลทั้งหมดใน scope ของบัญชี แต่ละคู่มีค่าอย่างน้อยหนึ่งฝั่ง และ `sub_types[]` เป็นค่า `sub_type` ที่ไม่ซ้ำ ตัดช่องว่างหัวท้ายและไม่ว่าง เรียงตามตัวอักษรแบบไม่แยกตัวพิมพ์เล็ก-ใหญ่ (ค่าที่ต่างกันเพียงตัวพิมพ์เรียงตามไบต์) จากข้อมูลใน scope เดียวกัน ตอบ `[]` ทั้งสองฟิลด์เมื่อไม่มีข้อมูล ใช้ `Cache-Control: no-store` |
| **Samples** | `GET /api/v1/sample-details?sample_id=...` · `GET /api/v1/samples/{sample_id}` (เส้นทางเดิม) | `sample:view_list_detail` (`lab` = `lab_all_samples` ทั้ง 4 บทบาทแล็บ) | รายละเอียด Sample (`SampleListItem` ยกเว้น `process_state` + `additional_info`, `created_at`, `mycotoxin_results[]`, `process_logs[]`) ค่าล่าสุด ใช้ query string สำหรับรหัสที่มีอักขระพิเศษหรือชน path ของ Export (`400` ถ้า query ID ขาด ว่าง หรือซ้ำ, `403 SCOPE_FORBIDDEN` ถ้านอกขอบเขต — ตรวจ `CanAccessOwner` หลังโหลดแถว กรณี scope `own_samples` รหัสของคนอื่นจึงได้ `403` ไม่ใช่ `404` แต่ทั้ง 4 บทบาทแล็บได้ `lab_all_samples` จึงเปิดรหัสของคนอื่นได้, `404 RESOURCE_NOT_FOUND` ถ้าไม่พบ) |
| **Samples** | `POST /api/v1/samples` | `sample:create` (`own` = `own_samples` ในความหมายสร้างในชื่อตน ทั้ง 4 บทบาทแล็บ) ดูหัวข้อ [2.2](#sample-writes) | ลงทะเบียน Sample ทีละตัว JSON ≤ 64 KiB (`DisallowUnknownFields`) → `201` + `Location` + `SampleDetail` (`recorded_by_id` = ผู้เรียกเสมอ) · `400` JSON ผิด/ฟิลด์แปลกปลอม · `409 DUPLICATE_SAMPLE_ID` · `422 SAMPLE_INVALID` |
| **Samples** | `PATCH /api/v1/samples/{sample_id}` | `sample:edit` (`lab` สำหรับ Administrator/Head researcher/Researcher, `own` สำหรับ Research assistant) ดูหัวข้อ [2.2](#sample-writes) | แก้ไขบางฟิลด์และผลสารพิษ ต้องส่ง `updated_at` ที่อ่านมา → `200 SampleDetail` · `404` · `403 SCOPE_FORBIDDEN` (Research assistant แก้ Sample ของบัญชีอื่น) · `409 VERSION_CONFLICT` · `422 SAMPLE_INVALID` |
| **Samples** | `POST /api/v1/samples/{sample_id}/process-steps` | `sample:advance_process` (`lab`, เฉพาะ Administrator) ดูหัวข้อ [2.2](#sample-writes) | อนุมัติขั้นตอนถัดไปของกระบวนการ → `200 SampleDetail` · `404` · `403 INSUFFICIENT_PERMISSION` · `409 PROCESS_STEP_OUT_OF_ORDER` / `PROCESS_COMPLETE` / `VERSION_CONFLICT` · `422 SAMPLE_INVALID` |
| **Samples** | `POST /api/v1/samples/{sample_id}/process-step-reversals` | `sample:reverse_process` (`lab`, เฉพาะ Administrator) ดูหัวข้อ [2.2](#sample-writes) | ถอยขั้นล่าสุดทีละขั้น → `200 SampleDetail` · `404` · `403 INSUFFICIENT_PERMISSION` · `409 PROCESS_STEP_OUT_OF_ORDER` / `PROCESS_AT_START` / `VERSION_CONFLICT` · `422 SAMPLE_INVALID` |
| **Samples** | `DELETE /api/v1/samples/{sample_id}` | `sample:delete` (`lab`, เฉพาะ Administrator) | ลบ Sample และผลสารพิษทั้งหมด (`ON DELETE CASCADE`) → `204` · `404 RESOURCE_NOT_FOUND` · บทบาทอื่นที่เข้าสู่ระบบแล้ว (รวม Researcher) ได้ `403 INSUFFICIENT_PERMISSION` |
| **Samples** | `POST /api/v1/sample-deletions` | `sample:delete` (`lab`, เฉพาะ Administrator) ดูหัวข้อ [2.2](#sample-writes) | JSON `{ sample_ids: string[] }` ≤ 64 KiB (`DisallowUnknownFields`) ตัดช่องว่าง ค่าซ้ำนับครั้งเดียว ไม่เกิน `SAMPLES_MAX_DELETE` รหัสไม่ซ้ำ (ค่าเริ่มต้น 100 ช่วง 1–250) → ลบทุก Sample และผลตรวจใน transaction เดียว → `204` · รหัสไม่พบอย่างน้อยหนึ่งรายการจะไม่ลบอะไรเลยและคืน `404 RESOURCE_NOT_FOUND` พร้อม `errors[] { field: "sample_ids", code: "NOT_FOUND", message: <รหัส> }` ครบทุกรหัส · `400 VALIDATION_ERROR` · บทบาทอื่นที่เข้าสู่ระบบแล้วได้ `403 INSUFFICIENT_PERMISSION` |
| **Export** | `GET /api/v1/samples/export` | `sample:export_records` (`lab` = `lab_all_samples` ทั้ง 4 บทบาทแล็บ) + rate limit | Query: `format=csv\|xlsx` (ผิด/ขาด → `400`), `sample_id?` แบบซ้ำได้ หรือ `sample_ids?` แบบเดิม (คั่น `,`, ไม่ซ้ำ ≤ 1000 รหัส) และ filter params เดียวกับ `GET /samples` (รวม `sample_type`, `sort` และ `recorded_by=me`; ตัวกรองถูกบันทึกใน `audit_logs.metadata.filters` เป็น array รวม `sample_type`) → Stream `text/csv; charset=utf-8` (UTF-8 BOM) หรือ `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet` พร้อม `Content-Disposition: attachment; filename="samples_export_<UTC yyyymmddThhmmssZ>.<csv\|xlsx>"` แสดง `"<LOD"` + เขียน `audit_logs` · `404 NO_RECORDS_TO_EXPORT` เมื่อได้ 0 แถว · `403 SCOPE_FORBIDDEN` เมื่อ scope ใช้ไม่ได้ (fail-closed) หรือเมื่อ scope เป็น `own_samples` แล้วขอรหัสนอกขอบเขต (policy ปัจจุบันให้ `lab_all_samples` จึงขอรหัสของคนอื่นได้) · XLSX เกิน 10,000 แถว → `400 VALIDATION_ERROR` (ให้ใช้ CSV หรือกรองเพิ่ม) · export พร้อมกันเกิน 2 งาน → `429 RATE_LIMIT_EXCEEDED` + `Retry-After: 1` |
| **Import** | `GET /api/v1/import-templates` | `rbac.Require(sample:import_create หรือ sample:import_results)` ที่ route guard แล้ว `requireModeScope` ตรวจตาม `mode` ใน service (ไม่มี rate limit) | `mode=create\|update`, `format=csv\|xlsx` → แม่แบบสำหรับโหมดที่ขอ ชื่อไฟล์ `agriscan-<mode>-template.<ext>` (หัวคอลัมน์เท่านั้น ไม่มีแถวข้อมูล) · แม่แบบ `create` มี 13 คอลัมน์รายละเอียดตัวอย่างเท่านั้น เพิ่มคอลัมน์สารพิษด้วยรหัสเองเมื่อมีผลตรวจ · แม่แบบ `update` มี `sample_id`, `screening_result` + 40 คอลัมน์สารพิษ · mode/format ผิด `400` · Guest `401 MISSING_TOKEN`, `user` `403 INSUFFICIENT_PERMISSION` |
| **Import** | `GET /api/v1/import-templates?mode=update&format=columns` | `rbac.Require` (ผ่านเงื่อนไขเดียวกับ `GET /import-templates`) แล้ว `sample:import_results` ผ่าน `requireModeScope(ModeUpdate)` | คืน `{ columns: string[] }` จาก catalog สำหรับแม่แบบ Update ที่เลือกคอลัมน์เอง |
| **Import** | `POST /api/v1/import-templates` | route guard `rbac.Require(sample:import_results)` หลัง rate limit แล้ว `BuildPrefilledTemplate` ตรวจทั้ง `view_list_detail` และ `import_results` สำหรับ Sample ทุกตัวที่ขอตามขอบเขตของแต่ละ Action | JSON `{ sample_ids: string[], columns: string[] }` (body ≤ 64 KiB, `DisallowUnknownFields`) รับรหัสไม่ซ้ำสูงสุด 100 รายการและคอลัมน์ผลตรวจที่เลือก → XLSX `agriscan-update-samples.xlsx` โหมด Update ที่เติม `sample_id` เป็นข้อความ พร้อมคอลัมน์ที่ขอ · รหัสไม่พบหรือนอกขอบเขตรหัสใดรหัสหนึ่ง → `403 INSUFFICIENT_PERMISSION` ทั้งคำขอ (`research_assistant` จึงขอได้เฉพาะรหัสที่ตนบันทึก; `user` ถูกปฏิเสธที่ guard ก่อนอ่าน body) |
| **Import** | `POST /api/v1/imports/preview` | route guard `rbac.Require(sample:import_create หรือ sample:import_results)` (rate limit ทำงานก่อน guard) + `requireModeScope` ตาม `mode` ใน service | `multipart/form-data` รับ `mode`, `file` (`.csv`/`.xlsx`) ≤ 20 MiB คืน `200 { total_rows, valid_rows, blank_toxin_cells, duplicate_sample_ids[], unmatched_sample_ids[], ignored_columns[], failed_rows[], preview_token? }` (`preview_token` มีเฉพาะ `create`, อายุ 15 นาที) โดย `blank_toxin_cells` นับช่องสารพิษว่างในแถวที่ผ่านการตรวจ และ `ignored_columns` คืนหัวคอลัมน์ที่มีค่าไม่ถูกนำเข้าตามลำดับในไฟล์ แล้วตามด้วยชื่อ `col_N` ของคอลัมน์ไร้หัวที่มีข้อมูล · `user` ได้ `403 INSUFFICIENT_PERMISSION` จาก guard ก่อนอ่าน upload (`429` หากเกิน rate limit IP ก่อน), Guest ได้ `401 MISSING_TOKEN` · ใน `mode=update` แถวที่มีอยู่แต่นอก `own_samples` (Research assistant) อยู่ใน `failed_rows` ด้วย `SCOPE_FORBIDDEN` ส่วน `mode=create` ใส่รหัสที่มีอยู่ใน `duplicate_sample_ids` โดยไม่กรองเจ้าของ |
| **Import** | `POST /api/v1/imports` | route guard เดียวกับ `/imports/preview` (rate limit ก่อน guard, `user` ได้ `403 INSUFFICIENT_PERMISSION` ก่อนอ่าน upload) แล้ว `requireModeScope` ตาม `mode` และ `sample:import_results` ต่อแถวที่จะแก้ผล/เขียนทับตอนบันทึก | รับ `mode`, `file` และฟิลด์การยืนยันด้านล่าง · โหมด `update` ตรวจทั้งไฟล์ ส่วน `create` ตรวจไปแล้วที่ Preview และ `preview_token` ยืนยันว่าไฟล์ นามสกุล และรหัสซ้ำเป็นชุดเดียวกัน (พร้อมตัว Sample เดิม) แล้วตอบ `202 ImportJob` + `Location: /api/v1/imports/{id}` ก่อนบันทึกแถวแรก ตัวทำงานเบื้องหลังบันทึกต่อครั้งละชุด (`update` และ `overwrite` ที่ยืนยันตรวจ `sample:import_results` ด้วย role ปัจจุบัน แถวนอกขอบเขตของ `research_assistant` ได้ `SCOPE_FORBIDDEN` ใน `failed_rows` ของงาน) ดูหัวข้อ [งานนำเข้าเบื้องหลัง](#import-jobs) · ผู้ใช้มีงานที่ยังไม่จบอยู่แล้ว → `409 IMPORT_IN_PROGRESS` |
| **Import** | `GET /api/v1/imports` | `rbac.Require(sample:import_results)`: `research_assistant` ได้ `own` (งานของตน `user_id` = ตน), `administrator`/`head_researcher`/`researcher` ได้ `lab` (ทุกงาน); `user` `403`, Guest `401` | ประวัติ ใหม่ไปเก่า `?before=<id>&limit=` (ค่าเริ่มต้น 20 `limit` > 100 ได้ `400 VALIDATION_ERROR`) → `200 { items: ImportJob[], next_before }` (`next_before` เป็น `null` ที่หน้าสุดท้าย) |
| **Import** | `GET /api/v1/imports/{id}` | เหมือนประวัติ (`sample:import_results` ขอบเขต `own`/`lab` ตามบทบาท) | ความคืบหน้าและผล → `200 ImportJob` พร้อม `unmatched_sample_ids[]` และ `failed_rows[]` (ว่างจนกว่างานจะจบ) · ไม่มีหรืออยู่นอกขอบเขต (เช่นงานของคนอื่นเมื่อ scope เป็น `own`) → `404 RESOURCE_NOT_FOUND` |
| **Dashboard** | `GET /api/v1/dashboard` | `dashboard:view_internal` (`lab` = `lab_all_samples` ทั้ง 4 บทบาทแล็บ) + rate limit | Query: `region`, `province`, `sub_type` (ซ้ำได้), `from`, `to` (เซิร์ฟเวอร์รับ `search`, `sample_type`, `food_feed_type`, `status`, `sort`, `recorded_by=me` ตาม `QueryFilter` เดียวกันด้วย แต่ UI ไม่ใช้) → ยอดสรุป `Positive > 0` (ไม่มีเกณฑ์ EU), Map, Toxins, Co-contamination และ `filter_options` เสมอแม้ได้ 0 แถว |
| **Dashboard** | `GET /api/v1/dashboard/weather` | `dashboard:view_internal` (`lab` = `lab_all_samples` ทั้ง 4 บทบาทแล็บ) + rate limit | Query: `region`, `province`, `sub_type` (ซ้ำได้), `from`, `to`, `recorded_by=me` → NASA POWER (`status: fresh\|stale\|unavailable`, `data: { location, summary, points, window: { start, end, max_days, capped } } \| null`) โดย `window.start`/`end` (`YYYY-MM-DD`) คือช่วงที่ใช้จริง, `max_days` มาจาก env `WEATHER_MAX_WINDOW_DAYS` (ค่าเริ่มต้น `30`, ช่วง `1`–`366`) และ `capped = true` เมื่อช่วงที่ขอยาวกว่า `max_days` แล้วถูกตัด (ปลายช่วง = `to` ถ้าส่งมา; ถ้าไม่ส่ง = วันเก็บล่าสุดในชุดที่กรอง; ถ้าไม่มีวันเก็บเลย = วันนี้ตามเวลาไทย) แคช NASA POWER 6 ชั่วโมง `status=stale` เมื่อ upstream ล้มเหลวแต่มีแคชหมดอายุ `unavailable` เมื่อไม่มีข้อมูลเลย (`data: null`) หากระบุ `province` เดียวจะใช้พิกัดจังหวัดนั้น หากระบุหลายจังหวัดหรือไม่ระบุจะใช้จังหวัดที่มีตัวอย่างมากที่สุดในชุดที่กรอง |

ขีดจำกัดอัปโหลด 20 MiB (`DefaultMaxFileBytes`) ใช้กับเนื้อหาของ multipart field `file` ส่วนเพดานคำขอรวมคือ `MaxFileBytes + 2 MiB` (`MaxBytesReader` ใน `ingestion/handler.go`) เกินแล้วได้ `413 FILE_TOO_LARGE` ส่วน multipart ที่อ่านไม่ได้หรือไม่มี field `file` ได้ `400 VALIDATION_ERROR` ไฟล์ที่มาไม่ทันเวลาได้ `408 UPLOAD_TIMEOUT` นามสกุลที่ไม่ใช่ `.csv`/`.xlsx` หรือไฟล์ว่างได้ `422 INVALID_FILE_FORMAT` และขาดหัวคอลัมน์บังคับ (หรือ header ไม่ผ่าน `scanWithHeader` ตอน Preview/`update`) ได้ `422 INVALID_FILE_FORMAT` เช่นกัน ทุกเส้นทาง Import 6 เส้นผ่าน `rbac.Require` ที่ route guard แล้ว (`ingestion/handler.go` `Register`): บน POST `/import-templates`, `/imports/preview` และ `/imports` ลำดับนอกเข้าในคือ rate limiter IP → `rbac.Require` → อ่าน body/upload (`tryStartUpload` ก่อน `ParseMultipartForm`) → `requireModeScope` ใน service ดังนั้นบทบาท `user` ที่นำเข้าอะไรไม่ได้เลยได้ `403 INSUFFICIENT_PERMISSION` ก่อนเซิร์ฟเวอร์อ่านไฟล์อัปโหลด (หรือก่อนอ่าน body ของ `POST /import-templates`) เว้นแต่ IP นั้นจะติด rate limit (`429 RATE_LIMIT_EXCEEDED`) ก่อนหน้านั้น

<a id="accounts"></a>

### 2.3 บัญชีผู้ใช้ (บัญชีของตน และการจัดการโดย Administrator)

ระบบเป็นแบบเชิญเท่านั้น: Administrator สร้างบัญชี ระบบไม่ส่งอีเมลเชิญ แต่คืน **รหัสผ่านชั่วคราว** ครั้งเดียวให้ผู้ดูแลส่งต่อเอง (ใช้เข้าสู่ระบบได้ 72 ชั่วโมง) ทุก route ในหัวข้อนี้ตอบ `Cache-Control: no-store`

**รหัสผ่านชั่วคราว**
- Session (`login`, `refresh`, `me`) มี `user.must_change_password` ขณะเป็น `true` ทุก route นอก `/api/v1/auth/` (รวมเส้นทางที่ไม่มีจริงและ `/health` เมื่อส่ง Bearer นั้น) ตอบ `403 PASSWORD_CHANGE_REQUIRED` บังคับใน `auth.Middleware`
- `refresh` ของรหัสชั่วคราวที่หมดอายุแล้วได้ `401 INVALID_TOKEN`
- การเข้าสู่ระบบด้วย Google ล้างรหัสชั่วคราวที่ค้างอยู่ (hash และวันหมดอายุเป็น `NULL`) จบ session ที่เปิดด้วยรหัสนั้น และเขียน audit `account.temporary_password_cleared`

**เปลี่ยนรหัสผ่าน** ต้องส่ง `current_password` เมื่อ `has_password` เป็น `true` สำเร็จแล้วเพิ่ม `token_version` และลบ session เดิมทั้งหมด แล้วเปิด session ใหม่ให้อุปกรณ์นี้ หากรหัสหรือ session ถูกเปลี่ยนระหว่างทาง (เช่น reset หรือเปลี่ยนพร้อมกันสองคำขอ) ผู้แพ้ได้ `401 INVALID_TOKEN`

<a id="password-reset"></a>

**ลืมรหัสผ่าน** ใช้ได้เมื่อเซิร์ฟเวอร์ตั้งค่า SMTP ([ตัวแปร](../../backend/cmd/agriscan/README.md#environment-variables)) ถ้าไม่ตั้ง `enabled` เป็น `false` และหน้าเว็บบอกให้ติดต่อผู้ดูแลระบบ
- คำขอตอบ `202` ก่อนค้นบัญชี ผู้ขอจึงแยกไม่ได้ทั้งจากคำตอบและเวลาว่ามีบัญชีนั้นหรือไม่ บัญชีที่ไม่มีหรือถูกปิดไม่มีอีเมลส่งออก
- ลิงก์คือ `SITE_URL/reset-password#token=…` ส่วนหลัง `#` ไม่ถูกส่งไปที่เซิร์ฟเวอร์ใด ใช้ได้ครั้งเดียวใน 30 นาที ขอใหม่แล้วลิงก์เก่าใช้ไม่ได้ และบัญชีหนึ่งได้อีเมลอย่างมากหนึ่งฉบับใน 2 นาที (ส่งไม่สำเร็จขอใหม่ได้ทันที) ทั้งสอง `POST` รับเฉพาะ `Content-Type: application/json`
- ลิงก์ใช้ไม่ได้ทันทีเมื่อรหัสผ่าน อีเมล role หรือสถานะของบัญชีเปลี่ยนหลังขอ
- ตั้งรหัสสำเร็จแล้วจบทุก session ของบัญชี ล้างรหัสผ่านชั่วคราว และไม่เปิด session ใหม่ ผู้ใช้เข้าสู่ระบบด้วยรหัสใหม่เอง
- รหัสที่ไม่ผ่านกติกาได้ `422 PASSWORD_INVALID` ที่ field `new_password` และลิงก์ยังใช้ต่อได้

`422 PASSWORD_INVALID` มี `errors[]`: `current_password` → `MISSING_REQUIRED_FIELD` / `INCORRECT_PASSWORD`; `new_password` → `MISSING_REQUIRED_FIELD` / `PASSWORD_TOO_SHORT` (น้อยกว่า 12 ตัวอักษร) / `PASSWORD_TOO_LONG` (เกิน 128) / `PASSWORD_TOO_SIMILAR` (มีส่วนหน้า `@` ของอีเมลหรือชื่อที่ยาว 4 ตัวอักษรขึ้นไป หรือเท่ากับรหัสเดิม) ไม่มีกติกาบังคับชนิดอักขระ

**User** (รายการใน `data[]` และ `user`): `{ id, email, name, role, is_active, must_change_password, has_password, google_linked, sample_count, deletable, created_at, updated_at }` · `role` ในคำตอบทุกจุด (`User`, `SessionUser` ของ login/refresh/`/auth/me` และ `Account` ของ `/auth/account`) เป็นหนึ่งใน 5 บทบาทบัญชีเสมอคือ `administrator`, `head_researcher`, `researcher`, `research_assistant`, `user` ตรงกับ `enum` ใน `openapi.json` (`SessionUser.role`, `Account.role`, `User.role`, `CreateUserRequest.role`, `PatchUserRequest.role`) ไม่มี `guest` เพราะ `guest` คือสถานะผู้ที่ยังไม่ได้เข้าสู่ระบบใน Go `rbac` เท่านั้น บัญชีเดิมที่เป็น `researcher` คงเป็น `researcher` (migration `00009_legacy_roles.sql` ขยาย `CHECK` อย่างเดียว ไม่แปลงค่าเดิม) ส่วน `permissions[]` ของ `user` ใน login/refresh/`/auth/me` มีเพียง 2 รายการคือ `{ action: "homepage:view_public", data_scope: "public" }` และ `{ action: "dashboard:view_public", data_scope: "public_aggregate" }` (`policy.go` `publicPermissions`)

**กติกาการจัดการ**
- `422 USER_INVALID`: `MISSING_REQUIRED_FIELD` (`role` ว่าง/ไม่ส่งใน `POST` ได้ `MISSING_REQUIRED_FIELD` ที่ field `role`), `INVALID_EMAIL`, `DUPLICATE_EMAIL` (ไม่สนตัวพิมพ์), `INVALID_ENUM` (`role` ต้องเป็นหนึ่งใน `administrator`/`head_researcher`/`researcher`/`research_assistant`/`user` ตาม `assignableRoles` ใน [`users/validate.go`](../../backend/internal/users/validate.go) ส่ง `guest` ได้ `INVALID_ENUM`), `VALIDATION_ERROR` (ชื่อเกิน 255 หรือมีอักขระควบคุม), `NO_UPDATABLE_FIELDS` · ใน `PATCH /users/{id}` ส่ง `role: null` เหมือนไม่ได้ส่ง (ไม่เปลี่ยน role) · `role` ใน query ของ `GET /users` ผิดคืน `400 VALIDATION_ERROR` ไม่ใช่ `422` (`users/service.go` `ListFilter.normalize`)
- `PATCH` ที่ไม่มี `updated_at` ได้ `400 VALIDATION_ERROR` ค่าเก่าได้ `409 VERSION_CONFLICT` ค่าที่เท่าเดิมทุกฟิลด์ไม่เขียนอะไร · `updated_at` เป็นรุ่นของบัญชีที่ใช้ส่งกลับใน `PATCH`; การเปลี่ยนรหัสผ่านขยับค่านี้ การออกจากระบบไม่ขยับ
- เปลี่ยนอีเมลเป็นที่อยู่อื่นจะลบการผูก Google (เปลี่ยนแค่ตัวพิมพ์ไม่ลบ) เปลี่ยน `role`/`email`/`is_active` หรือ reset จะเพิ่ม `token_version` ทำให้ทุก session ของบัญชีนั้นจบ
- แถวของตนเอง: แก้ชื่อได้ แต่เปลี่ยน role, email, สถานะ, reset และลบได้ `409 SELF_CHANGE_FORBIDDEN`
- การเขียนทุกแบบ (สร้าง แก้ไข reset ลบ) ตรวจซ้ำภายใต้ lock ว่าผู้ทำยังเป็น Administrator ที่ใช้งานอยู่ ถ้าถูกลดสิทธิ์หรือปิดบัญชีระหว่างรอได้ `401 INVALID_TOKEN`
- จึงมี Administrator ที่ใช้งานอยู่เหลืออย่างน้อยหนึ่งคนเสมอ สองคนที่ลดสิทธิ์กันพร้อมกันสำเร็จคนเดียว อีกคนได้ `401 INVALID_TOKEN`
- `has_password: false` พร้อม `google_linked: false` หมายถึงบัญชีไม่มีวิธีเข้าสู่ระบบ ให้ reset รหัสผ่าน
- การเข้าสู่ระบบด้วย Google ที่ต้องรอการแก้บัญชี จะค้นบัญชีใหม่หลังได้ lock ถ้าอีเมลถูกเปลี่ยนไปแล้วจะไม่ผูกกลับ
- ลบได้เฉพาะบัญชีที่ไม่เคยใช้งาน (ไม่มี sample, ขั้นตอน, audit ที่ตนทำ หรือการผูก Google) การเข้าสู่ระบบสำเร็จเขียน audit ในชื่อเจ้าของบัญชี จึงนับเป็นการใช้งาน ส่วนการเข้าสู่ระบบไม่สำเร็จไม่มีผู้กระทำ จึงไม่นับ บัญชีอื่นให้ปิดใช้งาน · ไม่พบ `id` ได้ `404 USER_NOT_FOUND`

**Audit** (`resource_type = 'user'`, ใน transaction เดียวกับการเปลี่ยน, ไม่เก็บรหัสผ่านหรือ hash): `user.create`, `user.update`, `user.reset_password`, `user.delete`, `account.update`, `account.password_change`, `account.password_reset_request` (ไม่มีผู้กระทำ), `account.password_reset`, `account.temporary_password_cleared`

**เหตุการณ์เข้าสู่ระบบ** (`resource_type = 'user'`, `resource_id` = บัญชีนั้น ไม่เก็บ IP หรือ browser)

| `action` | เมื่อใด | `metadata` |
|---|---|---|
| `auth.sign_in` | เข้าสู่ระบบสำเร็จ เขียนใน transaction เดียวกับการเปิด session ถ้าเขียนไม่ได้การเข้าสู่ระบบล้มเหลว (`503 SERVICE_UNAVAILABLE`, Google `302 /?signin_error=INTERNAL_ERROR`) · refresh ไม่นับ | `{ method: "password" \| "google" }` |
| `auth.sign_in_failed` | บัญชีมีจริงแต่ถูกปฏิเสธ (`actor_id` ว่าง) อย่างมากหนึ่งแถวต่อบัญชีต่อนาทีปฏิทิน | `{ method, reason: "wrong_password" \| "inactive" \| "temporary_password_expired" \| "no_password" }` |
| `auth.sign_out` | เฉพาะเมื่อคำขอนั้นจบ session จริง (`logout-all` เขียนทุกครั้ง) เขียนหลังการเพิกถอน commit แล้ว ถ้าเขียนไม่ได้จะบันทึก log และ logout ยังสำเร็จ (`204`) | `{}` หรือ `{ everywhere: true }` จาก `logout-all` |
| `account.google_linked` | ผูก Google ครั้งแรก ใน transaction เดียวกับการผูก | `{}` |

- คำตอบ สถานะ และงาน Argon2 ของการเข้าสู่ระบบไม่สำเร็จเหมือนเดิมทุกกรณี อีเมลที่ไม่มีในระบบไม่ถูกเก็บหรือเขียนลง log (มีเพียงข้อความ `sign-in failed for an unknown email` กับ `request_id`) เพราะผู้ใช้อาจพิมพ์รหัสผ่านลงช่องอีเมล
- บัญชีที่มีและไม่มีใช้คำสั่ง SQL เดียวกันโดยตั้ง `synchronous_commit = off` เฉพาะคำสั่งนั้น ถ้าเขียนไม่ได้จะบันทึก log และยังตอบ `401` ตามเดิม

**Administrator คนแรก** สร้างด้วย CLI `agriscan create-admin -email … -name …` รันซ้ำได้จนกว่าจะมี Administrator ที่เข้าใช้งานจริงแล้ว ([README ของ CLI](../../backend/cmd/agriscan/README.md))

<a id="audit-log"></a>

### 2.4 Activity log (`GET /api/v1/audit-logs`)

สิทธิ์ `audit:view` (Administrator) ตอบ `Cache-Control: no-store` เรียงใหม่สุดก่อนตาม `id` และแบ่งหน้าแบบ keyset ไม่มียอดรวม

| Query | ความหมาย |
|---|---|
| `group` (ซ้ำได้) | `sign_in`, `account`, `user`, `sample`, `import`, `export` การจับคู่ action กับกลุ่มอยู่ใน [`internal/audit/catalog.go`](../../backend/internal/audit/catalog.go) ที่เดียว |
| `user_id` | สิ่งที่คนนั้นทำ และสิ่งที่ทำกับบัญชีของเขา |
| `resource_type` + `resource_id` | ต้องส่งคู่กัน `resource_type` เป็น `sample` หรือ `user` · `resource_id` ไม่เกิน 128 ตัวอักษร (ไม่ใช่ไบต์) |
| `date_from`, `date_to` | `YYYY-MM-DD` ทั้งวันตามเวลา Asia/Bangkok รวมทั้งสองวัน |
| `before` | `id` จาก `next_before` ของหน้าก่อน |
| `limit` | ค่าเริ่มต้น 50 สูงสุด 100 (เกินถูกตัดเหลือ 100) |

ค่าที่ไม่รู้จักหรือผิดรูปแบบได้ `400 VALIDATION_ERROR` · อ่านฐานข้อมูลไม่ได้ `503 SERVICE_UNAVAILABLE`

```json
{ "data": [ { "id": 42, "created_at": "2026-12-24T03:00:00Z", "action": "user.update", "group": "user",
              "resource_type": "user", "resource_id": "7",
              "actor": { "id": 1, "name": "…", "email": "…" }, "target": { "id": 7, "name": "…", "email": "…" },
              "resource_exists": true, "metadata": {} } ],
  "next_before": null }
```

`actor` เป็น `null` เมื่อไม่มีผู้กระทำหรือบัญชีถูกลบแล้ว · `target` มีเฉพาะแถวของ `user` ที่บัญชียังอยู่ · `resource_exists` เป็น `true` เมื่อ Sample หรือบัญชีที่แถวระบุยังอยู่และเปิดดูได้ แถวที่ไม่มีรายการ (เช่น export) เป็น `false` · action ที่ไม่อยู่ใน catalog ได้ `group: "other"`

<a id="sample-writes"></a>

### 2.2 เขียน Sample (`POST` / `PATCH` / `DELETE /api/v1/samples` และ `POST /api/v1/sample-deletions`)

กติกาตรวจค่าใช้ชุดเดียวกับ Import (`samples.ParseToxinCell`, catalog สารพิษ 41 ชนิด, enum เดียวกัน) ข้อผิดพลาดเชิงความหมายทั้งหมดถูกรวมแล้วตอบ `422 SAMPLE_INVALID` พร้อม `errors[]` ใน problem+json: `{ type, title, status, code, detail, request_id?, errors: [{ field, code, message }] }` โดย `code` ระดับฟิลด์ใช้ชุดเดียวกับ `failed_rows` (`MISSING_REQUIRED_FIELD`, `INVALID_ENUM` (รวมจังหวัดที่ไม่รู้จัก field `province`), `REGION_MISMATCH` (field `region`), `INVALID_DATE`, `INVALID_TOXIN_VALUE`, `RESERVED_SAMPLE_ID`, `VALIDATION_ERROR` (ยาวเกิน), `INVALID_TEXT` (UTF-8 ผิด/NUL)) เพิ่ม `INVALID_TOXIN_CODE`, `DUPLICATE_TOXIN`, `NO_UPDATABLE_FIELDS` (field `body`) ชื่อฟิลด์ผลสารพิษเป็น `mycotoxin_results.<รหัสที่ส่งมา>`

**`POST /api/v1/samples`** (สิทธิ์ `sample:create`)

```jsonc
// request  (ต้องมี sub_type, region, province; ที่เหลือเป็น optional; ค่าว่างหรือ null = ไม่ระบุ)
//          province ต้องเป็นจังหวัดใน catalog และ region ต้องเป็นภูมิภาคของจังหวัดนั้น (ดูกติกา region/province)
{
  "sample_id": "RIC-2026-001",        // optional; เว้นไว้เพื่อให้เซิร์ฟเวอร์สร้าง
  "food_feed_type": "food",           // food | feed
  "sub_type": "Rice", "region": "Central", "province": "Nakhon Pathom", "district": "Muang",    // เก็บเป็นชื่อ canonical
  "collection_date": "2026-03-04",    // YYYY-MM-DD ไม่เติมอัตโนมัติ ถ้าไม่ส่งเป็น null
  "purpose": "research",              // research | customer
  "sample_type": "field",             // field | market | storage | export
  "processing_type": "raw",           // raw | dried | milled | processed | fermented
  "collected_by": "…", "additional_info": "…", // ≤ 255 / ≤ 4096 ตัวอักษร
  "screening_result": "positive",     // positive | negative
  "mycotoxin_results": { "AFB1": "0.00001", "DON": "<LOD", "OTA": 0 } // optional
}
```

- **`sample_id`**: ไม่ส่ง → เซิร์ฟเวอร์สร้าง `<SUB>-<ปี>-<NNN>` (`SUB` = ตัวอักษร A-Z 3 ตัวแรกของ `sub_type` หรือ `SAM` ถ้ามีน้อยกว่า 2 ตัว · `ปี` = ปีของ `collection_date` ถ้ามี ไม่เช่นนั้นปีปัจจุบัน (ใช้เป็นเลขรหัสเท่านั้น ไม่ใช่ `collection_date`) · `NNN` = เลขลำดับสูงสุดของ prefix นั้น +1 แล้วเพิ่มขึ้นทีละหนึ่งขณะที่เลขนั้นเป็นของ Sample ที่ถูกลบ เติม 0 ถึง 3 หลัก ล็อกด้วย `pg_advisory_xact_lock`) · ส่งมาเอง → ตัดช่องว่าง ≤ 64 ตัวอักษร ห้ามขึ้นต้นด้วย `TEST-` (ไม่แยกตัวพิมพ์) ซ้ำ → `409 DUPLICATE_SAMPLE_ID`
- **`region` / `province`** (ฟังก์ชัน `locations.Validate` ชุดเดียวกับ Import โหมด `create`): `province` ต้องรู้จัก ไม่แยกตัวพิมพ์ ไม่สนช่องว่าง จุด และขีด รับชื่ออังกฤษ ชื่อไทย (มีหรือไม่มี `จังหวัด` นำหน้า) และชื่อเรียกอื่น (`Bangkok Metropolis`, `Krung Thep`, `กรุงเทพฯ`, `กทม`, `Phra Nakhon Si Ayutthaya`, `Chon Buri`, `Lop Buri`, `Buri Ram`, `Si Sa Ket`, `Prachin Buri`, `Nong Bua Lamphu`, `Phangnga`) ไม่รู้จัก → `INVALID_ENUM` ที่ `province` · `region` ต้องเป็นหนึ่งในหกภูมิภาค (ไม่แยกตัวพิมพ์ รับชื่อไทย เช่น `ภาคเหนือ`) และตรงกับภูมิภาคของจังหวัด ไม่เช่นนั้น `REGION_MISMATCH` ที่ `region` พร้อมข้อความบอกภูมิภาคที่ถูก (`region "Southern" does not match province Chiang Mai; expected Northern`) · ระบบเก็บชื่อ canonical ภาษาอังกฤษของทั้งคู่ · `district` เป็นข้อความอิสระ ไม่ตรวจกับ `districts[]`
- **`mycotoxin_results`**: key เป็นรหัสหรือชื่อ/หัวคอลัมน์ LC-MS/MS ใด ๆ ที่ catalog รู้จัก (`ResolveToxinCode`) ค่าเป็น string หรือตัวเลข JSON ที่เก็บเป็นข้อความตามที่ส่ง (ไม่ผ่าน `float64`) · ว่าง/`null`/`LOD`/`<LOD`/`ND`/`BDL`/`<x` → `0` + `is_below_lod=true` · เลข `0`/`0.0` → `0` + `is_below_lod=false` · ค่าลบหรือไม่ใช่ตัวเลข → `INVALID_TOXIN_VALUE` · comma ใช้คั่นหลักพันเท่านั้น (`0,005` → `INVALID_TOXIN_VALUE` ไม่ใช่ `5`) ยกเว้นหลัง `<` (`<0,005` → `is_below_lod=true`)
- `status` เริ่ม `pending` และเป็น `completed` เมื่อมี `screening_result` หรือผลสารพิษ · `recorded_by_id` และ `updated_by_id` = ผู้เรียก · ไม่รับ `recorded_by_id`/`status` ใน body (`400`)
- **Response `201`**: `SampleDetail` เหมือน `GET /samples/{sample_id}` (รวม `mycotoxin_results[]` พร้อม `label`, `updated_at` สำหรับ PATCH ครั้งถัดไป) และ header `Location: /api/v1/sample-details?sample_id=<รหัส>`

**`PATCH /api/v1/samples/{sample_id}`** (สิทธิ์ `sample:edit`; รหัสที่มีอักขระพิเศษให้ percent-encode ใน path)

```jsonc
{
  "updated_at": "2026-03-04T10:15:30.123456Z", // บังคับ: ค่า updated_at ที่ client อ่านจาก SampleDetail ล่าสุด
  "province": "เชียงใหม่",          // ฟิลด์ที่ไม่ส่ง = ไม่เปลี่ยน; province อย่างเดียวจะตั้ง region ตามจังหวัดให้ด้วย
  "collection_date": null,          // null = ล้างค่า (ใช้ได้กับ food_feed_type, collection_date, purpose, sample_type,
                                    //   processing_type, collected_by, additional_info, screening_result)
  "flagged": true,                  // true = ติดธงให้ตรวจสอบ, false = ปลดธง (status กลับตามขั้นตอนล่าสุด)
  "mycotoxin_results": { "AFB1": "<LOD", "FB1": "2.25" }, // upsert เฉพาะที่ส่ง ไม่ลบผลที่ไม่ได้ส่ง
  "remove_mycotoxin_results": ["DON"] // ลบผลที่บันทึกไว้ของสารพิษเหล่านี้ (กลับเป็น "ไม่ได้ตรวจ")
}
```

- แก้ได้: ฟิลด์ metadata ทั้งหมดของ POST ยกเว้น `sample_id` (เปลี่ยนไม่ได้), `flagged` และ `mycotoxin_results` · `sub_type`/`region`/`province` เป็น `null` หรือว่างไม่ได้ (`422`) · `region` และ `province` ตรวจเฉพาะเมื่อส่งมา: ส่ง `province` อย่างเดียว → ตรวจแล้วเก็บชื่อ canonical พร้อม `region` ของจังหวัดนั้น · ส่งทั้งคู่ → ต้องตรงกัน ไม่ตรง `REGION_MISMATCH` · ส่ง `region` อย่างเดียว → `422 REGION_MISMATCH` ข้อความ `region cannot change alone: send province with region` (ไม่เทียบกับจังหวัดที่เก็บไว้) · แถวเก่าที่เก็บจังหวัดนอก catalog ยังอ่านได้และแก้ฟิลด์อื่นได้ตามปกติ · `district` ว่างได้ · body ที่ไม่มีฟิลด์ให้แก้เลย → `422 NO_UPDATABLE_FIELDS` · ไม่รับ `status`, `recorded_by_id`, `received_at` (`400`) และ `recorded_by_id` ไม่เปลี่ยนเด็ดขาด · `updated_by_id` = ผู้เรียก
- `status` แก้ตรงไม่ได้ เพราะขั้นตอนใน `process_logs` เป็นตัวกำหนด ดู [ขั้นตอนกระบวนการ](#process-steps) · ส่ง `screening_result` (ไม่ใช่ `null`) หรือผลสารพิษ → `completed` และเพิ่มขั้น `completed` ให้ถ้ายังไม่มี (Sample ที่ติดธงยังเป็น `flagged` แต่เพิ่มขั้นเหมือนกัน ปลดธงแล้วจึงเป็น `completed`)
- **`remove_mycotoxin_results`**: รายชื่อสารพิษ (รหัสหรือชื่อที่ catalog รู้จัก รวม `UNKNOWN` ที่มาจาก Import) ที่จะลบผลทิ้งใน transaction เดียวกับการแก้ฟิลด์อื่น แยกจาก `mycotoxin_results` เพราะ `null`/ว่าง ที่นั่นหมายถึง `<LOD` · ไม่รู้จัก → `INVALID_TOXIN_CODE` · ซ้ำ หรือส่งค่าใหม่ของสารเดียวกันมาด้วย → `DUPLICATE_TOXIN` · สารที่ไม่มีผลเก็บไว้ถูกข้าม · ใช้สิทธิ์ `sample:edit` (Research assistant ลบได้เฉพาะผลของ Sample ที่ตนบันทึก ส่วน Administrator, Head researcher และ Researcher ใช้ได้ทั้งแล็บ) · ไม่เปลี่ยน `status` หรือ `process_logs` แม้ลบผลสุดท้าย
- **Optimistic concurrency**: ถ้า `updated_at` ไม่ตรงกับค่าใน DB ณ ตอนล็อกแถว (`SELECT … FOR UPDATE`) → `409 VERSION_CONFLICT` ให้ client โหลดใหม่ แล้วส่งซ้ำ (เทียบที่ความละเอียดไมโครวินาที) ไม่ส่ง/รูปแบบผิด → `400 VALIDATION_ERROR`
- **Response `200`**: `SampleDetail` ใหม่ (มี `updated_at` ใหม่)
- นอกขอบเขต: Research assistant (`own_samples` ของ `sample:edit`) แก้ Sample ที่บัญชีอื่นบันทึก → `403 SCOPE_FORBIDDEN` (ตรวจ `CanAccessOwner` ใต้ `FOR UPDATE` ใน `LockSample` กลไกเดียวกับ `GET` detail เมื่อ scope เป็น `own_samples`; Administrator, Head researcher และ Researcher ได้ `lab_all_samples` จึงแก้ได้ทั้งแล็บ) ไม่พบ → `404 RESOURCE_NOT_FOUND`

<a id="process-steps"></a>

**`POST /api/v1/samples/{sample_id}/process-steps`** (สิทธิ์ `sample:advance_process` เฉพาะ Administrator)

```jsonc
{
  "state": "preparing",             // บังคับ: ต้องเป็นขั้นถัดจากขั้นล่าสุดเท่านั้น
  "test_id": "LCMS-0042",           // optional ≤ 100 ตัวอักษร
  "performed_by": "คุณนก",           // optional ≤ 255 ตัวอักษร: ผู้ลงมือทำจริง เมื่อไม่ใช่บัญชีที่เรียก
  "notes": "…",                     // optional ≤ 4096 ตัวอักษร
  "updated_at": "2026-03-04T10:15:30.123456Z" // บังคับ: ค่าล่าสุดจาก SampleDetail
}
```

| ลำดับ | `state` | `status` ของ Sample |
|---|---|---|
| 1 | `registered` | `pending` |
| 2–5 | `preparing` → `prepared` → `analyzing` → `recorded` | `in_progress` |
| 6 | `completed` | `completed` |

- `flagged` ทับสถานะจากขั้นตอนเสมอ: อนุมัติขั้นต่อได้แต่ `status` ยังเป็น `flagged` จนกว่าจะปลดธงด้วย `PATCH`
- เพิ่มขั้น เปลี่ยน `status` และเขียน audit ใน transaction เดียว ภายใต้ `SELECT … FOR UPDATE` · ตรวจตามลำดับ: `updated_at` ไม่ตรง → `409 VERSION_CONFLICT`, ครบทุกขั้นแล้ว → `409 PROCESS_COMPLETE`, ไม่ใช่ขั้นถัดไป → `409 PROCESS_STEP_OUT_OF_ORDER` · `state` นอกรายการ → `422 SAMPLE_INVALID`
- ผู้บันทึก (`conducted_by`) คือบัญชีที่เรียกเสมอ แก้จาก body ไม่ได้ ส่วน `performed_by` เป็นชื่อที่พิมพ์เองสำหรับผู้ลงมือทำจริงซึ่งอาจไม่มีบัญชี เว้นว่าง = คนเดียวกัน ระบบไม่ตรวจว่าชื่อตรงกับบัญชีใด
- การสร้าง Sample (`POST /samples` และ Import โหมด create) เพิ่มขั้น `registered` ให้เอง และถ้ามีผลตรวจมาด้วยจะเพิ่ม `completed` ต่อทันที
- **`process_logs[]`** ใน `SampleDetail` เรียงจากขั้นแรกไปล่าสุด: `{ state, test_id, notes, conducted_by, performed_by, created_at }` · `test_id`/`notes`/`performed_by` เป็น `""` เมื่อไม่ระบุ · `conducted_by` เป็นชื่อบัญชี (หรือ email ถ้าไม่มีชื่อ) และเป็น `null` เมื่อบัญชีถูกลบ

**`POST /api/v1/samples/{sample_id}/process-step-reversals`** (สิทธิ์ `sample:reverse_process` เฉพาะ Administrator)

```jsonc
{
  "state": "preparing",             // บังคับ: ขั้นล่าสุดที่ผู้เรียกเห็น ต้องยังเป็นขั้นล่าสุด
  "reason": "อนุมัติผิดขั้น",         // บังคับ: ตัดช่องว่างหัวท้าย ≤ 4096 ตัวอักษร
  "updated_at": "2026-03-04T10:15:30.123456Z" // บังคับ: ค่าล่าสุดจาก SampleDetail
}
```

- ถอยได้ทีละขั้น เฉพาะขั้นล่าสุด · ขั้นแรก (`registered` หรือขั้นเดียวที่ตัวอย่างมี) ถอยไม่ได้ → `409 PROCESS_AT_START` · `state` ไม่ใช่ขั้นล่าสุดปัจจุบัน → `409 PROCESS_STEP_OUT_OF_ORDER` · `updated_at` ไม่ตรง → `409 VERSION_CONFLICT` · `reason` ว่างหรือยาวเกิน → `422 SAMPLE_INVALID`
- ใน transaction เดียว: ล็อก Sample ลบแถวล่าสุด ตั้ง `status` จากขั้นที่เหลือ (`flagged` คงอยู่) และเขียน audit · ถ้าผลตรวจเคยทำให้กระโดดจาก `registered` ไป `completed` การถอย `completed` กลับไปที่ `registered` ไม่ใช่ `recorded` · ผลตรวจและผลคัดกรองไม่ถูกลบ
- การแก้ฟิลด์โดยไม่ส่งผลตรวจหรือผลคัดกรอง และการปลดธง ไม่เขียนขั้น `completed` กลับมาเอง · การบันทึกผลอีกครั้งเขียน `completed` ได้ และ Administrator อนุมัติทีละขั้นจนถึง `completed` ได้
- คำตอบ `200` เป็น `SampleDetail` หลังถอย

**`DELETE /api/v1/samples/{sample_id}`** (สิทธิ์ `sample:delete`) ไม่มี body → `204` เฉพาะ Administrator (`lab_all_samples`) ตาม legacy `SampleViewSet.destroy` ที่ใช้ `IsAdmin` ผลสารพิษและประวัติขั้นตอนถูกลบตาม FK (`mycotoxin_results`, `sample_process_logs` `ON DELETE CASCADE`) ไม่พบ → `404`

**`POST /api/v1/sample-deletions`** (สิทธิ์ `sample:delete`, เฉพาะ Administrator, ไม่มี rate limit)

```jsonc
{
  "sample_ids": ["DEMO-2026-001", "DEMO-2026-002"] // บังคับ; ตัดช่องว่าง ค่าซ้ำนับครั้งเดียว
}
```

- ลบทุก Sample ที่ระบุพร้อมผลสารพิษใน transaction เดียวแบบ all-or-nothing: ล็อกทุกแถวก่อนด้วย `SELECT … FOR UPDATE` เรียงตาม `id` (`ORDER BY id`) แล้วจึงลบทีละแถวและเขียน `audit_logs` ของแต่ละ Sample แบบเดียวกับ `DELETE /samples/{sample_id}` (`action = "sample.delete"`, `resource_id` = รหัสตัวอย่างนั้น พร้อมสำเนาเต็มของ `fields`, `results_deleted`, `result_units`, `result_notes`, `process_logs`)
- Body JSON ≤ 64 KiB (`DisallowUnknownFields`): `sample_ids` ต้องเป็นอาเรย์ของสตริงที่ตัดช่องว่างแล้วไม่ว่าง ไม่ซ้ำกันเกิน `SAMPLES_MAX_DELETE` ค่า (ค่าเริ่มต้น `100`, ช่วง `1`–`250`) เกิน ผิดรูปแบบ หรือมีค่าว่าง → `400 VALIDATION_ERROR` (ข้อความระบุเพดาน)
- ถ้ามีรหัสใดไม่พบอย่างน้อยหนึ่งรหัส ระบบไม่ลบอะไรและไม่เขียน audit แล้วตอบ `404 RESOURCE_NOT_FOUND` พร้อม `errors[]` หนึ่งรายการต่อรหัสที่ขาด (`field: "sample_ids"`, `code: "NOT_FOUND"`, `message` = รหัสตัวอย่าง) ครบทุกตัว · รหัสอยู่นอกขอบเขตตาม DataScope ตรวจใต้ lock → `403 SCOPE_FORBIDDEN`

**Audit** ทุกครั้งที่สำเร็จ เขียน `audit_logs` ใน transaction เดียวกับการเขียน: `action` = `sample.create` | `sample.update` | `sample.process_step` | `sample.process_step_back` | `sample.delete`, `resource_type='sample'`, `resource_id` = `sample_id`, `actor_id` = ผู้เรียก, `metadata` = `{ fields: { <ฟิลด์>: { from, to } }, results: { <toxin>: { from, to } }, result_units?, result_notes? }` (`to: null` ใน `results` = ผลถูกลบ และมี `result_units`/`result_notes` ของผลที่ลบเมื่อไม่ใช่ค่าเริ่มต้น; process_step: `{ process: { from, to }, test_id, notes, performed_by, fields }`; process_step_back: `{ process: { from, to }, removed: { state, test_id, notes, performed_by, conducted_by_id, created_at }, reason, fields }`; delete เป็นสำเนาเต็มของสิ่งที่ถูกลบ อ่านใน transaction เดียวกัน: `{ fields: {<ฟิลด์>: { from, to: null }}, results_deleted: { <toxin>: "<ค่า>" | "<LOD" }, result_units?, result_notes?, process_logs?: [{ state, test_id, notes, performed_by, conducted_by_id, created_at }] }` โดย `fields` รวม `recorded_by_id`, `received_at`, `created_at` และ `result_units`/`result_notes` มีเฉพาะสารพิษที่หน่วยไม่ใช่ `ug_kg` หรือมีหมายเหตุ) · `from` เก็บข้อความเต็มเพราะเป็นสำเนาสุดท้ายของค่าเดิม ส่วน `to`, `test_id`, `notes`, `performed_by`, `reason` ที่ยาวกว่า 200 ตัวอักษรถูกตัดเพราะค่าเต็มอยู่ในตาราง · ไม่มี secret · ค่าผลสารพิษที่ต่ำกว่า LOD บันทึกเป็น `"<LOD"` · ค้น activity log ด้วยรหัสตัวอย่างเจอ `sample.process_step_back`

<a id="rate-limits"></a>

### 2.1 Rate limit ต่อ IP (token bucket, `golang.org/x/time/rate`)

| กลุ่ม route | rps | burst | แหล่ง |
|---|---|---|---|
| `POST /auth/login`, `POST /auth/password`, `POST /auth/password-reset`, `POST /auth/password-reset/confirm` (bucket เดียวกัน) | 1 | 5 | `main.go` `NewIPRateLimiter(1, 5, …)` |
| `POST /auth/refresh`, `POST /auth/logout`, `POST /auth/logout-all`, `GET /auth/google/*` | 10 | 20 | `NewIPRateLimiter(10, 20, …)` |
| `POST /import-templates`, `POST /imports/preview`, `POST /imports` | 2 | 5 | `NewIPRateLimiter(2, 5, …)` |
| `GET /samples/export` | 2 | 5 | `NewIPRateLimiter(2, 5, …)` |
| `GET /dashboard`, `GET /dashboard/weather` | 5 | 10 | `NewIPRateLimiter(5, 10, …)` |
| ไม่มี rate limit | — | — | เส้นทางที่เหลือ: `GET /health`, `GET /auth/me`, `GET /auth/password-reset`, `GET`/`PATCH /auth/account`, `/users*`, `GET /audit-logs`, `GET /import-templates`, `GET /imports`, `GET /imports/{id}`, `/samples*` (ยกเว้น `/samples/export`), `GET /sample-*`, `POST /sample-deletions`, `GET /openapi.json` |

เกินแล้วได้ `429 RATE_LIMIT_EXCEEDED` + `Retry-After` (วินาที) ยกเว้น `GET /auth/google/*` ซึ่งได้ `302 /?signin_error=RATE_LIMIT_EXCEEDED` การนับ IP ใช้ `X-Forwarded-For` hop ขวาสุด 1 hop เฉพาะเมื่อตั้ง `ORIGIN_VERIFY_SECRET` (ไม่เช่นนั้นใช้ `RemoteAddr`) นอกจากนี้ Import รับอัปโหลดพร้อมกันได้ 2 ไฟล์ บัญชีละ 1 (`MaxConcurrentUploads` ค่าเริ่มต้น) และอ่านทีละไฟล์ ไฟล์ที่รับครบแล้วรอคิวได้ไม่เกิน 10 วินาที (`ReadWait`) ส่วน Export พร้อมกันได้ 2 งาน เกินแล้วได้ `429` พร้อม `Retry-After: 1`

**ค่า `sort` ของ `GET /samples` และ Export** (`samples/query.go` `sortClauses`): ว่าง (= `received_at_desc`), `received_at_{asc,desc}`, `collection_date_{asc,desc}` (NULL ท้ายสุด), `sample_id_{asc,desc}`, `region_{asc,desc}`, `province_{asc,desc}`, `district_{asc,desc}`, `food_feed_type_{asc,desc}`, `status_{asc,desc}` ค่าอื่นได้ `400 VALIDATION_ERROR`

ไฟล์ที่มีจำนวนแถวหรือช่องข้อมูลมากจนรายงานข้อผิดพลาดอาจเกินขีดจำกัดจะได้ `413 FILE_TOO_LARGE` ก่อนเริ่มเขียนข้อมูล เมื่อเซิร์ฟเวอร์กำลังประมวลผลเต็มจำนวนงานพร้อมกัน คำขอจะได้ `429 RATE_LIMIT_EXCEEDED` พร้อม `Retry-After`

Export ระบุรหัสได้ด้วย `sample_id=<id>` ต่อรหัส ใช้ URL encoding กับค่าทุกตัวเพื่อรักษา comma, `+`, `/` และภาษาไทย การส่งรูปแบบนี้ร่วมกับ `sample_ids` หรือส่งรหัสว่าง ข้อความที่ไม่ใช่ UTF-8 หรือ URL encoding ผิดจะได้ `400 VALIDATION_ERROR` ขอบเขตข้อมูลและจำนวนรหัสสูงสุดใช้กติกา Go Export เดิม

**Recorded-by filter:** `recorded_by=me` ใช้ได้บน Samples, Export, Dashboard และ Weather ค่าใน query เป็น `me` เท่านั้น เซิร์ฟเวอร์ใส่ `recorded_by_id` จาก session ของผู้เรียก ไม่รับรหัสบัญชีของคนอื่น ค่าว่างเท่ากับไม่กรอง ค่าอื่น ค่าซ้ำ หรือข้อความที่ไม่ใช่ UTF-8 ได้ `400 VALIDATION_ERROR` ลิงก์ที่ส่งต่อแสดงตัวอย่างของคนที่เปิด ไม่ใช่ของคนส่ง

**Multi-value Filter:** `region`, `province`, `sub_type` และ `sample_type` ซ้ำได้ เช่น `?region=Central&region=Northern` (Samples, Export, Dashboard และ Weather) ค่าภายในฟิลด์เดียวกันเป็น OR, ต่างฟิลด์เป็น AND และต้อง AND กับ `data_scope` ของคำขอเสมอ (ปัจจุบันทั้ง 4 บทบาทแล็บได้ `lab_all_samples` บน route เหล่านี้ ส่วน `samples.BuildWhere` ยังคงเงื่อนไข `recorded_by_id = actor` ไว้เมื่อ scope เป็น `own_samples`) แต่ละค่าถูกตัดช่องว่าง, ตัดค่าว่าง และตัดค่าซ้ำโดยคงลำดับที่พบก่อน ค่าเดียวทำงานเหมือนเดิม `sample_type` รับได้เฉพาะ `field\|market\|storage\|export` และค่าอื่นได้ `400 VALIDATION_ERROR` (`application/problem+json`) ส่วนจำนวนค่าไม่ซ้ำต่อฟิลด์ของ `region`, `province` และ `sub_type` ไม่เกิน env `SAMPLES_MAX_FILTER_VALUES` (ค่าเริ่มต้น `20`, ช่วงที่ตั้งได้ `1`–`1000` มิฉะนั้นเซิร์ฟเวอร์ไม่เริ่ม) หากเกินหรือไม่ใช่ UTF-8 จะได้ `400 VALIDATION_ERROR` (`sample_type` ไม่มีเพดานจำนวนค่าเพราะมีเพียงสี่ค่า) ใน `audit_logs.metadata.filters` ของ Export ฟิลด์เหล่านี้รวม `sample_type` บันทึกเป็น array ของสตริง

ในตาราง `own` และ `lab` ย่อจากค่า `data_scope` บน API คือ `own_samples` และ `lab_all_samples` ตามลำดับ (`Permission.data_scope` ใน `openapi.json` รับ 5 ค่า: `public`, `public_aggregate`, `own_samples`, `lab_all_samples`, `all_accounts`) `own_samples` หมายถึง `recorded_by_id` ตรงกับ `actor.UserID` (`ScopeFilter.CanAccessOwner`) โดย `sample:create`/`sample:import_create` ใช้ `own_samples` ในความหมายบันทึกในชื่อตน ส่วนงานอ่าน (`view_list_detail`, `export_records`, `dashboard:view_internal` บน Dashboard และ weather) ทั้ง 4 บทบาทแล็บได้ `lab_all_samples` และ `sample:edit`/`sample:import_results` เป็น `lab_all_samples` สำหรับ Administrator, Head researcher และ Researcher แต่เป็น `own_samples` สำหรับ `research_assistant` (`rbac/policy.go` `policy`)

ผลตรวจรายสารส่ง `{ toxin_code, label, value, is_below_lod, unit, updated_at }` โดย `value` เป็น **decimal string** เช่น `"0.00001"` หน้าเว็บใช้ข้อความนี้โดยตรง และแสดง `"<LOD"` เมื่อ `is_below_lod=true` ส่วนจำนวนและร้อยละใน Dashboard เป็น JSON number

<a id="import-confirmation"></a>

### การยืนยันรหัสซ้ำระหว่าง Preview และ Commit

งานนำเข้าเริ่มด้วย Commit (`POST /imports`) ซึ่งตรวจการยืนยันก่อนรับงาน ส่วนการบันทึกจริงเกิดในตัวทำงานเบื้องหลัง

- `create` ใช้ `sample:import_create` ทุกครั้ง Preview ส่งรายการรหัสซ้ำที่พบในไฟล์และ `preview_token` ที่เซิร์ฟเวอร์ลงลายเซ็นผูกกับผู้ใช้ โหมด SHA-256 ของไบต์ไฟล์ นามสกุล จำนวนแถวที่ Preview นับได้ ชุดรหัสซ้ำพร้อมตัว Sample เดิม (`samples.id`) และเวลาหมดอายุ โดยไม่ต้องมีตาราง staging
- ตอน Commit ส่งไฟล์เดิม, `preview_token`, `confirmed_duplicate_ids` (multipart field ที่เป็น JSON array ของรหัสทั้งหมดที่แสดงให้ผู้ใช้ เช่น `["LAB-2026-001"]`) และ `duplicate_policy=skip|overwrite` ซึ่งมีผลเฉพาะชุดนี้ ถ้า Preview ไม่พบรหัสซ้ำ ให้ส่ง `[]` กับ `skip` เซิร์ฟเวอร์ตรวจลายเซ็น ผู้ใช้ โหมด ไฟล์ นามสกุล และชุดรหัสซ้ำแบบไม่ขึ้นกับลำดับก่อนรับงาน ค่าใดไม่ตรง token หมดอายุ หรือรหัสที่ยืนยันหายไปหรือเป็นของ Sample อื่นแล้ว ได้ `422 PREVIEW_INVALID` และผู้ใช้ Preview ใหม่
- ตอนบันทึกแต่ละแถว ให้ใช้ `UNIQUE(sample_id)` ตัดสินการชนจริง ถ้ารหัสเพิ่งซ้ำหลัง Preview รหัสเดิมที่ยืนยันหายไป หรือ Sample ที่สร้างหลังงานเข้าคิว (สำหรับ `overwrite`) ให้คืนแถวนั้นใน `failed_rows` ด้วย `DUPLICATE_REQUIRES_CONFIRMATION` เพื่อให้ Preview ใหม่ แถวอื่นทำต่อได้ สำหรับรหัสที่ยืนยันแล้ว `skip` คงข้อมูลเดิม และ `overwrite` ต้องล็อกแถว ตรวจ `sample:import_results` กับขอบเขตของเจ้าของเดิม แล้วค่อยเขียน Sample ผลตรวจ และ audit ใน transaction เดียวของแถวนั้น · audit ของ `sample.import_overwrite` และ `sample.import_results` เก็บ `{ toxins_count, import_id, row_number, fields, results }` โดย `fields`/`results` เป็น `{ from, to }` เฉพาะค่าที่เปลี่ยน เหมือน `sample.update` ส่วน `sample.import_create` เก็บ `{ toxins_count, import_id, row_number }`
- `update` ใช้ `sample:import_results` กับ Sample ที่มีอยู่ทีละรหัส รับ `mode` กับ `file` โดยตรง และอัปเดตเฉพาะคอลัมน์ที่ส่งมา รหัสที่หาไม่พบอยู่ใน `unmatched_sample_ids` รหัสนอกขอบเขตอยู่ใน `failed_rows` การแก้ผลหรือเขียนทับคง `recorded_by_id` และ `received_at` และบันทึกผู้แก้ใน `updated_by_id`

<a id="import-jobs"></a>

### งานนำเข้าเบื้องหลัง (`ImportJob`)

```jsonc
{
  "id": 12, "user_id": 4, "user_name": "…",       // user_* เป็น null เมื่อไม่มีบัญชีนั้นแล้ว
  "filename": "batch.csv", "file_sha256": "…",
  "mode": "create", "duplicate_policy": "skip",   // duplicate_policy เป็น null ในโหมด update
  "status": "processing",                         // queued | processing | completed | failed
  "error_code": null,                             // มีค่าเมื่อ failed
  "total_rows": 5000, "processed_rows": 1200,
  "created_count": 1190, "overwritten_count": 0, "updated_count": 0, "skipped_count": 0, "unmatched_count": 0, "failed_count": 10,
  "created_at": "…", "started_at": "…", "finished_at": null
}
```

- API ตอบก่อนบันทึก จึงไม่ติดเพดาน `WriteTimeout 60s` และ timeout ของ CloudFront ผู้ใช้ปิดหน้าได้และเปิดผลจากประวัติภายหลัง
- `completed` หมายถึงทำครบทุกแถวแล้ว แถวที่ผิดอยู่ใน `failed_rows` · `failed` หมายถึงหยุดก่อนครบ แถวที่บันทึกแล้วยังอยู่และถูกนับไว้
  - `INSUFFICIENT_PERMISSION` บัญชีถูกปิดหรือหมดสิทธิ์ระหว่างรอหรือระหว่างทำ ตัวทำงานใช้ role ปัจจุบันของบัญชี ไม่ใช่ตอนส่งไฟล์
  - `INVALID_FILE_FORMAT` อ่านไฟล์ไม่ได้ (เช่น ตัวอ่านไฟล์เปลี่ยนระหว่างรุ่น) · `INTERNAL_ERROR` ข้อผิดพลาดในโปรแกรม
- เมื่อ process หยุดหรือฐานข้อมูลขัดข้องกลางงาน งานยังคงอยู่และทำต่อจากแถวแรกที่ยังไม่บันทึก แถวที่บันทึกแล้วรู้ได้จาก `import_id` กับ `row_number` ใน `audit_logs` ซึ่งเขียนใน transaction เดียวกับแถวนั้น แถวที่ผิดจะถูกตรวจซ้ำ
- ทำครั้งละหนึ่งงานทั้งระบบ และแต่ละบัญชีมีงานที่ยังไม่จบได้หนึ่งงาน เมื่อมีแถวที่เขียนสำเร็จ ระบบตั้งคำขอสำรองฐานข้อมูลแบบ debounce ([`internal/backup`](../../backend/internal/backup/README.md))

---

## 3. โครงสร้าง JSON หลัก (Dashboard, Public Snapshot v2 & Errors)

### 3.1 Internal Dashboard & Public Snapshot (`schema_version: 2`, ตัด EU Threshold & LLM ออกตาม Q5)

| ส่วน | สถานะ | หลักฐาน |
|---|---|---|
| Internal `GET /api/v1/dashboard` | **IMPLEMENTED** | [`dashboard/handler.go`](../../backend/internal/dashboard/handler.go), [`aggregator.go`](../../backend/internal/dashboard/aggregator.go) (`SchemaVersion = 2`) |
| Public Snapshot v2 (manifest + `versions/<id>.json`, ยอดสรุปทุกขนาดกลุ่มไม่ปกปิด) | **IMPLEMENTED (CLI `agriscan snapshot publish`, ไม่มี route HTTP)** | [`internal/snapshot`](../../backend/internal/snapshot/README.md) สร้าง payload จาก `dashboard.BuildSections` ชุดเดียวกับ Internal โดยไม่ปกปิดกลุ่มเล็ก (มติ 27 ธันวาคม 2026) และ `scripts/ci/snapshot.py` ตรวจก่อนเผยแพร่ · ฝั่ง Frontend มีตัวอ่านและตรวจ SHA-256 ที่ [`snapshotApi.ts`](../../frontend/src/features/dashboard/snapshotApi.ts) (อ่านจาก `VITE_SNAPSHOT_URL`, ไม่ใช่ API ของ Go) Zod schema ตรงกับไฟล์ที่คำสั่งนี้เขียนและปฏิเสธฟิลด์ที่ไม่รู้จัก |
| การปกปิดกลุ่ม `< 5` ใน Internal Dashboard | ไม่มี | Internal ไม่ปกปิด ฟิลด์ `suppressed_count` ใน DTO ไม่ถูกกำหนดค่าจึงเป็น `0` เสมอ (`aggregator.go` `buildRegional`/`buildCommodities`) · ป้าย `n<5` บน Dashboard ภายในเป็นกติกาการแสดงผลของ frontend (`features/dashboard/riskSummary.ts` `MIN_GROUP_SIZE = 5`) ที่ทำให้กลุ่มเล็กจางลงและไม่จัดอันดับเท่านั้น ไม่ได้ซ่อนตัวเลขและไม่ใช่กติกาของไฟล์ snapshot |

- **Internal (`GET /api/v1/dashboard`):** `{ schema_version: 2, data_scope, sections }` โดย `data_scope` คือ scope ของ `dashboard:view_internal` ที่ resolve ได้ (`dashboard/service.go`) ซึ่งปัจจุบันเป็น `lab_all_samples` สำหรับทั้ง 4 บทบาทแล็บ (`openapi.json` `DashboardResponse.data_scope` ประกาศ `enum` เป็น `own_samples` หรือ `lab_all_samples`)
- **Public Manifest (`<SNAPSHOT_URL>/manifest.json`):** `{ schema_version: 2, snapshot_id, generated_at, expires_at, snapshot_url, checksum_sha256 }`
- **Public Snapshot (`<SNAPSHOT_URL>/versions/<id>.json`):** `{ schema_version: 2, snapshot_id, generated_at, data_through, expires_at, sections, weather }` (`payload.go` `Payload` — `data_through` เป็น `*time.Time` ที่ serialize เป็น RFC3339 UTC เช่น `"2026-03-31T00:00:00Z"` หรือ `null` และ `weather` เป็น `json.RawMessage`)
- **โครงสร้าง `sections` ที่ใช้ร่วมกัน** (`dashboard.Sections` ใน `aggregator.go` ใช้ชนิดเดียวกันทั้ง Internal และ Public Snapshot):
  - `filter_options`: `{ commodities[], regions[], provinces[], date_range: { from, to } | null }` (`from`/`to` เป็น `YYYY-MM-DD`; `date_range` เป็น `null` เมื่อไม่มีวันเก็บตัวอย่างในขอบเขต)
  - `kpis`: `{ total_samples, positive_samples, positive_pct, provinces_covered, active_toxins_detected }` (object เสมอ ตัวเลขทุกฟิลด์ไม่เป็น `null`)
  - `regional`: `{ provinces: [{ province, region, sample_count, positive_count, positive_pct, dominant_toxin, dominant_commodity }], regions: [{ region, sample_count, positive_count, positive_pct }], suppressed_count }` · `suppressed_count` เป็น int และเป็น `0` เสมอ · `dominant_toxin`/`dominant_commodity` เป็นสตริงไม่เป็น `null` (ค่า `"None"` เมื่อไม่มีสารที่พบ/ชนิดสินค้าในกลุ่มนั้น ตาม `noneLabel` ของ `aggregator.go`)
  - `commodities`: `{ distribution: [{ commodity, sample_count, positive_count, positive_pct }], suppressed_count }` (`suppressed_count` = `0` เสมอ)
  - `toxins`: `{ distribution: [{ toxin_code, label, tested_count, positive_count, positive_pct }] }`
  - `heatmap`: `{ cells: [{ region, commodity, sample_count, positive_count, positive_pct }], regions[], commodities[] }` ทั้ง Internal Dashboard และ Public Snapshot v2 มี `positive_count` (int, จำนวน Sample ใน cell นั้นที่มีสารพิษ `> 0` อย่างน้อยหนึ่งตัว — `HeatmapCell` ใน `aggregator.go`) และ `scripts/ci/snapshot.py` `check_heatmap` บังคับฟิลด์นี้
  - `co_contamination`: `{ summary: { avg_toxins_per_sample, pct_two_plus, pct_three_plus, most_common_pair }, toxins_per_sample: { "1": n, "2": n, "3": n, "4+": n }, intersections: [{ toxins[], sample_count, pct }], network: { nodes: [{ id, label, frequency }], links: [{ source, target, value }] } }` (`summary` เป็น object เสมอ, `most_common_pair` เป็นสตริงไม่เป็น `null` โดยเป็น `"None"` เมื่อไม่มีคู่สาร, `toxins_per_sample` เป็น object ที่มี 4 key `"1"`, `"2"`, `"3"`, `"4+"` ค่าเป็น int — ไม่ใช่ array และไม่เป็น `null`)
  - ตัวเลขสัดส่วน (`positive_pct`, `pct*`, `avg_toxins_per_sample`) เป็น JSON number ตามโครงสร้าง `dashboard.Response` ไม่เป็น `null` เมื่อยอดฐานเป็น 0 โค้ดคืน `0`

<a id="dashboard-counts"></a>

**ฐานนับ KPI ภายใน** เลือก Sample ตามสิทธิ์และตัวกรองก่อน หนึ่ง `sample_id` นับหนึ่งครั้งใน `total_samples` รวม Sample ที่ไม่มีผลตรวจและที่มีแต่ `<LOD` ส่วน `positive_samples` นับเฉพาะ Sample ที่มีผลอย่างน้อยหนึ่งค่า `> 0` (`EXISTS`) และ `positive_pct = 100 × positive_samples / total_samples` เมื่อยอดรวมเป็นศูนย์ให้คืน `0` และคงตัวเลือกสำหรับล้างตัวกรอง ตัวอย่าง 2 Sample ที่ตัวแรกพบสองสารและตัวที่สองมีแต่ `<LOD` ต้องได้ `2`, `1`, `50` ตามลำดับ

<a id="public-privacy"></a>

**Public Snapshot v2 (IMPLEMENTED ใน `internal/snapshot` — กติกาด้านล่างบังคับใช้ตอนสร้างไฟล์ ตามมติเจ้าของ 27 ธันวาคม 2026 ซึ่งแทนที่กติกาเดิมที่ปกปิดกลุ่ม `< 5` และ complementary suppression ตาม Q7)** publisher อ่าน Sample ทั้งแล็บด้วย scope `lab_all_samples` และคำนวณ `sections` ด้วย `dashboard.BuildSections` ชุดเดียวกับ Internal Dashboard (`snapshot/service.go` `sections`) ไฟล์จึงแสดงทุกกลุ่มไม่ว่าจะมีกี่ Sample (รวมกลุ่มที่มี `< 5` Sample) ไม่มีกลุ่มใดถูกเว้นจาก `provinces`, `regions`, `distribution` หรือ `heatmap.cells` และไม่มี complementary suppression `suppressed_count` เป็น `0` เสมอ ตัวเลขยอดรวมและสัดส่วนไม่เป็น `null` เพราะกลุ่มเล็กอีกต่อไป และไฟล์เก็บเฉพาะข้อมูลสรุป ไม่มี `sample_id`, อีเมล/ชื่อ/บัญชีของผู้ใช้ หรือผลตรวจแยกรายตัวอย่าง (`TestServicePublishesEverySmallGroupWithoutSampleOrUserData` ใน `internal/snapshot/service_test.go` ตรวจทั้งสามเงื่อนไขนี้) นอกจากนี้ `scripts/ci/snapshot.py` (`check_sections` และ `verify`) ตรวจก่อนอัปโหลดและผ่าน CloudFront ว่า `suppressed_count == 0`, `kpis` และ `summary` ไม่เป็น `null`, ผลรวมของกลุ่มสอดคล้องกับ KPI และ heatmap มี `positive_count`

ค่า `null` ที่เหลือในไฟล์ snapshot ของ Go มีเฉพาะตามเงื่อนไขต่อไปนี้ (ไม่มี `null` จากขนาดกลุ่ม และ `dominant_toxin`/`dominant_commodity`/`most_common_pair` ไม่ใช่ `null` แต่เป็นสตริง `"None"` เมื่อไม่มีค่า):
- `filter_options.date_range` เป็น `null` เมื่อไม่มี Sample ที่มี `collection_date` ในขอบเขต และเมื่อ `date_range` เป็น `null` ค่า `data_through` จะเป็น `null` ด้วย (`dataThrough` คืน `nil`) หรือถ้า `date_range` ไม่เป็น `null` แต่ `data_through` ยังเป็น `null` ได้ก็ต่อเมื่อ `date_range.to` parse ไม่ผ่าน (`service.go` `dataThrough` — ซึ่งกรณีปกติไม่เกิดเพราะ `date_range` มาจากวันที่ที่ valid)
- `weather` ระดับบนสุดเป็น `null` เมื่อไม่ได้ต่อ weather source (`--weather=false` ทำให้ `weatherSource = nil` ใน `cmd/agriscan/snapshot.go`) หรือเมื่อไม่มีจังหวัดที่เผยแพร่ (`len(provinces) == 0`) ตาม `publicWeather` ใน `service.go` นอกนั้น `weather` เป็น object `{ "status": "fresh" | "stale" | "unavailable", "data": ... }` โดย `weather.data` เป็น `null` เมื่อ `status` เป็น `"unavailable"` (อ่าน weather ไม่สำเร็จ หรือมีจังหวัดแต่ `through`/`data_through` เป็น `null`) ส่วนเมื่อ `weather` เป็น `fresh`/`stale` ฟิลด์วัดใน `data.summary` และ `data.points[]` ที่เป็น `*float64` (`temperature_c`, `relative_humidity_pct`, `precipitation_mm_hour`, `soil_temperature_c`) เป็น `null` ได้เมื่อ NASA ไม่มีค่านั้น ส่วน `precipitation_total_mm` เป็น `float64` ไม่เป็น `null` (`weather/coords.go`)

ตัวอย่าง `sections` และ `weather` ด้านล่างเป็นผลลัพธ์จริงจาก `agriscan snapshot publish --out-dir ... --weather=false` เมื่อมี Sample 4 รายการใน Bangkok (`region = Central`): 3 รายการเป็น Rice และ 1 รายการเป็น Maize (`collection_date = 2026-03-10` ทุกรายการ, ผลบวก 2 รายการ) กลุ่ม `Maize` มี `sample_count = 1` (`< 5`) ก็ยังปรากฏพร้อม `positive_count`, `positive_pct` และอยู่ใน `heatmap.cells` และกลุ่ม `Bangkok` ขนาด 4 ก็แสดงครบ `weather` เป็น `null` เพราะปิด weather ตอน publish

```json
{
  "sections": {
    "filter_options": {"commodities": ["Maize", "Rice"], "regions": ["Central"], "provinces": ["Bangkok"], "date_range": {"from": "2026-03-10", "to": "2026-03-10"}},
    "kpis": {"total_samples": 4, "positive_samples": 2, "positive_pct": 50, "provinces_covered": 1, "active_toxins_detected": 2},
    "regional": {
      "provinces": [
        {"province": "Bangkok", "region": "Central", "sample_count": 4, "positive_count": 2, "positive_pct": 50, "dominant_toxin": "AFB1", "dominant_commodity": "Rice"}
      ],
      "regions": [{"region": "Central", "sample_count": 4, "positive_count": 2, "positive_pct": 50}],
      "suppressed_count": 0
    },
    "commodities": {
      "distribution": [
        {"commodity": "Rice", "sample_count": 3, "positive_count": 1, "positive_pct": 33.3},
        {"commodity": "Maize", "sample_count": 1, "positive_count": 1, "positive_pct": 100}
      ],
      "suppressed_count": 0
    },
    "toxins": {
      "distribution": [
        {"toxin_code": "AFB1", "label": "Aflatoxin B1", "tested_count": 3, "positive_count": 2, "positive_pct": 66.7},
        {"toxin_code": "DON", "label": "Deoxynivalenol", "tested_count": 1, "positive_count": 1, "positive_pct": 100},
        {"toxin_code": "OTA", "label": "Ochratoxin A", "tested_count": 1, "positive_count": 0, "positive_pct": 0}
      ]
    },
    "heatmap": {
      "cells": [
        {"region": "Central", "commodity": "Maize", "sample_count": 1, "positive_count": 1, "positive_pct": 100},
        {"region": "Central", "commodity": "Rice", "sample_count": 3, "positive_count": 1, "positive_pct": 33.3}
      ],
      "regions": ["Central"], "commodities": ["Maize", "Rice"]
    },
    "co_contamination": {
      "summary": {"avg_toxins_per_sample": 1.5, "pct_two_plus": 50, "pct_three_plus": 0, "most_common_pair": "AFB1 + DON"},
      "toxins_per_sample": {"1": 1, "2": 1, "3": 0, "4+": 0},
      "intersections": [
        {"toxins": ["AFB1"], "sample_count": 1, "pct": 50},
        {"toxins": ["AFB1", "DON"], "sample_count": 1, "pct": 50}
      ],
      "network": {
        "nodes": [{"id": "AFB1", "label": "Aflatoxin B1", "frequency": 2}, {"id": "DON", "label": "Deoxynivalenol", "frequency": 1}],
        "links": [{"source": "AFB1", "target": "DON", "value": 1}]
      }
    }
  },
  "weather": null
}
```

เผยแพร่ไฟล์ v2 ใต้ prefix `v2` ให้ตัวอ่านกับ workflow ตรวจทั้ง manifest และ payload รุ่นเดียวกัน [การเผยแพร่ครั้งแรก](../TechStack/Infrastructure.md#snapshot-cutover)

### 3.2 Error Catalog (`application/problem+json`)

| HTTP | `code` | ความหมาย / ที่มาในโค้ด |
|---|---|---|
| `400` | `VALIDATION_ERROR` | พารามิเตอร์/JSON/multipart ผิดรูปแบบ, enum/`sort`/วันที่ผิด, ค่า filter เกิน `SAMPLES_MAX_FILTER_VALUES`, XLSX Export เกิน 10,000 แถว, OAuth state ผิด · ใช้เป็น `code` ระดับแถวใน `failed_rows` ด้วย (เช่น ความยาวเกิน) |
| `401` | `MISSING_TOKEN` | Guest เรียก route ที่ต้องมีสิทธิ์ (`rbac.Require`/service) หรือ refresh ไม่มี cookie |
| `401` | `INVALID_TOKEN` | header `Authorization` ผิดรูปแบบ, access/refresh token หมดอายุ, session จบแล้ว หรือ `token_version` ไม่ตรง (ฐานข้อมูลล้มเหลวเป็น `503` ไม่ใช่ `401`) |
| `401` | `INVALID_CREDENTIALS` | อีเมล/รหัสผ่านผิด |
| `401` | `TEMPORARY_PASSWORD_EXPIRED` | รหัสผ่านชั่วคราวถูกต้องแต่เกิน 72 ชั่วโมง ให้ Administrator reset |
| `403` | `PASSWORD_CHANGE_REQUIRED` | session ที่ยังใช้รหัสชั่วคราวเรียก route นอก `/api/v1/auth/` |
| `403` | `INSUFFICIENT_PERMISSION` | เข้าสู่ระบบแล้วแต่ไม่มี Action (`rbac.Require` หรือ `requireModeScope` ของ Import ที่ขาด action เฉพาะโหมด) เช่น `user` ที่มีเฉพาะ `homepage:view_public`/`dashboard:view_public` เมื่อเรียก route งานแล็บ (รวม `/api/v1/imports`, `/imports/preview`, `/import-templates` ที่ guard ตอบ code นี้ก่อนอ่าน upload เมื่อ role นำเข้าอะไรไม่ได้เลย โดย POST ถูก IP rate limit ก่อน guard จึงได้ `429` ก่อนได้ถ้าเกินโควตา) · รวม `POST /import-templates` ที่มีรหัสนอกขอบเขตหรือไม่พบ · ส่วน `/api/v1/users*` และ `/api/v1/audit-logs` คืน code นี้แก่บทบาทอื่นที่ไม่ใช่ Administrator |
| `403` | `SCOPE_FORBIDDEN` | Sample นอกขอบเขต `own_samples` ที่ตรวจ `CanAccessOwner`/`LockSample` เช่น `PATCH /samples/{id}` ของ `research_assistant` บน Sample ของบัญชีอื่น (list/detail/export/dashboard/weather ใช้ `lab_all_samples` สำหรับทั้ง 4 บทบาทแล็บจึงไม่เกิดเพราะรหัสเป็นของคนอื่น แต่ export/dashboard/weather และ filter-options ยังคืน code นี้แบบ fail-closed เมื่อ scope ใช้ไม่ได้ และ detail/export/`POST /sample-deletions` คงการตรวจ scope ไว้ในโค้ด) · ใน Import `SCOPE_FORBIDDEN` เป็น `code` ระดับแถวใน `failed_rows` (`mode=update` ตอน Preview และ `update`/`overwrite` ตอนบันทึกของ `research_assistant`) ไม่ใช่ HTTP status ของคำขอ |
| `403` | `ORIGIN_VERIFY_FAILED` | ไม่ผ่าน `X-Origin-Verify` |
| `408` | `UPLOAD_TIMEOUT` | ไฟล์ของ `POST /imports/preview` หรือ `POST /imports` มาไม่ทัน `UploadReadTimeout` (ค่าเริ่มต้น 75 วินาที นับจากเริ่มรับไฟล์) |
| `409` | `DUPLICATE_SAMPLE_ID`, `VERSION_CONFLICT`, `PROCESS_STEP_OUT_OF_ORDER`, `PROCESS_COMPLETE`, `PROCESS_AT_START` | `POST /samples` ใช้ `sample_id` ที่มีอยู่แล้ว · `PATCH /samples/{sample_id}` หรือ `POST …/process-steps` หรือ `POST …/process-step-reversals` ส่ง `updated_at` ที่ไม่ตรงกับปัจจุบัน · `POST …/process-steps` ขอขั้นที่ไม่ใช่ขั้นถัดไป หรือครบทุกขั้นแล้ว · `POST …/process-step-reversals` ขอขั้นที่ไม่ใช่ขั้นล่าสุด หรือขอถอย `registered` |
| `422` | `SAMPLE_INVALID` | ค่าใน `POST`/`PATCH /samples` ไม่ผ่านการตรวจ มี `errors[]` ระดับฟิลด์ เช่น `INVALID_ENUM` (จังหวัดไม่รู้จัก), `REGION_MISMATCH` (ภูมิภาคไม่ตรงจังหวัด หรือส่ง `region` อย่างเดียวใน `PATCH`) (ดู 2.2) |
| `404` | `USER_NOT_FOUND` | ไม่พบบัญชีตาม `id` |
| `409` | `SELF_CHANGE_FORBIDDEN`, `USER_HAS_ACTIVITY` | กติกาจัดการบัญชี (ดู [2.3](#accounts)) · `VERSION_CONFLICT` ใช้กับ `PATCH /users/{id}` ด้วย |
| `422` | `ACCOUNT_INVALID`, `PASSWORD_INVALID`, `USER_INVALID` | ค่าบัญชีไม่ผ่านการตรวจ มี `errors[] { field, code, message }` |
| `400` | `RESET_LINK_INVALID` | ลิงก์ตั้งรหัสผ่านใหม่ใช้แล้ว หมดอายุ ถูกแทนด้วยลิงก์ใหม่ หรือบัญชีเปลี่ยนไปหลังขอ |
| `404` | `RESOURCE_NOT_FOUND`, `NO_RECORDS_TO_EXPORT` | ไม่พบ `sample_id` · `POST /sample-deletions` มีรหัสใน `sample_ids` ไม่พบอย่างน้อยหนึ่งรหัส (ไม่ลบอะไรเลย และ `errors[]` ระบุทุกรหัสที่ขาด) · ตัวกรอง Export ได้ 0 แถว |
| `413` | `FILE_TOO_LARGE` | ไฟล์/คำขออัปโหลดเกินขีดจำกัด หรือประมาณขนาดรายงานข้อผิดพลาดเกิน (`defaultMaxReportCost` 208 MiB) |
| `422` | `INVALID_FILE_FORMAT` | นามสกุลไม่ใช่ `.csv`/`.xlsx`, ไฟล์ว่าง/เสีย, ขาดหัวคอลัมน์บังคับ (`sample_id`; โหมด `create` ต้องมี `sub_type`, `province`) |
| `409` | `IMPORT_IN_PROGRESS` | `POST /imports` ขณะที่งานนำเข้าก่อนหน้าของบัญชีเดียวกันยังไม่จบ |
| `422` | `PREVIEW_INVALID` | หลักฐานยืนยัน `create` ใช้กับคำขอนี้ไม่ได้ ให้ Preview ไฟล์เดิมหรือไฟล์ที่แก้แล้วอีกครั้ง |
| `429` | `RATE_LIMIT_EXCEEDED` | เกิน rate limit ต่อ IP หรือจำนวนงาน Import/Export พร้อมกัน (แนบ `Retry-After`) ยกเว้น `GET /auth/google/*` ซึ่งได้ `302 /?signin_error=RATE_LIMIT_EXCEEDED` |
| `500` | `INTERNAL_ERROR` | panic recovery (ใน `failed_rows` ใช้กับความล้มเหลวตอนบันทึกแถว) |
| `503` | `SERVICE_UNAVAILABLE` | PostgreSQL ไม่พร้อม (login/refresh/Bearer ตรวจ session ล้มเหลวโดยไม่ทำให้ผู้ใช้หลุด; refresh ไม่ล้าง cookie), เพิกถอน session ใน DB ไม่ได้ (logout) หรือข้อผิดพลาดภายในที่ไม่ได้จัดประเภท |

**`code` ระดับแถวใน `failed_rows[]`** (คืนใน `200` ของ Preview และใน `200` ของ `GET /imports/{id}` เมื่องานจบ ส่วน `POST /imports` ตอบ `202`): `MISSING_REQUIRED_FIELD`, `INVALID_ENUM` (รวมจังหวัดไม่รู้จัก), `REGION_MISMATCH`, `INVALID_DATE`, `INVALID_TOXIN_VALUE`, `INVALID_COLUMN_COUNT`, `INVALID_TEXT`, `RESERVED_SAMPLE_ID`, `DUPLICATE_IN_FILE`, `NO_UPDATABLE_FIELDS`, `VALIDATION_ERROR`, `SCOPE_FORBIDDEN`, `DUPLICATE_REQUIRES_CONFIRMATION`, `INTERNAL_ERROR` (`ingestion/parser.go`, `ingestion/service.go`) แต่ละรายการมี `row_number`, `sample_id`, `code`, `import_error` (อังกฤษ คงไว้ให้โปรแกรมที่อ่าน) และ `raw_row` และเมื่อรู้ต้นเหตุมี `field` (ชื่อคอลัมน์ตามสัญญา หรือรหัสสารพิษ), `value` (ค่าที่อ่านได้) และ `expected[]` (ค่าที่ใช้ได้ ภูมิภาคที่ถูกของจังหวัด ขีดจำกัดความยาว เลขแถวแรกที่ซ้ำ หรือจำนวนช่องของหัวตาราง) แถวที่เก็บไว้ก่อนมีสมาชิกใหม่ยังอ่านได้ หน้าเว็บใช้ `code` กับสมาชิกใหม่ประกอบข้อความไทยหรืออังกฤษที่บอกวิธีแก้ และถ้าไม่รู้จักรหัสหรือแถวเก่ายังไม่มีสมาชิกใหม่ ให้แสดง `import_error`

ดูรายละเอียดการอิมพลีเมนต์รายโมดูลได้ที่: [`platform`](../../backend/internal/platform/README.md) · [`rbac`](../../backend/internal/rbac/README.md) · [`auth`](../../backend/internal/auth/README.md) · [`samples`](../../backend/internal/samples/README.md) · [`ingestion`](../../backend/internal/ingestion/README.md) · [`export`](../../backend/internal/export/README.md)

---

## 4. CSV / XLSX File Contract (Template ↔ Import ↔ Export)

ทั้ง Template, ตัวอ่าน Import และไฟล์ Export ใช้ **Canonical Columns ชุดเดียวกัน** โดยแม่แบบ `create` มีเฉพาะ 13 คอลัมน์รายละเอียดตัวอย่าง (ไม่มีคอลัมน์สารพิษ ผู้ใช้เพิ่มคอลัมน์สารพิษด้วยรหัสเองเมื่อมีผลตรวจ) และแม่แบบ `update` มี `sample_id`, `screening_result` + 40 คอลัมน์สารพิษ ส่วนไฟล์ `create` ที่มีคอลัมน์สารพิษยังรับได้ตามปกติ

**ข้อความที่ spreadsheet จะอ่านเป็นสูตร:** ไฟล์ Export `.csv` เติม `'` หน้าค่าที่ขึ้นต้นด้วย `= + - @` (หรือ TAB/ขึ้นบรรทัดใหม่) และตัวอ่าน Import ถอด `'` นั้นออก ทั้ง `.csv` และ `.xlsx` (ไฟล์ CSV ที่เปิดแล้วบันทึกเป็น XLSX ยังมี `'` ติดอยู่) ค่าที่พิมพ์เองเป็น `'-ABC` จึงเข้าระบบเป็น `-ABC`

ตัวอย่างไฟล์ลงทะเบียนของนักวิจัย A ด้านล่างยกมาด้วยคอลัมน์ `AFB1`, `DON` และ `OTA` ที่เพิ่มเอง ช่อง `OTA` มีอยู่ในไฟล์และเว้นว่าง จึงบันทึกเป็น `<LOD`

```csv
sample_id,food_feed_type,sub_type,region,province,district,collection_date,purpose,sample_type,AFB1,DON,OTA
LAB-2026-001,food,Rice,Central,Bangkok,Chatuchak,2026-05-12,research,field,7.5,500,
```

ตัวอย่างไฟล์อัปเดตของ Admin หลังนำเข้าชุดนี้แล้ว `DON` และ `OTA` ของ A ยังมีค่าเดิม

```csv
sample_id,AFB1
LAB-2026-001,8
```

| หัวตารางมาตรฐาน | โหมด `create` | โหมด `update` | Export | กติกาและค่าที่รองรับ |
|---|---|---|---|---|
| `sample_id` | **บังคับ** | **บังคับ** | **มี** | ห้ามขึ้นต้นด้วย `TEST-` (ไม่แยกตัวพิมพ์), ≤ 64 ตัวอักษร, ไม่ซ้ำในไฟล์ (`DUPLICATE_IN_FILE`), คงอักขระตรงต้นฉบับทุกตัว (ยกเว้น `'` ที่กติกา CSV ด้านบนเติมไว้) |
| `food_feed_type` | ตัวเลือก | — | **มี** | `food` \| `feed` · หัว `Food / Feed` ของไฟล์ส่งออกเดิมเข้าช่องนี้ · `-`, `null` และ `undefined` นับเป็นว่าง |
| `sub_type` | **บังคับ** | — | **มี** | ชนิดสินค้า (เช่น `Rice`, `Maize`) · `-`, `null` และ `undefined` นับเป็นว่าง แล้วรายงาน `MISSING_REQUIRED_FIELD` |
| `province` | **บังคับ** | — | **มี** | จังหวัด เช่น `Bangkok` (`province` ≤ 100 ตัวอักษร) หากขาดให้รายงานแถวนั้น · `-`, `null` และ `undefined` นับเป็นว่าง แล้วรายงาน `MISSING_REQUIRED_FIELD` โหมด `create` ตรวจด้วย `locations.Validate` เหมือนฟอร์ม: จังหวัดไม่รู้จัก → `INVALID_ENUM` รับชื่อไทยและชื่อเรียกอื่น และเก็บชื่อ canonical ภาษาอังกฤษ โหมด `update` ไม่แตะตำแหน่ง |
| `region` | ตัวเลือก | — | **มี** | ไม่มีคอลัมน์หรือช่องว่าง รวม `-`, `null` และ `undefined` = ใช้ภูมิภาคของจังหวัดจากแคตตาล็อกเดียวกับฟอร์ม (`locations`) หากกรอก ต้องตรงกับจังหวัด ไม่เช่นนั้น `REGION_MISMATCH` (`region` ≤ 100 ตัวอักษร) รับชื่อไทยและชื่อเรียกอื่น และเก็บชื่อ canonical ภาษาอังกฤษ โหมด `update` ไม่แตะตำแหน่ง |
| `district` | ตัวเลือก | — | **มี** | อำเภอ/เขต (`district` ≤ 100) · `-`, `null` และ `undefined` นับเป็นว่าง |
| `collection_date` | ตัวเลือก | — | **มี** | `YYYY-MM-DD` · ว่าง = `NULL` และ Export เป็นช่องว่าง `""` (ห้าม `"null"`) · ในไฟล์นำเข้า `-`, `null` และ `undefined` (ไม่แยกตัวพิมพ์ มีช่องว่างรอบได้) นับเป็นว่าง |
| `purpose`, `sample_type`, `processing_type` | ตัวเลือก | — | **มี** | `research\|customer` · `field\|market\|storage\|export` · `raw\|dried\|milled\|processed\|fermented` · `-`, `null` และ `undefined` นับเป็นว่าง |
| `collected_by`, `additional_info` | ตัวเลือก | — | **มี** | รองรับภาษาไทย, `,` และ `"` (RFC 4180 escaping) · `-`, `null` และ `undefined` นับเป็นว่าง |
| `screening_result` | ตัวเลือก | ตัวเลือก | **มี** | `positive` \| `negative` (ค่าอื่น เช่น `Maybe` หรือ `-` ปฏิเสธเป็นแถวผิด เพราะ `-` อาจหมายถึงผลลบ) |
| **คอลัมน์สารพิษ (Catalog 41 รายการใน `toxins.go` = 40 สารที่ใช้ในแม่แบบ + `UNKNOWN`)** เช่น `AFB1`, `DON`, `FB1`, `ZEA`, `OTA`, `T-2`, … | ตัวเลือก | ตัวเลือก | **มีเฉพาะสารที่มีผลอย่างน้อยหนึ่งแถวในชุดที่ส่งออก** (เรียงตามลำดับ Catalog, `UNKNOWN` อยู่ท้าย) | หน่วย `ug/kg` รับค่าทศนิยม finite ที่ `>= 0` ตามความละเอียดของไฟล์และขอบเขต PostgreSQL `NUMERIC` ช่องว่างในคอลัมน์ที่มีอยู่, `LOD`, `<LOD`, `ND`, `BDL`, `<x` บันทึกเป็น `0` พร้อม `is_below_lod=true` และส่งออกเป็น `"<LOD"` ค่าเลข `0` จริงคง flag เป็น `false` · `-`, `null`, `undefined`, `N/A` และ `#VALUE!` ไม่ใช่ `<LOD` จึงปฏิเสธเป็น `INVALID_TOXIN_VALUE` |
| `status` | ระบบกำหนด | ระบบอัปเดตตามผลตรวจ | **มี** | คง `flagged` เมื่อได้รับผลเพิ่มเติม · หัวคอลัมน์ที่ไม่รู้จัก (รวม `status`, `recorded_by`, `received_at`) ถูกละเว้นตอน Import |
| `recorded_by`, `received_at` | ระบบกำหนดตอนลงทะเบียน | คงเจ้าของและเวลารับเดิม | **มี** | ทั้งสองช่องอ่านอย่างเดียวในไฟล์ ผู้แก้ผลล่าสุดอยู่ใน `updated_by_id` ของฐานข้อมูล |

ตัวอ่านแปลงค่าจากข้อความทศนิยมที่ไฟล์เก็บโดยตรง รายงานค่าที่เกินช่วงที่เก็บได้ใน `failed_rows` CSV ส่งเลขทศนิยมเต็ม ส่วน XLSX ใช้ cell ตัวเลขเมื่ออ่านกลับได้ค่าเดิมภายในความละเอียดของ Excel หากเกินให้ใช้ cell ข้อความทศนิยม เช่น `0.00001` ต้องกลับมาเป็นค่าเดียวกันและยังนับ Positive เมื่อไฟล์ `update` ไม่มีหัวคอลัมน์ `DON` ให้คงผล `DON` เดิม

- **หัวตาราง LC-MS/MS (`US-IMP-02`):** CSV และ XLSX รองรับหัวแถวเดียว เช่น `AFB1 (µg/kg)` และหัวสองแถวที่ใช้ `Final Conc.` หรือ `Final Concentration` ระบบตรวจหัวแถวที่ 2 จากป้ายตัวอย่างคู่กับป้ายใต้หัวสารพิษ หรือจากกลุ่มสารพิษที่มีป้ายและมีข้อความอย่างน้อยสองช่องโดยช่องแรกเป็นข้อความ หัวกลุ่มต่อกันได้ด้วยช่องหัวที่ว่างหรือหัวที่ซ้ำติดกัน ถ้ามีตัวเลขใต้หัวสารพิษแม้ช่องเดียว แถวนั้นเป็นข้อมูล ส่วนช่องว่าง เครื่องหมายต่ำกว่า LOD เครื่องหมายว่าไม่มีค่า (เช่น `-`, `N/A`) และชื่อหัวเดิมที่เขียนซ้ำ ไม่นับเป็นป้าย (เกณฑ์ครบอยู่ที่ [หัวตารางแถวเดียวและสองแถว](../../backend/internal/ingestion/README.md#4-กติกา-domain-security-และ-parser-limits)) หน่วยที่รองรับคือ `ug/kg`, `µg/kg` (ทั้ง µ และ μ), `ng/g` และ `ppb` จะเขียนหน่วยในวงเล็บหรือข้างชื่อโดยตรงก็ได้ และละหน่วยได้ ตัวเลขถูกเก็บโดยไม่มีการแปลงหน่วย หากหัวสองแถวของเครื่องมีหัวกลุ่มสารพิษแต่ไม่มีคอลัมน์ความเข้มข้นที่รองรับ ทั้งสองโหมดตอบ `422 INVALID_FILE_FORMAT` พร้อม `missing_columns: ["Final Conc."]` กลุ่มสารพิษที่ไม่ได้นำเข้าในไฟล์ที่ผ่านจะแจ้งใน `ignored_columns`
- **Preview ของช่องว่างและคอลัมน์ที่ถูกละเว้น:** `blank_toxin_cells` นับช่องสารพิษว่างหรือมีแต่ช่องว่างในแถวที่อยู่ใน `valid_rows` (ไม่นับแถวผิด รหัสไม่พบ หรือนอกขอบเขต; เครื่องหมาย `LOD`/`<LOD`/`ND`/`BDL`/`<x` และ `0` ไม่ถือว่าว่าง; คอลัมน์สารพิษซ้ำนับเฉพาะคอลัมน์ที่ใช้ค่า) `ignored_columns` คืนหัวคอลัมน์ตามที่เขียนในไฟล์ซึ่งมีค่าไม่ถูกนำเข้า (ชื่อไม่รู้จักหรือสะกดผิด รวมหัวที่ไม่มีอักษร a-z หรือตัวเลข คอลัมน์ของอีกโหมด คอลัมน์ที่ซ้ำกันของรายละเอียด สารพิษ หรือรหัสตัวอย่าง) ต่อท้ายด้วยคอลัมน์ไร้หัวที่มีค่าหลังตัดช่องว่างในแถวข้อมูลอย่างน้อยหนึ่งแถว รวมถึงแถวที่ไม่ผ่าน เรียงตามตำแหน่งและแสดงครั้งเดียวต่อคอลัมน์ ใช้ชื่อ `col_N` เดียวกับ `raw_row` (นับ `N` จาก 1 และเติมตัวต่อท้ายเมื่อชื่อชนกัน) โดยไม่นับช่องหัวว่างที่เป็นส่วนต่อของกลุ่ม ไฟล์หัวสองแถวนับทั้งกลุ่ม (คอลัมน์รายละเอียดที่ซ้ำแจ้งด้วยชื่อของคอลัมน์นั้นเอง) จึงไม่รายงาน `RT` ที่อยู่ข้าง `Final Conc.` ที่นำเข้า · ช่องใต้คอลัมน์ที่โหมด `update` ไม่นำเข้าไม่ตรวจค่าและไม่ทำให้แถวไม่ผ่าน (ดู `parser.go`) · ไคลเอนต์ควรแสดงทั้งสองค่าและให้ผู้ใช้ยืนยัน `blank_toxin_cells` ก่อนส่ง `POST /imports` เซิร์ฟเวอร์ไม่บังคับ
- **CSV Encoding:** UTF-8 พร้อม BOM (`\xEF\xBB\xBF`) เพื่อให้เปิดภาษาไทยใน Microsoft Excel ไม่เพี้ยน ตัวอ่าน Import ตัด BOM ก่อนอ่าน
- **คอลัมน์ Export (ตามลำดับ):** `sample_id, food_feed_type, sub_type, region, province, district, collection_date, purpose, sample_type, processing_type, collected_by, additional_info, screening_result, status, recorded_by, received_at` แล้วตามด้วยคอลัมน์สารพิษ (`export/writer.go` `metadataColumns`) XLSX ใช้ชีต `Sheet1` และเขียนแบบ stream
- **หัวคอลัมน์ Import:** จับคู่แบบไม่สนตัวพิมพ์/ช่องว่าง/ขีด มี alias เช่น `sample`/`sample_code`, `commodity`→`sub_type`, `Food / Feed`→`food_feed_type`, `date_of_collection`→`collection_date`, `result`→`screening_result` คอลัมน์ที่ไม่รู้จักถูกละเว้น แถวที่ทุกช่องว่างหลังตัดช่องว่างถูกข้าม ไม่ว่าจะอยู่เหนือหัวตาราง ระหว่างหัวตารางสองแถว หรือใต้หัวตาราง โดย `row_number` ยังเป็นเลขแถวของไฟล์ ไฟล์ที่มีแต่แถวว่างถูกปฏิเสธ Import อ่านชีตแรกของ XLSX เท่านั้น จำกัดขนาด unzip 50 MiB (XML ของ worksheet หรือ shared strings ที่เกิน 32 MiB พักลงไฟล์ชั่วคราว) ไฟล์ส่งออก CSV/XLSX ของระบบเดิมนำเข้าโหมด `create` ได้โดยไม่ต้องแก้หัว และหน้า Review ยังรายงานคอลัมน์ที่ไม่ได้ใช้ (`Received At`, `Status`, `Risk Level`, `Recorded By`, `Last Updated By`) ในทุกช่องรายละเอียดตัวอย่าง ยกเว้น `sample_id` ค่า `-`, `null` และ `undefined` นับเป็นว่าง ไม่แยกตัวพิมพ์และมีช่องว่างรอบได้ ช่องบังคับที่ว่างด้วยค่านี้ได้ `MISSING_REQUIRED_FIELD` ส่วน `screening_result` และช่องสารพิษยังตรวจตามเดิม
- **ขีดจำกัด Export:** ≤ 1000 รหัสต่อคำขอ, XLSX ≤ 10,000 แถว, CSV ไม่จำกัดแถว (stream)
- **Failed Rows Download (`US-IMP-03`):** `failed_rows[]` มี `row_number`, `sample_id`, `code`, `import_error`, `raw_row` และเมื่อรู้ต้นเหตุมี `field`, `value`, `expected` เฉพาะแถวจากไฟล์ที่ผู้ใช้ส่ง หน้า Import ใช้ข้อมูลนี้ทำ CSV เพื่อให้ผู้ใช้หาตำแหน่งที่ต้องแก้ในไฟล์ต้นฉบับ คอลัมน์ของรายงานคงเดิม และ `import_error` ใน CSV เป็นข้อความเดียวกับที่หน้าแสดงในภาษาของหน้า ส่วนรหัสไม่พบและยอดข้ามแสดงใน UI ตามฟิลด์ที่ API มี
