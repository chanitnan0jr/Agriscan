# Data Dictionary (AgriScan Pro รุ่น Rewrite MVP)

พจนานุกรมข้อมูลของ PostgreSQL 16 ทั้ง 10 ตาราง สถานะ **IMPLEMENTED** — ที่มา: [`backend/db/migrations/00001_initial_schema.sql`](../../backend/db/migrations/00001_initial_schema.sql) และ [`00002_samples_received_at_indexes.sql`](../../backend/db/migrations/00002_samples_received_at_indexes.sql) และ [`00003_sample_process_logs.sql`](../../backend/db/migrations/00003_sample_process_logs.sql) และ [`00004_users_temporary_password.sql`](../../backend/db/migrations/00004_users_temporary_password.sql) และ [`00005_audit_log_indexes.sql`](../../backend/db/migrations/00005_audit_log_indexes.sql) และ [`00006_process_log_performed_by.sql`](../../backend/db/migrations/00006_process_log_performed_by.sql) และ [`00007_import_jobs.sql`](../../backend/db/migrations/00007_import_jobs.sql) และ [`00008_user_sessions.sql`](../../backend/db/migrations/00008_user_sessions.sql) และ [`00009_legacy_roles.sql`](../../backend/db/migrations/00009_legacy_roles.sql) และ [`00010_password_resets.sql`](../../backend/db/migrations/00010_password_resets.sql) · ผู้เขียน/ผู้อ่านสรุปจาก `backend/internal/*/store.go` · [ERD](./README.md) · [schema.sql](./schema.sql) · [Database Tech Stack](../TechStack/Database.md)

คำย่อ: **W** = ผู้เขียน (module ที่ INSERT/UPDATE) · **R** = ผู้อ่าน · ความหมายที่ยืนยันจากโค้ดไม่ได้ระบุ `NEEDS CONFIRMATION`

---

## 1. กติกาโดเมนและจุดที่บังคับ (Rule Enforcement Map)

| กติกา | บังคับที่ DB | บังคับที่โค้ด |
|---|---|---|
| ความเข้มข้นเก็บเป็นทศนิยมแม่นยำ ไม่ผ่าน `float64` | `mycotoxin_results.value NUMERIC` (ไม่กำหนด scale) | ส่งค่าเป็น string แล้ว cast `$3::numeric[]` ใน [`samples/store_write.go`](../../backend/internal/samples/store_write.go) (`UpsertResults`, ใช้ร่วมกับ Import); parse ด้วย [`samples/decimal.go`](../../backend/internal/samples/decimal.go) `ParseToxinCell` |
| ค่าต้องไม่ติดลบและจำกัด | `CHECK (value >= 0 AND value < 'Infinity'::numeric)` | `ErrInvalidToxinValue` ใน `samples/decimal.go` |
| `is_below_lod = TRUE` ต้องมี `value = 0` | `chk_below_lod_zero CHECK (NOT is_below_lod OR value = 0)` | ช่องว่าง/`LOD`/`<LOD`/`ND`/`BDL`/`<x` → `0, true`; เลข `0` ตรง ๆ → `0, false` ใน `ParseToxinCell` |
| Positive = `concentration_ug_kg > 0 AND is_below_lod = FALSE` (DB ใช้คอลัมน์ `value`) | partial index `WHERE value > 0`; `chk_below_lod_zero` ทำให้ `value > 0` หมายถึง `is_below_lod = FALSE` เสมอ | Dashboard ใช้ `FILTER (WHERE mr.value > 0 AND NOT mr.is_below_lod)` ใน [`dashboard/store.go`](../../backend/internal/dashboard/store.go) |
| ห้าม `sample_id` ขึ้นต้น `TEST-` (ไม่สนตัวพิมพ์) | `CHECK (sample_id !~* '^TEST-')` บน `samples` | parser คืน `RESERVED_SAMPLE_ID` ที่ [`ingestion/parser.go`](../../backend/internal/ingestion/parser.go) (`strings.HasPrefix(strings.ToUpper(...), "TEST-")`) |
| `collection_date` ไม่เติมอัตโนมัติ | คอลัมน์ `DATE NULL` ไม่มี default | parser ส่ง `*time.Time` เฉพาะเมื่อเซลล์มีค่า (`assignOptionalDate`) ไม่ใช้วันที่นำเข้าหรือรหัสตัวอย่าง |
| ขอบเขต `own_samples` (`recorded_by_id = actor.UserID`) | ไม่มี RLS; มีเพียง index `idx_samples_owner_*` | `BuildWhere` ใน [`samples/query.go`](../../backend/internal/samples/query.go) เติมเงื่อนไข `s.recorded_by_id = actor` เมื่อ scope เป็น `own_samples` (และ `TRUE` เมื่อ `lab_all_samples` — list/export/dashboard/weather ของทั้ง 4 บทบาทแล็บใช้ `lab_all_samples`) และเติมเงื่อนไขเดียวกันเมื่อคำขอส่ง `recorded_by=me` แม้ scope เป็น `lab_all_samples`; งานเขียนใช้ `ScopeFilter.CanAccessOwner` ผ่าน `LockSample` เช่น `lockSampleForMutation` ใน [`ingestion/store.go`](../../backend/internal/ingestion/store.go) (`sample:edit`/`sample:import_results` ของ `research_assistant` ใช้ `own_samples`); นโยบาย Role × Action ใน `internal/rbac/policy.go` |
| Export แสดง `<LOD` สำหรับ `is_below_lod = TRUE` | — | `BelowLODText` ใน [`export/writer.go`](../../backend/internal/export/writer.go) |
| Session revoke ทันที | แถวใน `user_sessions` (อุปกรณ์เดียว) และ `users.token_version INT NOT NULL DEFAULT 1` (ทั้งบัญชี) | ทุก request อ่านบัญชีผ่าน `GetSessionUser` ใน [`auth/store.go`](../../backend/internal/auth/store.go) ซึ่งไม่คืนแถวเมื่อ session จบแล้ว จากนั้น `AuthenticateToken` เทียบ `token_version` |
| Role ที่เก็บใน DB | `CHECK (role IN ('administrator','head_researcher','researcher','research_assistant','user'))` (`users_role_check` ขยายจาก 2 ค่าเดิมโดย `00009_legacy_roles.sql` — ไม่มี `guest`) | `guest` เป็น role ของผู้ไม่ล็อกอินใน Go policy (`internal/rbac`) ไม่ถูกเก็บเป็นแถวใน `users`; `users` ตรวจค่าที่รับจาก API ด้วย `assignableRoles` 5 ค่าใน `users/validate.go` ก่อนเขียน DB |
| 41 ชนิดสารพิษ | **ไม่บังคับที่ DB** (`toxin_code VARCHAR(16)` ไม่มี CHECK) | catalog ใน [`samples/toxins.go`](../../backend/internal/samples/toxins.go) |
| `unit` ใช้ `ug_kg` เสมอ | `CHECK (unit IN ('ug_kg','ng_g','ppb'))` | ingestion ฝัง `'ug_kg'` ตายตัว; ไม่มีโค้ดเขียน `ng_g`/`ppb` ที่ตรวจพบ |
| Status ของ Sample | `CHECK (status IN ('pending','in_progress','completed','flagged'))` | ขั้นตอนล่าสุดใน `sample_process_logs` กำหนด status ผ่านตาราง `processSteps` ใน [`samples/process.go`](../../backend/internal/samples/process.go); ผลตรวจจากฟอร์มหรือ import ตั้งเป็น `completed` (`DeriveStatus`); `flagged` ทับไว้จนกว่าจะปลดธง |

