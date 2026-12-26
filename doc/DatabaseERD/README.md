# Database ERD & SQL Schema (AgriScan Pro รุ่น Rewrite MVP)

แผนภาพและสคีมาฐานข้อมูล PostgreSQL 16 ฉบับกระชับสำหรับรุ่น MVP — อ้างอิงจาก `DB_Document.md` (ใน repository เดิม) แล้วตัดตารางที่อยู่นอกขอบเขต MVP, ตาราง Django boilerplate และตาราง premature abstraction ออกทั้งหมด ลดจาก **26 ตารางในระบบเดิม เหลือเพียง 9 ตารางหลัก** [ต้นฉบับ ERD (draw.io)](./AgriScan-Database-ERD.drawio) · [PostgreSQL Schema (สำเนาของ goose migrations 00001–00009)](./schema.sql) · [Data Dictionary](./DataDictionary.md) · [Database Tech Stack](../TechStack/Database.md) · [บันทึกส่งต่อ](../agent.md)

---

## 1. Entity-Relationship Diagram (9 Tables · PostgreSQL 16)

สถานะ: **IMPLEMENTED** — สคีมาจริงอยู่ใน [`backend/db/migrations/`](../../backend/db/migrations/) (`00001_initial_schema.sql`, `00002_samples_received_at_indexes.sql`, `00003_sample_process_logs.sql`, `00004_users_temporary_password.sql`, `00005_audit_log_indexes.sql`, `00006_process_log_performed_by.sql`, `00007_import_jobs.sql`, `00008_user_sessions.sql`, `00009_legacy_roles.sql`) และ [`schema.sql`](./schema.sql) ในโฟลเดอร์นี้เป็นสำเนาเอกสารที่ต่อไฟล์ทั้งเก้าตามลำดับ (ซิงก์ตรงกับ migration) รายละเอียดทุกคอลัมน์ ผู้เขียน/ผู้อ่าน และจุดบังคับกติกาอยู่ใน [DataDictionary.md](./DataDictionary.md)

> **หมายเหตุ:** `erd.svg` และ `AgriScan-Database-ERD.drawio` แก้ด้วยมือ (ไม่ได้สร้างจาก migration) ตรวจตารางให้ตรงกับ `00001`–`00008` เมื่อ 25 ธันวาคม 2026 หลัง `00009` ขยาย `users.role` ฉลาก `administrator / researcher` ในข้อความของ `erd.svg` และในตาราง `users` (cell `tbl-users`) ของ `AgriScan-Database-ERD.drawio` จึงล้าสมัย (CHECK สุดท้ายมี 5 ค่าตาม Mermaid/`schema.sql` ส่วน `00001` ที่ยังเห็นใน `schema.sql` ถูก `ALTER TABLE` ใน `00009` ท้ายไฟล์แทนที่) หากไม่ตรงกัน ให้ยึด Mermaid ด้านล่างและ [`schema.sql`](./schema.sql)

