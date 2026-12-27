# Tech Stack: Database (AgriScan Pro รุ่น Rewrite)

> **สถานะเอกสาร**: บันทึกการตัดสินใจ Database ฉบับกระชับสำหรับรุ่น MVP — ลดจาก 26 ตารางระบบเดิมเหลือ **10 ตารางหลัก** (25 ธันวาคม 2026; ตรวจกับ migration `00001`–`00010` แล้ว)  
> **เอกสารที่เกี่ยวข้อง**: [บันทึกส่งต่อ](../agent.md) · [Backend](./Backend.md) · [Database ERD & SQL](../DatabaseERD/README.md) · [Permission Matrix](../PermissionMatrix/README.md#matrix)

---

## 1. Database Engine และเครื่องมือที่เลือก

| ชั้นงาน | เทคโนโลยี | สถานะ | เหตุผล |
|---|---|---|---|
| **Primary RDBMS** | **PostgreSQL 16** | `[ทีมยืนยัน]` | ฐานข้อมูลหนึ่งชุดต่อแล็บสำหรับแบบ MVP ใช้ client major 16 สำหรับ dump/restore |
| **Go Driver & Pool** | **`pgx/v5`** (`pgxpool.New` ใน [`cmd/agriscan/main.go`](../../backend/cmd/agriscan/main.go) ใช้ค่า pool เริ่มต้น + `pgx.CollectRows` ใน `dashboard`/`export`; ไม่พบการใช้ `pgx.CopyFrom` — ingestion ใช้ `INSERT ... SELECT FROM unnest(...)`) | `[IMPLEMENTED]` | เขียน SQL แบบ parameterized ตรง ๆ โดยไม่ต้องมี ORM หรือ `sqlc` codegen pipeline |
| **Migrations** | **`pressly/goose/v3`** CLI (ไม่ได้ import เป็น library ใน `backend/go.mod`; แอปไม่รัน migration เอง) | `[IMPLEMENTED]` | ไฟล์ [`backend/db/migrations/`](../../backend/db/migrations/) `00001`–`00010` รันด้วย `goose -dir backend/db/migrations postgres "$DATABASE_URL" up` ในเครื่อง (ดู [README](../../README.md)) ส่วน [ci.yml](../../.github/workflows/ci.yml) และ production ใช้ `goose` ใน image `api`; [schema.sql](../DatabaseERD/schema.sql) เป็นสำเนาเอกสารของทั้งเก้าไฟล์ |
| **Test Parity** | **PostgreSQL 16 จริง** ผ่าน `DATABASE_URL` (CI ใช้ service container `postgres:16-alpine` แล้วรัน `goose up` ก่อน `scripts/verify.sh`; ไม่พบการใช้ `testcontainers-go` ในโค้ด) | `[IMPLEMENTED]` | `store_test.go` ทดสอบกับ PostgreSQL จริง (ค่าเริ่มต้นเมื่อไม่ตั้ง `DATABASE_URL` คือ `127.0.0.1:5436`) แต่ละเทสใช้ schema ของตัวเองจาก [`internal/testdb`](../../backend/internal/testdb/testdb.go) แก้ปัญหาของระบบเดิมที่รัน CI บน SQLite |

---

## 2. กลุ่มตารางหลักของ MVP (10 ตาราง)

อ้างอิงจากโมเดลระบบเดิม (`backend/samples/models.py` และ `backend/accounts/models.py` ใน repository เดิม) แล้วตัดตารางที่เกินความจำเป็นใน MVP ออกทั้งหมด (ดูรายละเอียดการตัดทอน 26 → 10 ตารางใน [DatabaseERD/README.md](../DatabaseERD/README.md); คำอธิบายรายคอลัมน์ ผู้เขียน/ผู้อ่านอยู่ใน [DataDictionary.md](../DatabaseERD/DataDictionary.md)):

| ตาราง | คอลัมน์สำคัญ / Constraint | บทบาทและสิ่งที่ปรับปรุงจากระบบเดิม |
|---|---|---|
| `users` | `id`, `email` (`LOWER(email)` unique), `name`, `password_hash`, `role`, `token_version`, `is_active`, timestamps | ล็อกอินด้วย email ระบบใหม่ใช้ Greenfield **Argon2id** และ Google-only ใช้ `NULL` (ไม่มี migration จาก Django PBKDF2) กำหนดสิทธิ์ด้วย `role` คู่กับ Go Policy Map |
| `user_auth_providers` | `id`, `user_id FK`, `provider` (`google`), `provider_user_id`, `email`, `last_used_at`, `UNIQUE (provider, provider_user_id)` | ผูกบัญชี Google OIDC แบบ invite-only |
| `user_sessions` | `id`, `user_id FK`, `created_at`, `expires_at` | หนึ่งแถวต่อหนึ่งอุปกรณ์ที่เข้าสู่ระบบ ลบแถว = ออกจากระบบเฉพาะเครื่องนั้น แทนตาราง blacklist สองตารางของ SimpleJWT |
| `password_resets` | `user_id PK FK`, `token_hash UNIQUE`, `token_version`, `requested_at`, `expires_at` | ลิงก์ตั้งรหัสผ่านใหม่ล่าสุดของบัญชี แทน `accounts_passwordresetotp` |
| `samples` | `id BIGSERIAL PK`, `sample_id VARCHAR(64) UNIQUE CHECK (sample_id !~* '^TEST-')`, `food_feed_type`, `sub_type`, `region`, `province`, `district`, `collection_date DATE NULL`, `purpose`, `sample_type`, `processing_type`, `status`, `screening_result`, `collected_by`, `additional_info`, `recorded_by_id FK`, `updated_by_id FK`, `received_at`, timestamps | ยุบ `vegetation_variety` รวมเข้า `sub_type` เดียว, ตัด `sequence_number`, คง `collection_date NULL` ไม่สร้างวันที่ปลอม |
| `mycotoxin_results` | `sample_id FK`, `toxin_code`, `value NUMERIC NOT NULL`, `is_below_lod`, `unit`, `notes`, `updated_at`, `UNIQUE (sample_id, toxin_code)` | รับค่า finite ที่ไม่ติดลบโดยไม่บังคับ scale รักษา `0.00001` ตลอด Import → Export และใช้ flag บอก `<LOD` ซึ่งมีค่าเป็นศูนย์ [ข้อจำกัด SQL](../DatabaseERD/schema.sql) |
| `sample_process_logs` | `id`, `sample_id FK`, `state` (CHECK 6 ขั้น), `test_id`, `notes`, `conducted_by_id FK`, `performed_by`, `created_at` | ประวัติขั้นตอน ไม่แก้แถวเดิม ผู้ดูแลระบบถอยได้เฉพาะแถวล่าสุดโดยลบแถวนั้น ขั้นล่าสุดกำหนด `samples.status` เซิร์ฟเวอร์บังคับลำดับและบันทึกบัญชีจริงใน `conducted_by_id` ส่วน `performed_by` เก็บชื่อผู้ลงมือทำที่อาจไม่มีบัญชี (ระบบเดิมมีเฉพาะชื่อที่พิมพ์เอง) |
| `external_weather_cache` | `id`, `source`, `cache_key`, `payload JSONB`, `fetched_at`, `expires_at`, `UNIQUE (source, cache_key)` | แคชข้อมูล NASA POWER (`T2M`, `RH2M`, `PRECTOTCORR`, `TS`) คงแถวหมดอายุไว้ทำ stale fallback (`ON CONFLICT DO UPDATE`) |
| `audit_logs` | `id`, `actor_id FK`, `action`, `resource_type`, `resource_id`, `metadata JSONB`, `created_at` | บันทึกประวัติ Import, Overwrite, Update Results และ Export (`US-EXP-02`) — บันทึกการเข้าสู่ระบบและการจัดการบัญชีด้วย อ่านผ่าน `GET /api/v1/audit-logs` (`audit:view`) |
| `import_jobs` | `id`, `user_id FK`, `filename`, `file_sha256`, `mode`, `status`, ยอดแต่ละผล, `file_data BYTEA` (เฉพาะระหว่างทำ), `report BYTEA`, unique `user_id` ของงานที่ยังไม่จบ | งานนำเข้าเบื้องหลังและประวัติว่าใครนำเข้าไฟล์ไหน แทน `samples_dashboardimport` ของระบบเดิม |

---

## 3. Indexing และ Performance

```sql
-- 1. ขอบเขต own_samples (recorded_by_id) และ Default Sort ของตาราง Sample
CREATE INDEX idx_samples_owner_date ON samples (recorded_by_id, collection_date DESC NULLS LAST);
CREATE INDEX idx_samples_owner_province ON samples (recorded_by_id, province);
CREATE INDEX idx_samples_owner_received ON samples (recorded_by_id, received_at DESC, id DESC);
CREATE INDEX idx_samples_received_desc ON samples (received_at DESC, id DESC);

-- 2. ตัวกรองของรายการ, Export, Dashboard ภายใน และ Public Snapshot (lab_all_samples)
CREATE INDEX idx_samples_region_province_date ON samples (region, province, collection_date);
CREATE INDEX idx_samples_sub_type ON samples (sub_type);

-- 3. Partial Index สำหรับ KPI Positive Samples (> 0) และ Co-contamination (Q5)
CREATE INDEX idx_results_positive_sample_toxin
    ON mycotoxin_results (sample_id, toxin_code)
    WHERE value > 0;

CREATE INDEX idx_results_positive_toxin
    ON mycotoxin_results (toxin_code, sample_id)
    WHERE value > 0;

-- 4. Weather Cache & Audit Lookup
CREATE INDEX idx_weather_cache_source_expires ON external_weather_cache (source, expires_at);
CREATE INDEX idx_audit_logs_created ON audit_logs (created_at DESC);
CREATE INDEX idx_audit_logs_actor_action ON audit_logs (actor_id, action, created_at DESC);
-- 00005: activity log
CREATE INDEX idx_audit_logs_resource ON audit_logs (resource_type, resource_id, id DESC);
CREATE INDEX idx_audit_logs_actor_id ON audit_logs (actor_id, id DESC);
CREATE INDEX idx_audit_logs_action_id ON audit_logs (action, id DESC);

-- 5. อื่น ๆ ใน 00001: idx_samples_status ON samples (status) และ uq_users_email_ci ON users (LOWER(email))
--    idx_samples_owner_received / idx_samples_received_desc มาจาก 00002
--    idx_sample_process_logs_sample ON sample_process_logs (sample_id, id) มาจาก 00003
```

### การนับ KPI ตามขอบเขตและตัวกรอง

> ตัวอย่างนี้เป็นภาพประกอบแบบย่อ ไม่ใช่ SQL จริง: โค้ดจริงสร้าง `WHERE` ด้วย `samples.BuildWhere` ([`samples/query.go`](../../backend/internal/samples/query.go)) ตัวกรอง `region`/`province`/`sub_type` เป็น `= ANY($n::text[])` (OR ในฟิลด์เดียว AND ข้ามฟิลด์) และนับ Positive ด้วย `value > 0 AND NOT is_below_lod` (เทียบเท่า `value > 0` เพราะ `chk_below_lod_zero`)

ตัวอย่าง query ของ Dashboard ภายใน รับ `$1` เป็น scope ที่เซิร์ฟเวอร์ตรวจจาก Action แล้ว `$2` เป็นรหัสผู้ใช้ ส่วน `$3` ถึง `$7` คือตัวกรอง region, province, sub_type, from และ to ตามลำดับ ค่า `NULL` หมายถึงผู้ใช้เว้นตัวกรองนั้น

```sql
WITH per_sample AS (
    SELECT EXISTS (
        SELECT 1 FROM mycotoxin_results r
        WHERE r.sample_id = s.id AND r.value > 0
    ) AS positive
    FROM samples s
    WHERE ($1::text = 'lab_all_samples'
           OR ($1::text = 'own_samples' AND s.recorded_by_id = $2::bigint))
      AND ($3::text IS NULL OR s.region = $3)
      AND ($4::text IS NULL OR s.province = $4)
      AND ($5::text IS NULL OR s.sub_type = $5)
      AND ($6::date IS NULL OR s.collection_date >= $6)
      AND ($7::date IS NULL OR s.collection_date <= $7)
), counts AS (
    SELECT count(*) AS total_samples,
           count(*) FILTER (WHERE positive) AS positive_samples
    FROM per_sample
)
SELECT total_samples, positive_samples,
       COALESCE(100.0 * positive_samples / NULLIF(total_samples, 0), 0) AS positive_pct
FROM counts;
```

---

## 4. ข้อควรระวังในการ Migrate ข้อมูลจาก PostgreSQL ระบบเดิม

1. **รวมชนิดสินค้า:** `COALESCE(NULLIF(sub_type, ''), vegetation_variety)` → `samples.sub_type`
2. **บัญชีและ Role:** ใช้ Greenfield **Argon2id** สำหรับบัญชี email/password และ Google-only (`password_hash IS NULL`) แบบ invite-only โดยไม่มีการย้ายรหัสผ่าน PBKDF2 จากระบบเดิม ([`internal/auth`](../../backend/internal/auth/README.md))
3. **Sample เก่าที่ `recorded_by IS NULL`:** บทบาทแล็บทั้งสี่เห็นได้ แต่ `research_assistant` แก้ไม่ได้จนกว่า `Administrator` จะกำหนดเจ้าของ ([USER_STORIES.md#follow-ups](../UserStory/USER_STORIES.md#follow-ups))
4. **ความสะอาดของผลสารพิษ:** ตรวจแถวที่มีค่า `< 0` จาก CSV เดิมก่อนนำเข้า `CHECK (value >= 0)` และตรวจ `is_below_lod` ให้ตรงกับ `chk_below_lod_zero`
5. **คง `sample_id` ตรงต้นฉบับทุกอักขระ** เพื่อรักษา End-to-End Traceability (`US-EXP-01`)

---

## 5. PostgreSQL ใน Docker Compose (อ่านจาก `docker-compose.yml`)

| หัวข้อ | ค่า | ที่มา |
|---|---|---|
| Image | `postgres:16-alpine` | service `db` |
| Port บน host | `127.0.0.1:${DB_PORT:-5432}:5432` (โปรเจกต์นี้ตั้ง `DB_PORT=5436` ใน `.env`) | `docker-compose.yml`, [AGENTS.md](../../AGENTS.md) |
| Hardening | `no-new-privileges`, `cap_drop: ALL` + เพิ่มเฉพาะ `CHOWN`/`DAC_OVERRIDE`/`FOWNER`/`SETGID`/`SETUID`, `mem_limit: 512m` | `docker-compose.yml` (หมายเหตุ: service `db` ไม่ได้ `read_only` และไม่ได้รันเป็น uid 10001 ตามที่ AGENTS.md ระบุ — ต้องการ `NEEDS CONFIRMATION` ว่ายอมรับข้อยกเว้นสำหรับ image ของ Postgres) |
| Credentials | `POSTGRES_DB/USER/PASSWORD` ค่าเริ่มต้น `agriscan` | `docker-compose.yml` |
| Healthcheck | `pg_isready` ทุก 5 วินาที `retries: 10`; `api` รอ `service_healthy` | `docker-compose.yml` |
| Migration | แอปไม่รันเอง ในเครื่องต้องรัน `goose ... up` เอง ส่วน CI และสคริปต์ deploy เรียก `goose` ที่อยู่ใน image `api` กับไฟล์ใน `/app/db/migrations` | [`backend/Dockerfile`](../../backend/Dockerfile) · [`deploy`](../../infra/aws/deploy) |