---

## 2. `users`

บัญชีผู้ใช้แบบ invite-only (ล็อกอิน email/password Argon2id หรือ Google) · PK `id BIGSERIAL` · Unique index `uq_users_email_ci ON (LOWER(email))`

| คอลัมน์ | ชนิด | Null | Default | Constraint | ความหมาย | W | R |
|---|---|---|---|---|---|---|---|
| `id` | BIGSERIAL | NO | sequence | PK | รหัสผู้ใช้ (`actor.UserID`) | users, `create-admin` | auth, users, ingestion, export, samples (JOIN) |
| `email` | VARCHAR(255) | NO | — | unique `LOWER(email)` | อีเมลล็อกอิน เทียบแบบไม่สนตัวพิมพ์ | users, seed ([`scripts/seed-dev.sql`](../../scripts/seed-dev.sql)) | auth, users |
| `name` | VARCHAR(255) | NO | — | — | ชื่อแสดงผล (ยังใช้เป็นชื่อเจ้าของใน samples/export ผ่าน JOIN) | users, auth (`UpdateName`) | auth, users, samples, export |
| `password_hash` | TEXT | YES | — | — | Argon2id (`$argon2id$v=19$m=65536,t=3,p=4$...`); `NULL` = ยังไม่มีรหัสผ่าน (เข้าด้วย Google); ไม่มี PBKDF2 | users (create/reset), auth (เปลี่ยนรหัส, Google sign-in ล้างรหัสชั่วคราว) | auth |
| `role` | VARCHAR(32) | NO | `'researcher'` | CHECK 5 ค่า `administrator`/`head_researcher`/`researcher`/`research_assistant`/`user` (`00009`) | บทบาทบัญชีที่ map ไปยัง Role × Action × Data Scope (`guest` ไม่อยู่ใน DB; บัญชี `researcher` เดิมไม่ถูกแปลงค่าโดย `00009`) | users | auth → rbac, users |
| `token_version` | INT | NO | `1` | — | รุ่นของ token ทั้งบัญชี; เพิ่มเมื่อเปลี่ยน/reset รหัสผ่าน หรือเปลี่ยน role/อีเมล/สถานะ เพื่อให้ token เดิมทุกอุปกรณ์ใช้ไม่ได้ (การออกจากระบบใช้ `user_sessions`) | auth, users | auth |
| `is_active` | BOOLEAN | NO | `TRUE` | — | `FALSE` = ปิดบัญชี (Google login คืน `ErrAccountInactive`) | users | auth, users |
| `created_at` | TIMESTAMPTZ | NO | `NOW()` | — | เวลาสร้าง | DB default | auth, users |
| `updated_at` | TIMESTAMPTZ | NO | `NOW()` | — | เวลาแก้ล่าสุด ใช้เป็นรุ่นของแถวใน `PATCH /users/{id}` | auth, users | users |
| `temporary_password_expires_at` | TIMESTAMPTZ | YES | — | — | ไม่เป็น `NULL` = รหัสผ่านปัจจุบันเป็นรหัสชั่วคราวและใช้เข้าสู่ระบบได้ถึงเวลานี้ (มาจาก `00004`) | users (create/reset), auth (ล้าง) | auth, users |