```mermaid
erDiagram
    users ||--o{ user_auth_providers : "CASCADE"
    users ||--o{ user_sessions : "CASCADE"
    users |o--o{ samples : "recorded_by_id SET NULL"
    users |o--o{ samples : "updated_by_id SET NULL"
    users |o--o{ audit_logs : "actor_id SET NULL"
    samples ||--o{ mycotoxin_results : "CASCADE"
    samples ||--o{ sample_process_logs : "CASCADE"
    users |o--o{ sample_process_logs : "conducted_by_id SET NULL"
    users |o--o{ import_jobs : "user_id SET NULL"

    users {
        bigint id PK
        varchar email "unique on LOWER(email)"
        varchar name
        text password_hash "NULL for Google-only"
        varchar role "administrator, head_researcher, researcher, research_assistant, user (no guest)"
        int token_version "default 1"
        boolean is_active
        timestamptz created_at
        timestamptz updated_at
        timestamptz temporary_password_expires_at "NULL unless the password is temporary"
    }
    user_auth_providers {
        bigint id PK
        bigint user_id FK
        varchar provider "google"
        varchar provider_user_id
        varchar email
        timestamptz last_used_at
        timestamptz created_at
    }
    user_sessions {
        bigint id PK "named by every token of the device"
        bigint user_id FK
        timestamptz created_at
        timestamptz expires_at "moved by every refresh"
    }
    samples {
        bigint id PK
        varchar sample_id UK "no TEST- prefix"
        varchar food_feed_type
        varchar sub_type
        varchar region
        varchar province
        varchar district
        date collection_date "NULL never auto-filled"
        varchar purpose
        varchar sample_type
        varchar processing_type
        varchar status
        varchar screening_result
        varchar collected_by
        text additional_info
        bigint recorded_by_id FK
        bigint updated_by_id FK
        timestamptz received_at
        timestamptz created_at
        timestamptz updated_at
    }
    mycotoxin_results {
        bigint id PK
        bigint sample_id FK
        varchar toxin_code "UK with sample_id"
        numeric value "exact decimal"
        boolean is_below_lod
        varchar unit
        text notes
        timestamptz updated_at
    }
    sample_process_logs {
        bigint id PK
        bigint sample_id FK
        varchar state "6 process states"
        varchar test_id
        text notes
        bigint conducted_by_id FK "account that recorded the step"
        varchar performed_by "who did the work, empty when the same person"
        timestamptz created_at
    }
    external_weather_cache {
        bigint id PK
        varchar source "UK with cache_key"
        varchar cache_key
        jsonb payload
        timestamptz fetched_at
        timestamptz expires_at
    }
    audit_logs {
        bigint id PK
        bigint actor_id FK
        varchar action
        varchar resource_type
        varchar resource_id
        jsonb metadata "import_id and row_number for an imported row"
        timestamptz created_at
    }
    import_jobs {
        bigint id PK
        bigint user_id FK "UK while the job is unfinished"
        varchar filename
        char file_sha256
        varchar mode
        varchar duplicate_policy "create only"
        text_array confirmed_ids
        bytea file_data "emptied when the job ends"
        varchar status "queued, processing, completed, failed"
        varchar error_code "failed only"
        integer total_rows
        integer processed_rows
        integer created_count
        integer overwritten_count
        integer updated_count
        integer skipped_count
        integer unmatched_count
        integer failed_count
        bytea report "gzip JSON of the rows not saved"
        timestamptz created_at
        timestamptz started_at
        timestamptz finished_at
    }
```

`external_weather_cache` ไม่มี FK ไปตารางอื่น (แยกอิสระ) จึงไม่มีเส้นในแผนภาพ

ภาพ SVG (แก้ด้วยมือ ตามหมายเหตุด้านบน):

![แผนภาพ Database ERD รุ่น MVP จำนวน 9 ตารางหลัก](./erd.svg)

---

## 2. สรุปการตัดทอนจากฐานข้อมูลเดิม (26 Tables → 9 Tables)

### 2.1 ตารางที่ตัดออก (19 ตารางจากระบบเดิม + ตัดตารางเก็งอนาคต)

