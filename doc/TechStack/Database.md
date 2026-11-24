# Tech Stack: Database (AgriScan Pro รุ่น Rewrite)

> **สถานะเอกสาร**: บันทึกการตัดสินใจ Database ฉบับกระชับสำหรับรุ่น MVP — ลดจาก 26 ตารางระบบเดิมเหลือ **6 ตารางหลัก** (22 พฤศจิกายน 2026)  
> **เอกสารที่เกี่ยวข้อง**: [บันทึกส่งต่อ](../agent.md) · [Backend](./Backend.md) · [Database ERD & SQL](../DatabaseERD/README.md) · [Permission Matrix](../PermissionMatrix/README.md#matrix)

---

## 1. Database Engine และเครื่องมือที่เลือก

| ชั้นงาน | เทคโนโลยี | สถานะ | เหตุผล |
|---|---|---|---|
| **Primary RDBMS** | **PostgreSQL 16** | `[ทีมยืนยัน]` | ฐานข้อมูลหนึ่งชุดต่อแล็บสำหรับแบบ MVP ใช้ client major 16 สำหรับ dump/restore |
| **Go Driver & Pool** | **`pgx/v5`** (`pgxpool` + `pgx.CollectRows` + `pgx.CopyFrom`) | `[ค่าตั้งต้นที่เสนอ]` | Driver native ที่เร็วที่สุดใน Go เขียน SQL ตรง ๆ โดยไม่ต้องมี ORM หรือ `sqlc` codegen pipeline |
| **Migrations** | **`pressly/goose/v3`** | `[ค่าตั้งต้นที่เสนอ]` | คุม migration ด้วยไฟล์ SQL ที่ตรวจสอบและ rollback ได้ชัดเจน ([schema.sql](../DatabaseERD/schema.sql)) |
| **Test Parity** | **PostgreSQL 16 จริงใน CI (`testcontainers-go`)** | `[ค่าตั้งต้นที่เสนอ]` | แก้ปัญหาของระบบเดิมที่รัน CI บน SQLite แต่ production เป็น PostgreSQL |

---

## 2. กลุ่มตารางหลักของ MVP (6 Domain Tables)

อ้างอิงจากโมเดลระบบเดิม (`backend/samples/models.py` และ `backend/accounts/models.py` ใน repository เดิม) แล้วตัดตารางที่เกินความจำเป็นใน MVP ออกทั้งหมด (ดูรายละเอียดการตัดทอน 26 → 6 ตารางใน [DatabaseERD/README.md](../DatabaseERD/README.md)):

| ตาราง | คอลัมน์สำคัญ / Constraint | บทบาทและสิ่งที่ปรับปรุงจากระบบเดิม |
|---|---|---|
| `users` | `id`, `email` (`LOWER(email)` unique), `name`, `password_hash`, `role`, `token_version`, `is_active`, timestamps | ล็อกอินด้วย email ระบบใหม่ใช้ Greenfield **Argon2id** และ Google-only ใช้ `NULL` (ไม่มี migration จาก Django PBKDF2) กำหนดสิทธิ์ด้วย `role` คู่กับ Go Policy Map |
| `user_auth_providers` | `id`, `user_id FK`, `provider` (`google`), `provider_user_id`, `email`, `last_used_at`, `UNIQUE (provider, provider_user_id)` | ผูกบัญชี Google OIDC แบบ invite-only |
| `samples` | `id BIGSERIAL PK`, `sample_id VARCHAR(64) UNIQUE CHECK (sample_id !~* '^TEST-')`, `food_feed_type`, `sub_type`, `region`, `province`, `district`, `collection_date DATE NULL`, `purpose`, `sample_type`, `processing_type`, `status`, `screening_result`, `collected_by`, `additional_info`, `recorded_by_id FK`, `updated_by_id FK`, timestamps | ยุบ `vegetation_variety` รวมเข้า `sub_type` เดียว, ตัด `sequence_number` และ `process_logs`, คง `collection_date NULL` ไม่สร้างวันที่ปลอม |
| `mycotoxin_results` | `sample_id FK`, `toxin_code`, `value NUMERIC NOT NULL`, `is_below_lod`, `unit`, `notes`, `updated_at`, `UNIQUE (sample_id, toxin_code)` | รับค่า finite ที่ไม่ติดลบโดยไม่บังคับ scale รักษา `0.00001` ตลอด Import → Export และใช้ flag บอก `<LOD` ซึ่งมีค่าเป็นศูนย์ [ข้อจำกัด SQL](../DatabaseERD/schema.sql) |
| `external_weather_cache` | `id`, `source`, `cache_key`, `payload JSONB`, `fetched_at`, `expires_at`, `UNIQUE (source, cache_key)` | แคชข้อมูล NASA POWER (`T2M`, `RH2M`, `PRECTOTCORR`, `TS`) คงแถวหมดอายุไว้ทำ stale fallback (`ON CONFLICT DO UPDATE`) |
| `audit_logs` | `id`, `actor_id FK`, `action`, `resource_type`, `resource_id`, `metadata JSONB`, `created_at` | บันทึกประวัติ Import, Overwrite และ Export (`US-EXP-02`) |

---

## 3. Indexing และ Performance

```sql
-- 1. ขอบเขต Researcher (own_samples) และ Default Sort สำหรับตาราง Sample, Export และ Dashboard ภายใน
CREATE INDEX idx_samples_owner_date ON samples (recorded_by_id, collection_date DESC NULLS LAST);
CREATE INDEX idx_samples_owner_province ON samples (recorded_by_id, province);
CREATE INDEX idx_samples_owner_received ON samples (recorded_by_id, received_at DESC, id DESC);
CREATE INDEX idx_samples_received_desc ON samples (received_at DESC, id DESC);

-- 2. ตัวกรอง Dashboard ภายในและ Public Snapshot (Administrator / lab_all_samples)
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
```

### การนับ KPI ตามขอบเขตและตัวกรอง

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
3. **Sample เก่าที่ `recorded_by IS NULL`:** ให้ `Administrator` กำหนดเจ้าของก่อนย้าย หรือคงให้เห็นได้เฉพาะ `Administrator` ([USER_STORIES.md#follow-ups](../UserStory/USER_STORIES.md#follow-ups))
4. **ความสะอาดของผลสารพิษ:** ตรวจแถวที่มีค่า `< 0` จาก CSV เดิมก่อนนำเข้า `CHECK (value >= 0)` และตรวจ `is_below_lod` ให้ตรงกับ `chk_below_lod_zero`
5. **คง `sample_id` ตรงต้นฉบับทุกอักขระ** เพื่อรักษา End-to-End Traceability (`US-EXP-01`)