บัญชีสร้างโดย Administrator (`POST /api/v1/users`) และ Administrator คนแรกสร้างด้วย `agriscan create-admin` · ลบได้เฉพาะบัญชีที่ไม่มีตารางใดอ้างถึง ([`users/store.go`](../../backend/internal/users/store.go) `neverUsed`) บัญชีอื่นใช้ `is_active = FALSE` · บน production `agriscan_app` ได้สิทธิ์ตาม [`db-grants.sql`](../../infra/aws/db-grants.sql)

---

## 3. `user_auth_providers`

ผูกบัญชีผู้ใช้กับ Google OIDC · PK `id` · FK `user_id → users(id) ON DELETE CASCADE` · `uq_provider_external_id UNIQUE (provider, provider_user_id)` · `uq_user_provider UNIQUE (user_id, provider)`

| คอลัมน์ | ชนิด | Null | Default | Constraint | ความหมาย | W | R |
|---|---|---|---|---|---|---|---|
| `id` | BIGSERIAL | NO | sequence | PK | — | DB | — |
| `user_id` | BIGINT | NO | — | FK users CASCADE | เจ้าของการผูก | `auth.SignInWithGoogle` | auth |
| `provider` | VARCHAR(32) | NO | — | CHECK `= 'google'` | ผู้ให้บริการ (ปัจจุบันมีเฉพาะ `google`) | auth | auth |
| `provider_user_id` | VARCHAR(255) | NO | — | unique คู่กับ `provider` | Google subject (`sub`) ที่ยืนยันแล้ว | auth | auth (lookup) |
| `email` | VARCHAR(255) | NO | `''` | — | อีเมลจาก Google ณ การล็อกอินล่าสุด | auth (`ON CONFLICT ... DO UPDATE`) | — |
| `last_used_at` | TIMESTAMPTZ | YES | — | — | เวลาล็อกอินด้วย provider ล่าสุด | auth | — |
| `created_at` | TIMESTAMPTZ | NO | `NOW()` | — | — | DB | — |

โค้ด upsert อัปเดตแถวเดิมเฉพาะเมื่อ `provider_user_id` ตรงกัน (กัน link ซ้ำคนละ Google account) — [`auth/store.go`](../../backend/internal/auth/store.go) `SignInWithGoogle`

---

## 4. `samples`

ตัวอย่างหนึ่งแถวต่อหนึ่ง `sample_id` · PK `id` · `sample_id UNIQUE` · FK `recorded_by_id`, `updated_by_id → users(id) ON DELETE SET NULL`

| คอลัมน์ | ชนิด | Null | Default | Constraint | ความหมาย | W | R |
|---|---|---|---|---|---|---|---|
| `id` | BIGSERIAL | NO | sequence | PK | รหัสภายใน (FK ของ `mycotoxin_results.sample_id`) | DB | ทุก module |
| `sample_id` | VARCHAR(64) | NO | — | UNIQUE; CHECK `!~* '^TEST-'` | รหัสตัวอย่างจากแล็บ คงตรงต้นฉบับทุกอักขระ | ingestion (`SaveRows`; ไม่แก้ตอน overwrite) | samples, export, dashboard |
| `food_feed_type` | VARCHAR(10) | YES | — | CHECK `food`/`feed` | อาหาร/อาหารสัตว์ | ingestion | samples, export |
| `sub_type` | VARCHAR(100) | NO | — | — | ชนิดสินค้า (รวม `vegetation_variety` เดิม) | ingestion | samples, dashboard, export, filter |
| `region` | VARCHAR(100) | NO | — | — | ภูมิภาค หนึ่งในหกค่า canonical (`Northern`/`Northeastern`/`Central`/`Eastern`/`Western`/`Southern`) ตรวจใน service ไม่ใช่ CHECK ใน DB และต้องตรงกับจังหวัด (`internal/locations`) | ingestion | samples, dashboard, export |
| `province` | VARCHAR(100) | NO | — | — | จังหวัด เก็บชื่อ canonical ภาษาอังกฤษจาก catalog 77 จังหวัด (`internal/locations`) ใช้ map พิกัดสภาพอากาศ แถวที่บันทึกก่อนมี catalog อาจมีค่านอก catalog และยังอ่านได้ | ingestion | samples, dashboard, weather |
| `district` | VARCHAR(100) | NO | `''` | — | อำเภอ | ingestion | samples, export |
| `collection_date` | DATE | YES | — | — | วันที่เก็บตัวอย่าง; **ไม่เติมอัตโนมัติ** | ingestion | samples, dashboard, weather |
| `purpose` | VARCHAR(50) | YES | — | CHECK `research`/`customer` | วัตถุประสงค์ | ingestion | samples, export |
| `sample_type` | VARCHAR(20) | YES | — | CHECK `field`/`market`/`storage`/`export` | แหล่งที่มา | ingestion | samples, export |
| `processing_type` | VARCHAR(20) | YES | — | CHECK `raw`/`dried`/`milled`/`processed`/`fermented` | การแปรรูป | ingestion | samples, export |
| `status` | VARCHAR(20) | NO | `'pending'` | CHECK `pending`/`in_progress`/`completed`/`flagged` | สถานะที่ได้จากขั้นตอนล่าสุด หรือ `completed` เมื่อมีผลสารพิษหรือ `screening_result`; `flagged` ตั้งและปลดผ่าน `PATCH` | samples (`AdvanceProcess`, `Apply`), ingestion (`computeStatus`) | samples (นับ KPI รายสถานะ) |
| `screening_result` | VARCHAR(10) | YES | — | CHECK `positive`/`negative` | ผลคัดกรองที่ผู้ใช้ระบุ (ไม่ใช่ค่าคำนวณจาก `mycotoxin_results`) | ingestion (`COALESCE` ตอน update results) | samples, export |
| `collected_by` | VARCHAR(255) | YES | — | — | ผู้เก็บตัวอย่าง (ข้อความอิสระ) | ingestion | samples, export |
| `additional_info` | TEXT | YES | — | — | หมายเหตุเพิ่มเติม (parser จำกัด 4096 อักขระ) | ingestion | samples, export |
| `recorded_by_id` | BIGINT | YES | — | FK users SET NULL | **เจ้าของตัวอย่าง** ใช้กำหนดขอบเขต `own_samples` เมื่อ policy ของ Action เป็น `own_samples` (เช่น `sample:edit`/`import_results` ของ `research_assistant`); ตั้งตอนสร้าง และคงเดิมตอน overwrite/update results | `samples.Create` และ ingestion (`SaveRows` — ตั้งเท่ากับ actor) | `samples.BuildWhere` (เมื่อ `own_samples` หรือ `recorded_by=me`), `samples` (อ่าน `recorded_by_name`), export, dashboard, weather (ตาม scope) |
| `updated_by_id` | BIGINT | YES | — | FK users SET NULL | ผู้แก้ล่าสุด | ingestion | — (ไม่พบผู้อ่านใน store ที่ตรวจ) |
| `received_at` | TIMESTAMPTZ | NO | `NOW()` | — | เวลารับตัวอย่างเดิม; import ไม่แก้ทับ; ใช้เรียง list | DB default | samples (sort), export |
| `created_at` | TIMESTAMPTZ | NO | `NOW()` | — | เวลาสร้างแถว | DB | — |
| `updated_at` | TIMESTAMPTZ | NO | `NOW()` | — | แก้ล่าสุด (ตั้งใน SQL ทุก UPDATE; ไม่มี trigger) | ingestion | samples |