| กลุ่มตารางที่ตัดออก | เหตุผลและสิ่งที่ใช้แทนใน MVP |
|---|---|
| `samples_predictioncontext`, `samples_predictionestimate`, `notifications_notification`, `core_homepagecontent` | ฟีเจอร์นอกขอบเขต MVP (ML, Notifications, Homepage CMS ตาม Q6) |
| `accounts_passwordresetotp`, `accounts_emailchangerequest`, `accounts_useractionlog` | ไม่ส่งอีเมล (Administrator ออกรหัสผ่านชั่วคราวและเปลี่ยนอีเมลให้); ประวัติสำคัญรวมใน `audit_logs` เดียว |
| `samples_dashboardimport` *(และไม่สร้างตาราง `import_sessions`)* | แทนด้วย `import_jobs` ตารางเดียว หนึ่งแถวต่อหนึ่งไฟล์ เก็บว่าใครนำเข้าและได้ผลอย่างไร Preview ยังเป็นแบบ Stateless และไม่มีตาราง staging รายแถว ตัวไฟล์อยู่ในแถวเฉพาะระหว่างที่งานยังไม่จบ จึงไม่ต้องมี cleanup job |
| `token_blacklist_outstandingtoken`, `token_blacklist_blacklistedtoken` | แทนที่ด้วย `user_sessions` ตารางเดียว: เก็บเฉพาะ session ที่ยังเปิดอยู่ ลบแถว = ออกจากระบบเครื่องนั้นทันที จึงไม่ต้องเก็บรายการ token ที่ถูกยกเลิก · `users.token_version` จบทุก session พร้อมกันเมื่อเปลี่ยนรหัสผ่านหรือสิทธิ์ |
| 9 ตารางระบบ Django (`auth_group`, `auth_permission`, `django_session`, ฯลฯ) *(และไม่สร้าง `roles`/`role_permissions`/`toxin_catalog` ใน DB ตอน MVP)* | 5 บทบาทบัญชี + `guest` ผู้ที่ไม่เข้าสู่ระบบ รวม 13 Actions อยู่ใน Go Policy Map (`internal/rbac/policy.go`) ที่แยก Action + DataScope ชัดเจน (ย้ายขึ้น DB ได้เมื่อมี Custom Role UI) และ 41 สารพิษคงที่อยู่ใน `internal/samples/toxins.go` (0 join, 0 seed drift) |

### 2.2 คอลัมน์เดิมที่ปรับเพื่อลดหนี้ทางเทคนิค

| ตารางใหม่ | คอลัมน์ที่ตัด / ปรับปรุง |
|---|---|
| `users` | ตัด `username`, `first_name`/`last_name`, `is_staff`, `is_superuser` → ล็อกอินด้วย `LOWER(email)` unique + `role` (`administrator`/`head_researcher`/`researcher`/`research_assistant`/`user` ตาม `00009`) + `token_version` |
| `samples` | ตัด `vegetation_variety` (ยุบเข้า `sub_type` เดียว) และ `sequence_number` · คง `collection_date NULL` · เพิ่ม `CHECK (sample_id !~* '^TEST-')` |
| `mycotoxin_results` | ใช้ `NUMERIC` แบบไม่ระบุ scale เก็บทศนิยมไม่ติดลบที่มีค่าจำกัด จึงเก็บ `0.00001` ได้ครบ `is_below_lod` แยก `<LOD` จากเลขศูนย์จริง ใช้ partial index `WHERE value > 0` สำหรับค้นผลบวกของแต่ละ Sample |

---

## 3. สรุปความสัมพันธ์ (Relationships)

| ตารางต้นทาง → ปลายทาง | ความสัมพันธ์ | กติกา `ON DELETE` |
|---|---|---|
| `users` → `user_auth_providers` | `1 : 0..N` | `CASCADE` |
| `users` → `user_sessions` (`user_id`) | `1 : 0..N` | `CASCADE` · หนึ่งแถวต่อหนึ่งอุปกรณ์ที่ยังเข้าสู่ระบบ |
| `users` → `samples` (`recorded_by_id`, `updated_by_id`) | `1 : 0..N` | `SET NULL` (ข้อมูลแล็บไม่หายแม้ปิดบัญชี) |
| `users` → `audit_logs` (`actor_id`) | `1 : 0..N` | `SET NULL` |
| `users` → `user_auth_providers` ต่อ provider | `1 : 0..1` ต่อ `provider` | `UNIQUE (user_id, provider)` และ `UNIQUE (provider, provider_user_id)` |
| `samples` → `mycotoxin_results` | `1 : 0..N` | `CASCADE` |
| `samples` → `sample_process_logs` | `1 : 0..N` | `CASCADE` |
| `users` → `sample_process_logs` (`conducted_by_id`) | `1 : 0..N` | `SET NULL` |
| `users` → `import_jobs` (`user_id`) | `1 : 0..N` | `SET NULL` · บัญชีหนึ่งมีงานที่ยังไม่จบได้ครั้งละหนึ่งงาน (partial unique index) |
| `external_weather_cache` | Standalone | แคช NASA POWER (`UNIQUE (source, cache_key)`, `ON CONFLICT DO UPDATE`) |