Indexes: `idx_samples_owner_date (recorded_by_id, collection_date DESC NULLS LAST)` · `idx_samples_owner_province (recorded_by_id, province)` · `idx_samples_region_province_date (region, province, collection_date)` · `idx_samples_sub_type` · `idx_samples_status` · `idx_samples_owner_received (recorded_by_id, received_at DESC, id DESC)` และ `idx_samples_received_desc (received_at DESC, id DESC)` (สองตัวหลังมาจาก `00002`) · `idx_samples_updated_by (updated_by_id)` (`00004`)

---

## 5. `mycotoxin_results`

ผลสารพิษหนึ่งแถวต่อ (ตัวอย่าง, สารพิษ) · PK `id` · FK `sample_id → samples(id) ON DELETE CASCADE` · `uq_sample_toxin UNIQUE (sample_id, toxin_code)` · `chk_below_lod_zero` · ลบทีละผลผ่าน `PATCH /samples/{sample_id}` (`remove_mycotoxin_results`) โดยค่า หน่วย และหมายเหตุที่ลบอยู่ใน `audit_logs`

| คอลัมน์ | ชนิด | Null | Default | Constraint | ความหมาย | W | R |
|---|---|---|---|---|---|---|---|
| `id` | BIGSERIAL | NO | sequence | PK | — | DB | — |
| `sample_id` | BIGINT | NO | — | FK samples CASCADE | อ้าง `samples.id` (ไม่ใช่ `samples.sample_id` ข้อความ) | ingestion | samples, export, dashboard |
| `toxin_code` | VARCHAR(16) | NO | — | unique คู่กับ `sample_id` | รหัสสารพิษจาก catalog 41 ชนิด | ingestion (`ON CONFLICT (sample_id, toxin_code) DO UPDATE`) | samples, export, dashboard (`UPPER(BTRIM())`) |
| `value` | NUMERIC | NO | — | CHECK `>= 0 AND < 'Infinity'` | ความเข้มข้นหน่วย µg/kg (`concentration_ug_kg` ในภาษาโดเมน) เก็บทศนิยมแม่นยำ เช่น `0.00001` ไม่ผ่าน `float64` | ingestion | samples, export, dashboard |
| `is_below_lod` | BOOLEAN | NO | `FALSE` | `chk_below_lod_zero` | `TRUE` = ต่ำกว่า LOD (`value = 0`) ส่งออกเป็น `<LOD`; `FALSE` + `0` = เลขศูนย์ที่กรอกจริง | ingestion | export, dashboard |
| `unit` | VARCHAR(10) | NO | `'ug_kg'` | CHECK `ug_kg`/`ng_g`/`ppb` | หน่วย (โค้ดเขียนเฉพาะ `ug_kg` ผ่าน INSERT ที่ฝังค่าไว้) | ingestion | — |
| `notes` | TEXT | NO | `''` | — | หมายเหตุ; ไม่พบโค้ดที่เขียนหรืออ่าน (`NEEDS CONFIRMATION` ว่าสำรองไว้) | — | — |
| `updated_at` | TIMESTAMPTZ | NO | `NOW()` | — | แก้ล่าสุด (ตั้งตอน upsert conflict) | ingestion | — |

Partial indexes: `idx_results_positive_sample_toxin (sample_id, toxin_code) WHERE value > 0` · `idx_results_positive_toxin (toxin_code, sample_id) WHERE value > 0` — รองรับ KPI Positive Samples และ co-contamination

ไม่มีคอลัมน์ `risk_level` หรือเกณฑ์ EU (ตัดออกจาก MVP)

---

## 6. `external_weather_cache`

แคชผลตอบ NASA POWER · PK `id` · `uq_weather_source_key UNIQUE (source, cache_key)` · ไม่มี FK

| คอลัมน์ | ชนิด | Null | Default | Constraint | ความหมาย | W | R |
|---|---|---|---|---|---|---|---|
| `id` | BIGSERIAL | NO | sequence | PK | — | DB | — |
| `source` | VARCHAR(32) | NO | `'NASA_POWER'` | unique คู่กับ `cache_key` | แหล่งข้อมูล (โค้ดส่ง `sourceNASAPower`) | weather | weather |
| `cache_key` | VARCHAR(255) | NO | — | unique คู่กับ `source` | SHA-256 ของ `community=AG\|lat\|lon\|params=T2M,RH2M,PRECTOTCORR,TS\|start\|end` ใน [`weather/coords.go`](../../backend/internal/weather/coords.go) `CacheKey` | weather | weather |
| `payload` | JSONB | NO | — | — | ข้อมูลอากาศที่ผ่านการแปลงแล้ว | weather (`UpsertCache`, `ON CONFLICT DO UPDATE`) | weather (`GetCache`) |
| `fetched_at` | TIMESTAMPTZ | NO | `NOW()` | — | เวลาดึงล่าสุด | weather | — |
| `expires_at` | TIMESTAMPTZ | NO | — | — | หมดอายุ = เวลาปัจจุบัน + `cacheTTL` (ค่าเริ่มต้น 6 ชั่วโมง `defaultCacheTTL` ใน `weather/service.go`) | weather | weather |

แถวหมดอายุไม่ถูกลบ — service ใช้เป็น stale fallback (`status = "stale"`) เมื่อ upstream ล้มเหลว ไม่พบงาน cleanup/retention ในโค้ด · Index `idx_weather_cache_source_expires (source, expires_at)` (ไม่พบ query ที่ใช้ index นี้ใน store ปัจจุบัน; `NEEDS CONFIRMATION`)

---

## 7. `audit_logs`

บันทึกเหตุการณ์ของ Sample และบัญชีผู้ใช้ · PK `id` · FK `actor_id → users(id) ON DELETE SET NULL`

| คอลัมน์ | ชนิด | Null | Default | Constraint | ความหมาย | W | R |
|---|---|---|---|---|---|---|---|
| `id` | BIGSERIAL | NO | sequence | PK | — | DB | — |
| `actor_id` | BIGINT | YES | — | FK users SET NULL | ผู้ทำรายการ (`NULL` = `create-admin` จาก CLI หรือผู้ที่ยังไม่เข้าสู่ระบบ เช่น ขอลิงก์ตั้งรหัสผ่าน) | ingestion, export, samples, auth, users | users (ตรวจว่าบัญชีเคยใช้งาน) |
| `action` | VARCHAR(64) | NO | — | — | `sample.import_create`, `sample.import_overwrite`, `sample.import_results` (ingestion), `sample.create`, `sample.update`, `sample.process_step`, `sample.process_step_back`, `sample.delete` (samples) , `sample.export_records` (export), `user.create`, `user.update`, `user.reset_password`, `user.delete` (users) และ `account.update`, `account.password_change`, `account.password_reset_request`, `account.password_reset`, `account.temporary_password_cleared`, `account.google_linked`, `auth.sign_in`, `auth.sign_in_failed`, `auth.sign_out` (auth) | ingestion, export | — |
| `resource_type` | VARCHAR(64) | NO | — | — | `'sample'` (ingestion, export, samples) หรือ `'user'` (users รวม `create-admin`, และ auth) | ingestion, export, samples, auth, users | — |
| `resource_id` | VARCHAR(128) | NO | `''` | — | ingestion และ samples = `sample_id`; export = `''`; auth และ users = `users.id` เป็นข้อความ | ingestion, export, samples, auth, users | — |
| `metadata` | JSONB | NO | `'{}'` | — | `sample.import_create`: `{toxins_count, import_id, row_number}`; `sample.import_overwrite`/`sample.import_results`: `{toxins_count, import_id, row_number, fields, results}` แบบ `{from, to}` เฉพาะค่าที่เปลี่ยน; export: `{format, data_scope, row_count, toxin_columns, aborted?, filters{...}}` (`AuditMetadata` ใน [`export/store.go`](../../backend/internal/export/store.go)); `sample.create`/`sample.update`: `{fields, results}` แบบ `{from, to}` (`to: null` ใน `results` = ผลถูกลบ พร้อม `result_units?`/`result_notes?` ของผลที่ลบ); `sample.delete`: สำเนาเต็มของสิ่งที่ถูกลบ `{fields: {<ฟิลด์>: {from, to: null}}, results_deleted: {<toxin>: "<ค่า>" | "<LOD"}, result_units?, result_notes?, process_logs?}` (อ่านใน transaction เดียวกัน; `fields` รวม `recorded_by_id`, `received_at`, `created_at`); `from` ไม่ถูกตัด ส่วน `to` ตัดที่ 200 ตัวอักษร; `sample.process_step`: `{process: {from, to}, test_id, notes, performed_by, fields}`; `sample.process_step_back`: `{process: {from, to}, removed, reason, fields}` (`removed` คือแถวขั้นตอนที่ถูกลบ); บัญชี: `user.create` `{email, name, role, source}` (`source` = `api` หรือ `cli`), `user.update`/`account.update` ฟิลด์ที่เปลี่ยนแบบ `{from, to}` (`google_unlinked` เมื่อลบการผูก), `user.reset_password` `{expires_at}` (`create-admin` ที่แทนที่บัญชีค้างเพิ่ม `source: "cli"` ทั้งใน `user.update` และ `user.reset_password`), `user.delete` `{email, name, role}`, `account.password_change` `{was_temporary}`, `account.password_reset_request` กับ `account.password_reset` `{}`, `account.temporary_password_cleared` `{by}`; `auth.sign_in` `{method}`, `auth.sign_in_failed` `{method, reason}`, `auth.sign_out` `{}` หรือ `{everywhere: true}`, `account.google_linked` `{}` ไม่มีรหัสผ่านหรือ hash | ingestion, export, samples, auth, users | — |
| `created_at` | TIMESTAMPTZ | NO | `NOW()` | — | เวลาเกิดเหตุการณ์ | DB | — |