---

## 4. แนวทาง Migrate ข้อมูลจากฐานข้อมูลเดิม

สมมติฐานของ schema คือหนึ่งฐานข้อมูลมีข้อมูลของแล็บเดียว `lab_all_samples` จึงครอบคลุม Sample ทั้งฐาน หากจะรวมหลายแล็บในฐานเดียว ให้เพิ่มความสัมพันธ์แล็บในบัญชีและ Sample รวมถึงขอบเขตของรหัสตัวอย่างก่อนย้ายข้อมูล

<a id="account-migration"></a>

### บัญชีและการเข้าสู่ระบบครั้งแรก (Greenfield Auth)

1. ใช้การยืนยันตัวตนแบบ Greenfield ตามกติกาวิศวกรรมของโปรเจกต์ — **ไม่มีการย้ายรหัสผ่าน `pbkdf2_sha256` หรือ auto-upgrade จาก Django เดิม** ([`internal/auth`](../../backend/internal/auth/README.md))
2. บัญชีที่ใช้ email/password ใช้ **Argon2id** (`$argon2id$v=19$m=65536,t=3,p=4`) เท่านั้น ส่วนบัญชีที่เข้าสู่ระบบด้วย **Google OIDC** แบบ invite-only ตั้ง `password_hash = NULL` และผูก `user_auth_providers` กับ `provider_user_id` ที่ยืนยันแล้ว
3. ค่า `role` ในตาราง `users` ต้องเป็นหนึ่งใน 5 บทบาทบัญชีที่ `00009_legacy_roles.sql` อนุญาต (`administrator`, `head_researcher`, `researcher`, `research_assistant`, `user` — ไม่รับ `guest` และ `guest` ไม่ใช่บทบาทบัญชี) บัญชี `researcher` ที่มีอยู่แล้วคงเป็น `researcher` เพราะ `00009` ขยาย `CHECK` อย่างเดียว ไม่แปลงค่าเดิม ส่วนการสร้างบัญชีใหม่ให้เลือกจาก 5 ค่านี้เท่านั้น ตรวจสถานะ `is_active` และทดสอบวันเปิดระบบด้วยบัญชี email/password, Google-only และบัญชีที่ถูกปิดใช้งาน (`is_active = false`)

### Sample และผลตรวจ

1. รวมชนิดสินค้าด้วย `COALESCE(NULLIF(sub_type, ''), vegetation_variety)` ข้าม `TEST-*` และรักษาเจ้าของกับ `received_at` เดิม แถวที่ยังไม่มีเจ้าของอยู่ในรายการให้แล็บตรวจ [ประเด็นย่อย](../UserStory/USER_STORIES.md#follow-ups)
2. ย้ายค่าตัวเลขเดิมโดยไม่ปัดสี่ตำแหน่ง หาก `is_below_lod` ยืนยันว่าต่ำกว่า LOD และค่าเดิมเป็นศูนย์หรือ `NULL` ให้เก็บ `0, true` หาก `value IS NULL` และไม่มี flag ให้แยกตรวจเทียบกับแหล่งเดิม รวมถึงแถวค่าติดลบ ค่าที่ไม่จำกัด หรือ flag ที่ขัดกับค่าจริง ก่อนรับเข้าตารางผลตรวจ
3. ย้ายชื่อผู้ดำเนินการที่ระบบเดิมเก็บเป็นข้อความไปที่ `sample_process_logs.performed_by` และปล่อย `conducted_by_id` เป็น `NULL` เว้นแต่ยืนยันได้ว่าเป็นบัญชีใด
4. เทียบจำนวน Sample ที่อยู่ในขอบเขตและจำนวน Sample ที่มีผล `> 0` ระหว่างต้นทางกับปลายทาง พร้อมตรวจแถวผลตรวจที่แยกไว้และตัวอย่าง `0`, `<LOD`, `0.00001` ในไฟล์ส่งออก