- import เขียน audit ใน transaction เดียวกับ sample/results (`withSampleTx`) — สำเร็จพร้อมกันหรือ rollback พร้อมกัน · `import_id` คือ `import_jobs.id` (ไม่มี FK) คู่กับ `row_number` บอกว่าแถวใดของไฟล์บันทึกแล้ว งานที่เริ่มใหม่หลังระบบหยุดจึงอ่านจากที่นี่เพื่อทำต่อ แถวที่นำเข้าก่อน `00007` ไม่มี `import_id`
- export เขียนหลังสตรีมเสร็จด้วย context แยก timeout 3 วินาที (`defaultAuditTimeout`); ถ้าสตรีมถูกยกเลิกหลังส่งไบต์แล้วจะบันทึก `aborted: true`; ความล้มเหลวของ audit ตอนปกติคืน `ErrAuditLog`
- Index: `idx_audit_logs_created (created_at DESC)` · `idx_audit_logs_actor_action (actor_id, action, created_at DESC)` · จาก `00005`: `idx_audit_logs_resource (resource_type, resource_id, id DESC)`, `idx_audit_logs_actor_id (actor_id, id DESC)`, `idx_audit_logs_action_id (action, id DESC)` และ `uq_audit_logs_sign_in_failed_minute` (partial unique: หนึ่งแถว `auth.sign_in_failed` ต่อบัญชีต่อนาที)
- ทุกแถวเขียนผ่าน [`internal/audit/write.go`](../../backend/internal/audit/write.go)
- อ่านผ่าน `GET /api/v1/audit-logs` ([`internal/audit`](../../backend/internal/audit/README.md)) และ `users` อ่าน `actor_id` เพื่อตัดสินว่าลบบัญชีได้หรือไม่ role ของแอปมีสิทธิ์ `SELECT`, `INSERT` เท่านั้น ไม่มี `UPDATE`/`DELETE` ([`db-grants.sql`](../../infra/aws/db-grants.sql)); นโยบาย retention = `NEEDS CONFIRMATION`

---

## 8. `sample_process_logs`

ประวัติขั้นตอนของ Sample หนึ่งแถวต่อขั้น ไม่มีการแก้แถวที่มีอยู่ (มาจาก `00003`) · PK `id` · FK `sample_id → samples(id) ON DELETE CASCADE` · ขั้นล่าสุดคือแถวที่ `id` มากที่สุด · Administrator ถอยขั้นล่าสุดได้โดยลบแถวนั้น (`POST /api/v1/samples/{sample_id}/process-step-reversals`) · บน production `agriscan_app` ได้ `SELECT`, `INSERT`, `DELETE` ตาม [`db-grants.sql`](../../infra/aws/db-grants.sql)

| คอลัมน์ | ชนิด | Null | Default | Constraint | ความหมาย | W | R |
|---|---|---|---|---|---|---|---|
| `id` | BIGSERIAL | NO | sequence | PK | ลำดับของขั้นตอน | DB | samples |
| `sample_id` | BIGINT | NO | — | FK samples CASCADE | อ้าง `samples.id` | samples, ingestion | samples |
| `state` | VARCHAR(20) | NO | — | CHECK `registered`/`preparing`/`prepared`/`analyzing`/`recorded`/`completed` | ขั้นตอน (ลำดับและ status อยู่ใน `processSteps`) | samples, ingestion | samples |
| `test_id` | VARCHAR(100) | NO | `''` | — | รหัสการทดสอบที่ผู้ดูแลระบบกรอก | samples | samples |
| `notes` | TEXT | NO | `''` | CHECK ≤ 4096 อักขระ | หมายเหตุ; แถวที่ระบบเพิ่มเองมีข้อความบอกที่มา | samples, ingestion | samples |
| `conducted_by_id` | BIGINT | YES | — | FK users SET NULL | บัญชีที่บันทึกหรืออนุมัติขั้นนั้น | samples, ingestion | samples |
| `performed_by` | VARCHAR(255) | NO | `''` | — | ชื่อผู้ลงมือทำจริงที่ผู้ดูแลระบบพิมพ์ ใช้เมื่อไม่ใช่บัญชีใน `conducted_by_id` (อาจไม่มีบัญชี) ว่าง = คนเดียวกัน (มาจาก `00006`; แถวเดิมเป็นค่าว่าง) | samples | samples |
| `created_at` | TIMESTAMPTZ | NO | `NOW()` | — | เวลาบันทึก | DB | samples |

Index `idx_sample_process_logs_sample (sample_id, id)` และ `idx_sample_process_logs_conducted_by (conducted_by_id)` (`00004`) · `00003` เติมประวัติให้ Sample เดิมจาก `status`: ทุกตัวได้ `registered`, `in_progress` ได้ `preparing` เพิ่ม, `completed` (และ `flagged` ที่มีผลตรวจแล้ว) ได้ `completed` เพิ่ม โดยมี `notes` = `Backfilled from existing status`

---

## 9. `import_jobs`

หนึ่งแถวต่อหนึ่งไฟล์ที่นำเข้า: ใครส่ง ทำถึงไหน และได้ผลอย่างไร (มาจาก `00007`) · PK `id` · FK `user_id → users(id) ON DELETE SET NULL` · เขียนและอ่านโดย [`ingestion/job_store.go`](../../backend/internal/ingestion/job_store.go)

| คอลัมน์ | ชนิด | Null | Default | Constraint | ความหมาย |
|---|---|---|---|---|---|
| `id` | BIGSERIAL | NO | sequence | PK | เลขที่การนำเข้า ใช้เป็น `import_id` ใน `audit_logs.metadata` เลขข้ามได้เมื่อคำขอถูกปฏิเสธด้วย `409` |
| `user_id` | BIGINT | YES | — | FK users SET NULL | ผู้นำเข้า |
| `filename` | VARCHAR(255) | NO | — | — | ชื่อไฟล์ที่อัปโหลด ชื่อที่ยาวกว่านี้เก็บส่วนท้ายซึ่งมีนามสกุล |
| `file_sha256` | CHAR(64) | NO | — | — | SHA-256 ของไฟล์ |
| `mode` | VARCHAR(10) | NO | — | CHECK `create`/`update` | โหมดนำเข้า |
| `duplicate_policy` | VARCHAR(10) | YES | — | CHECK `skip`/`overwrite` มีค่าเมื่อ `mode = create` เท่านั้น | วิธีจัดการรหัสซ้ำที่ผู้ใช้เลือก |
| `confirmed_ids` | TEXT[] | YES | — | — | รหัสซ้ำที่ผู้ใช้ยืนยัน เรียงแล้ว ล้างเมื่องานจบ |
| `file_data` | BYTEA | YES | — | CHECK มีค่าเฉพาะ `queued`/`processing` | ตัวไฟล์ระหว่างรอทำ ล้างเมื่องานจบ (Q1 ไม่เก็บไฟล์ดิบ) |
| `status` | VARCHAR(12) | NO | `'queued'` | CHECK `queued`/`processing`/`completed`/`failed` | `completed` = ทำครบทุกแถวแล้ว แม้บางแถวผิด · `failed` = หยุดก่อนครบ แถวที่บันทึกแล้วยังอยู่ |
| `error_code` | VARCHAR(40) | YES | — | CHECK มีค่าเฉพาะ `failed` | `INSUFFICIENT_PERMISSION`, `INVALID_FILE_FORMAT` หรือ `INTERNAL_ERROR` |
| `total_rows` | INTEGER | NO | — | CHECK ≥ 0 | แถวข้อมูลในไฟล์ |
| `processed_rows` | INTEGER | NO | `0` | CHECK ≥ 0 | แถวที่ทำแล้ว บันทึกราวทุก 1 วินาทีระหว่างทำ |
| `created_count`, `overwritten_count`, `updated_count`, `skipped_count`, `unmatched_count`, `failed_count` | INTEGER | NO | `0` | — | ยอดของแต่ละผล |
| `report` | BYTEA | YES | — | CHECK มีค่าเมื่อจบแล้ว | gzip ของ `{"unmatched_sample_ids": [...], "failed_rows": [...]}` รวมข้อมูลเดิมของแถวที่ผิด นโยบาย retention = `NEEDS CONFIRMATION` |
| `created_at` | TIMESTAMPTZ | NO | `NOW()` | — | เวลาที่รับไฟล์ |
| `started_at` / `finished_at` | TIMESTAMPTZ | YES | — | `finished_at` มีค่าเมื่อจบแล้ว | เวลาเริ่มทำและเวลาจบ |

- `uq_import_jobs_active_user (user_id) WHERE status IN ('queued','processing')` ให้บัญชีหนึ่งมีงานที่ยังไม่จบได้หนึ่งงาน กดยืนยันซ้ำจึงไม่บันทึกไฟล์ซ้ำ · `idx_import_jobs_user (user_id, id DESC)` ใช้กับประวัติของตนเอง
- ตัวทำงานถือ session advisory lock ของตารางนี้ระหว่างทำ สอง process จึงไม่ทำงานพร้อมกัน
- role ของแอปมีสิทธิ์ `SELECT`, `INSERT`, `UPDATE` ไม่มี `DELETE` ([`db-grants.sql`](../../infra/aws/db-grants.sql))
- สำเนาสำรองฐานข้อมูลที่ทำระหว่างงานยังไม่จบจะมีตัวไฟล์ของงานนั้นติดไปด้วย

---

## 10. `user_sessions`

หนึ่งแถวต่อหนึ่งอุปกรณ์ที่ยังเข้าสู่ระบบ (มาจาก `00008`) token ทุกใบระบุ `id` ของแถว ลบแถวแล้ว token ของเครื่องนั้นใช้ไม่ได้ทันที · PK `id` · FK `user_id → users(id) ON DELETE CASCADE` · เขียนและอ่านโดย [`auth/store.go`](../../backend/internal/auth/store.go)

| คอลัมน์ | ชนิด | Null | Default | Constraint | ความหมาย |
|---|---|---|---|---|---|
| `id` | BIGSERIAL | NO | sequence | PK | เลข session ใน token (`sid`) token ถูกเซ็น จึงเดาหรือเปลี่ยนเลขไม่ได้ |
| `user_id` | BIGINT | NO | — | FK users CASCADE | เจ้าของ |
| `created_at` | TIMESTAMPTZ | NO | `NOW()` | — | เวลาเข้าสู่ระบบ |
| `expires_at` | TIMESTAMPTZ | NO | — | — | เวลาที่ refresh token ของ session หมดอายุ (7 วัน) เลื่อนทุกครั้งที่ refresh |

- `idx_user_sessions_user (user_id)` ใช้ตอนเข้าสู่ระบบและตอนออกจากระบบทุกอุปกรณ์
- การเข้าสู่ระบบลบแถวที่หมดอายุของบัญชีนั้นไปพร้อมกัน จึงไม่มีงานล้างข้อมูลแยก
- ไม่เก็บ IP, browser หรือชื่ออุปกรณ์ จึงยังไม่มีหน้าจอรายการอุปกรณ์
- role ของแอปมีสิทธิ์ `SELECT`, `INSERT`, `DELETE` และ `UPDATE` เฉพาะ `expires_at` ([`db-grants.sql`](../../infra/aws/db-grants.sql))

---

## 11. `password_resets`

ลิงก์ตั้งรหัสผ่านใหม่ล่าสุดของแต่ละบัญชี (มาจาก `00010`) ขอใหม่แล้วแทนแถวเดิม ลิงก์เก่าจึงใช้ไม่ได้ · PK `user_id` · FK `user_id → users(id) ON DELETE CASCADE` · เขียนและอ่านโดย [`auth/store_reset.go`](../../backend/internal/auth/store_reset.go)

| คอลัมน์ | ชนิด | Null | Default | Constraint | ความหมาย |
|---|---|---|---|---|---|
| `user_id` | BIGINT | NO | — | PK, FK users CASCADE | บัญชีที่ขอ |
| `token_hash` | BYTEA | NO | — | UNIQUE | SHA-256 ของ token ในลิงก์ ตัว token อยู่ในอีเมลเท่านั้น |
| `token_version` | INT | NO | — | — | `users.token_version` ตอนขอ ถ้ารหัสผ่าน อีเมล role หรือสถานะเปลี่ยนหลังจากนั้น ลิงก์ใช้ไม่ได้ |
| `requested_at` | TIMESTAMPTZ | NO | `NOW()` | — | ใช้เว้นระยะ 2 นาทีต่อบัญชี |
| `expires_at` | TIMESTAMPTZ | NO | — | — | 30 นาทีหลังขอ |

- ตั้งรหัสผ่านสำเร็จแล้วลบแถว ลิงก์จึงใช้ได้ครั้งเดียว แถวที่หมดอายุอยู่ต่อจนมีการขอใหม่ อย่างมากหนึ่งแถวต่อบัญชี จึงไม่มีงานล้างข้อมูล
- การขอลิงก์ไม่นับเป็นการใช้งานบัญชี บัญชีที่ไม่เคยใช้งานจึงยังลบได้
- role ของแอปมีสิทธิ์ `SELECT`, `INSERT`, `UPDATE`, `DELETE` ([`db-grants.sql`](../../infra/aws/db-grants.sql))

---

## 12. สิ่งที่ไม่มีใน schema (ตรวจแล้ว)

- ไม่มี trigger, enum type หรือ view — enum ทั้งหมดเป็น `CHECK` บน `VARCHAR`; `updated_at` ตั้งในคำสั่ง SQL ของแอป ไม่ใช่ trigger
- ไม่มีตาราง public snapshot — [`internal/snapshot`](../../backend/internal/snapshot/README.md) เป็น publisher ที่คำนวณและเผยแพร่ไฟล์ JSON (ไม่มีตาราง snapshot ใน DB)
- ไม่มีตาราง `roles`/`toxin_catalog`/`import_sessions` (ตั้งใจ ดู [README §2](./README.md))
