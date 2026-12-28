# Database ERD & SQL Schema (AgriScan Pro รุ่น Rewrite MVP)

แผนภาพและสคีมาฐานข้อมูล PostgreSQL 16 ฉบับกระชับสำหรับรุ่น MVP — อ้างอิงจาก `DB_Document.md` (ใน repository เดิม) แล้วตัดตารางที่อยู่นอกขอบเขต MVP, ตาราง Django boilerplate และตาราง premature abstraction ออกทั้งหมด ลดจาก **26 ตารางในระบบเดิม เหลือเพียง 10 ตารางหลัก** [ต้นฉบับ ERD (draw.io)](./AgriScan-Database-ERD.drawio) · [PostgreSQL Schema (สำเนาของ goose migrations 00001–00010)](./schema.sql) · [Data Dictionary](./DataDictionary.md) · [Database Tech Stack](../TechStack/Database.md) · [บันทึกส่งต่อ](../agent.md)

---

## 1. Entity-Relationship Diagram (10 Tables · PostgreSQL 16)

สถานะ: **IMPLEMENTED** — สคีมาจริงอยู่ใน [`backend/db/migrations/`](../../backend/db/migrations/) (`00001_initial_schema.sql`, `00002_samples_received_at_indexes.sql`, `00003_sample_process_logs.sql`, `00004_users_temporary_password.sql`, `00005_audit_log_indexes.sql`, `00006_process_log_performed_by.sql`, `00007_import_jobs.sql`, `00008_user_sessions.sql`, `00009_legacy_roles.sql`, `00010_password_resets.sql`) และ [`schema.sql`](./schema.sql) ในโฟลเดอร์นี้เป็นสำเนาเอกสารที่ต่อไฟล์ทั้งสิบตามลำดับ (ซิงก์ตรงกับ migration) รายละเอียดทุกคอลัมน์ ผู้เขียน/ผู้อ่าน และจุดบังคับกติกาอยู่ใน [DataDictionary.md](./DataDictionary.md)

> **หมายเหตุ:** `erd.svg` และ `AgriScan-Database-ERD.drawio` แก้ด้วยมือ (ไม่ได้สร้างจาก migration) ตรวจตารางให้ตรงกับ `00001`–`00010` เมื่อ 28 ธันวาคม 2026 (CHECK ของ `users.role` มี 5 ค่าตาม `00009` ซึ่งแทนที่ CHECK เดิมของ `00001` ที่ยังเห็นใน `schema.sql`) หากไม่ตรงกัน ให้ยึด Mermaid ด้านล่างและ [`schema.sql`](./schema.sql)

```mermaid
erDiagram
    users ||--o{ user_auth_providers : "CASCADE"
    users ||--o{ user_sessions : "CASCADE"
    users ||--o| password_resets : "CASCADE"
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
    password_resets {
        bigint user_id PK "FK users, newest link only"
        bytea token_hash UK "SHA-256 of the token in the link"
        int token_version "users.token_version at the request"
        timestamptz requested_at
        timestamptz expires_at "30 minutes"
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

![แผนภาพ Database ERD รุ่น MVP จำนวน 10 ตารางหลัก](./erd.svg)

---

## 2. สรุปการตัดทอนจากฐานข้อมูลเดิม (26 Tables → 10 Tables)

### 2.1 ตารางที่ตัดออก (19 ตารางจากระบบเดิม + ตัดตารางเก็งอนาคต)

| กลุ่มตารางที่ตัดออก | เหตุผลและสิ่งที่ใช้แทนใน MVP |
|---|---|
| `samples_predictioncontext`, `samples_predictionestimate`, `notifications_notification`, `core_homepagecontent` | ฟีเจอร์นอกขอบเขต MVP (ML, Notifications, Homepage CMS ตาม Q6) |
| `accounts_passwordresetotp`, `accounts_emailchangerequest`, `accounts_useractionlog` | รหัส OTP แทนด้วยลิงก์ใน `password_resets` ตารางเดียว แถวเดียวต่อบัญชี (Administrator ยังออกรหัสผ่านชั่วคราวได้); การเปลี่ยนอีเมลทำโดย Administrator; ประวัติสำคัญรวมใน `audit_logs` เดียว |
| `samples_dashboardimport` *(และไม่สร้างตาราง `import_sessions`)* | แทนด้วย `import_jobs` ตารางเดียว หนึ่งแถวต่อหนึ่งไฟล์ เก็บว่าใครนำเข้าและได้ผลอย่างไร Preview ยังเป็นแบบ Stateless และไม่มีตาราง staging รายแถว ตัวไฟล์อยู่ในแถวเฉพาะระหว่างที่งานยังไม่จบ จึงไม่ต้องมี cleanup job |
| `token_blacklist_outstandingtoken`, `token_blacklist_blacklistedtoken` | แทนที่ด้วย `user_sessions` ตารางเดียว: เก็บเฉพาะ session ที่ยังเปิดอยู่ ลบแถว = ออกจากระบบเครื่องนั้นทันที จึงไม่ต้องเก็บรายการ token ที่ถูกยกเลิก · `users.token_version` จบทุก session พร้อมกันเมื่อเปลี่ยนรหัสผ่านหรือสิทธิ์ |
| 9 ตารางระบบ Django (`auth_group`, `auth_permission`, `django_session`, ฯลฯ) *(และไม่สร้าง `roles`/`role_permissions`/`toxin_catalog` ใน DB ตอน MVP)* | 5 บทบาทบัญชี + `guest` ผู้ที่ไม่เข้าสู่ระบบ รวม 14 Actions อยู่ใน Go Policy Map (`internal/rbac/policy.go`) ที่แยก Action + DataScope ชัดเจน (ย้ายขึ้น DB ได้เมื่อมี Custom Role UI) และ 41 สารพิษคงที่อยู่ใน `internal/samples/toxins.go` (0 join, 0 seed drift) |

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
| `users` → `password_resets` (`user_id`) | `1 : 0..1` | `CASCADE` · ลิงก์ล่าสุดของบัญชีเท่านั้น |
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

ใช้คำสั่งครั้งเดียว `agriscan import-legacy` อ่านสำเนาฐานเดิมจาก `LEGACY_DATABASE_URL` แบบอ่านอย่างเดียว และเขียนปลายทางที่ `DATABASE_URL` ค่าเริ่มต้นเป็นโหมดลองที่พิมพ์รายงานโดยไม่เขียน ต้องใส่ `-write` จึงเขียนจริง สำรองฐานปลายทางก่อน `-write` บทบาทของโปรแกรม (`agriscan_app` ใน [`infra/aws/db-grants.sql`](../../infra/aws/db-grants.sql)) มี `SELECT`/`INSERT` บน `samples` และ `mycotoxin_results` มี `SELECT`/`INSERT` บน `sample_process_logs` และมี `SELECT` บน `users` จึงพอสำหรับฝั่งปลายทาง สำเนาฐานเดิมต้องให้ `SELECT` บน `accounts_user` `samples_sample` `samples_mycotoxinresult` และ `samples_processlog` คำสั่งไม่อ่านคอลัมน์ `password` และไม่สร้างบัญชี คำสั่งเก็บข้อมูลทั้งหมดไว้ในหน่วยความจำ ตัวอย่างที่สร้างขึ้น 20,000 รายการกับผลตรวจ 800,000 ค่าใช้ประมาณ 850 MB และเขียนเสร็จใน 21 วินาทีบนเครื่องพัฒนา ใน container ที่จำกัด 512 MB เหมือน `api` ลองแล้วผ่านที่ 10,000 ตัวอย่างกับผลตรวจ 400,000 ค่า ถ้าข้อมูลใหญ่กว่านั้นให้รันโปรแกรมนอก container

Compose ไม่ส่ง `LEGACY_DATABASE_URL` ให้ `api` ที่รันอยู่ เพราะใช้แค่ครั้งเดียว ให้ส่งเฉพาะรอบที่ย้าย ตัวอย่างบนเครื่อง EC2 ใน shell ของ root (host ใน DSN ต้องเรียกได้จากใน container):

```bash
cd /opt/agriscan
read -rs LEGACY_DATABASE_URL && export LEGACY_DATABASE_URL
docker compose --env-file .env.ec2 -f docker-compose.ec2.yml run --rm --no-deps -T -e LEGACY_DATABASE_URL api import-legacy > import-trial.txt
```

อ่านรายงานใน `import-trial.txt` และสำรองฐานปลายทางก่อน แล้วจึงรันคำสั่งเดิมโดยเติม `-write` ท้าย `import-legacy`

1. รวมชนิดสินค้าด้วย `COALESCE(NULLIF(sub_type, ''), vegetation_variety)` ถ้าว่างทั้งคู่ หรือเป็นช่องว่างอย่างเดียว ให้กันตัวอย่างไว้ รหัสตัวอย่างต้องเป็นรูปที่โปรแกรมเปิดได้อยู่แล้ว ถ้ามีช่องว่างหัวท้ายหรือตัวอักษรที่การตรวจของเราไม่รับ ให้กันไว้และบอกเหตุผล ข้าม `TEST-*` โดยไม่สนตัวพิมพ์ และข้ามทั้งตัวอย่างถ้ารหัสนั้นมีในปลายทางแล้ว จึงรันซ้ำแล้วไม่เขียนทับ `received_at` `created_at` และ `updated_at` คงค่าเดิม `collection_date` ที่เป็น `NULL` คงเป็น `NULL` `collected_by` และ `additional_info` ที่ว่างเป็น `NULL` เหมือนตอนสร้างตัวอย่างในโปรแกรม
2. จังหวัดจับคู่ผ่านแคตตาล็อก 77 จังหวัด ทั้งชื่อไทยและอังกฤษ ถ้าว่าง เป็น `Unknown` หรือไม่อยู่ในแคตตาล็อก ให้กันตัวอย่างไว้และใส่รหัสในรายงาน ถ้าภูมิภาคว่างหรือไม่รู้จัก ให้ใช้ภูมิภาคของจังหวัด ถ้าภูมิภาคชี้ไปคนละภาคกับจังหวัด ให้กันตัวอย่างไว้ ค่าเลือกที่ว่างเป็น `NULL` ค่าที่ CHECK ของปลายทางไม่รับให้กันตัวอย่างไว้ ไม่ตัดข้อความที่ยาวเกินคอลัมน์ และไม่ตัด notes ที่ยาวเกิน 4,096 ตัวอักษร
3. เจ้าของจับคู่ `recorded_by_id` และ `updated_by_id` ด้วย `lower(email)` กับบัญชีที่มีอยู่ จับคู่ไม่ได้ให้ว่าง รายงานนับตัวอย่างที่ไม่มีผู้บันทึก และแสดงอีเมลเดิมที่หาบัญชีไม่เจอพร้อมจำนวนตัวอย่าง
4. อ่านค่าผลตรวจเป็น `value::text::numeric::text` ให้ PostgreSQL เขียนเลขแบบไม่มีเลขชี้กำลัง แล้วเก็บเป็น `numeric` โดยไม่ผ่าน `float64` ค่าศูนย์เก็บเป็น `0` ถ้า `is_below_lod` และค่าเป็น `NULL` หรือศูนย์ ให้เก็บ `0, true` ถ้า `value` เป็น `NULL` โดยไม่มี flag หรือค่าติดลบ `NaN` ไม่จำกัด หรือ flag คู่กับค่าที่มากกว่าศูนย์ ให้กันเฉพาะผลนั้นและใส่รหัสตัวอย่าง ชื่อสาร และเหตุผลในรายงาน รหัสสารต้องตรงกับแคตตาล็อกตามตัวพิมพ์ ถ้าเขียนคนละแบบ เช่น `afb1` ให้กันผลนั้นไว้ `unit` ไปกับผลนั้น `updated_at` ของผลคือ `timestamp` เดิม
5. ย้ายขั้นตอนตามลำดับ `timestamp, id` ใส่ชื่อผู้ทำจาก `conducted_by` ลง `performed_by` และให้ `conducted_by_id` เป็น `NULL` คงแถวเดิมไว้ ถ้าไม่มีขั้นตอนให้เพิ่ม `registered` ที่ `received_at` ถ้าสถานะเป็น `completed` หรือตัวอย่างมีผลหรือค่าคัดกรองแล้วแต่ขั้นสุดท้ายยังไม่ใช่ `completed` ให้เพิ่มขั้น `completed` พร้อมหมายเหตุว่าเพิ่มตอนย้ายข้อมูล เวลาของขั้นที่เพิ่มคือค่าที่ช้าสุดใน `updated_at` `received_at` และเวลาของขั้นสุดท้ายที่มีอยู่ ถ้าสถานะเดิมเป็น `flagged` ให้คงไว้ นอกนั้นให้เทียบสถานะเดิมกับสถานะตามขั้นสุดท้ายหลังเพิ่มขั้นตอน แล้วใช้ค่าที่ไปไกลกว่าตามลำดับ `pending` `in_progress` `completed` เช่น ตัวอย่างที่เดิมเป็น `pending` และมีผลตรวจจะเป็น `completed` ส่วนตัวอย่างที่เดิมเป็น `in_progress` และไม่มีขั้นตอนยังคงเป็น `in_progress`
6. รายงานพิมพ์สี่ตัวเลขของแต่ละฝั่ง คือตัวอย่าง ผล ขั้นตอน และตัวอย่างที่พบสาร (`value > 0` และไม่ใช่ต่ำกว่า LOD) โดยบอกจำนวนในฐานเดิม จำนวนที่ย้าย จำนวนที่ไม่ย้ายเพราะตัวอย่างถูกข้ามหรือกันไว้ และผลที่กันไว้โดยตัวอย่างยังย้าย จากนั้นบอกจำนวนปลายทางก่อนและหลัง รวมทั้งขั้นที่เพิ่มเอง ถัดจากจำนวนขั้นที่เพิ่ม ให้แสดงจำนวนตัวอย่างที่เปลี่ยนสถานะตอนย้ายแยกอีกบรรทัด ไม่นับตัวอย่างที่ข้ามหรือกันไว้ ท้ายรายงานแสดงสถานะเดิม สถานะใหม่ และจำนวนตัวอย่าง คู่ละบรรทัด ตัวอย่างที่พบสารแล้วย้ายได้แต่ผลที่พบถูกกันหมด นับเป็นไม่ย้ายในตัวเลขนี้ ถ้ารันซ้อนกัน คำสั่งลองล็อกแล้วจบถ้ามีรอบอื่นถืออยู่ ถ้ามีตัวอย่างถูกสร้างในปลายทางระหว่างอ่านกับเขียน จะไม่เขียนอะไรและบอกให้รันใหม่ได้ โหมดลองขึ้นต้นด้วยว่ายังไม่เขียน และให้สำรองฐานแล้วรันอีกครั้งด้วย `-write` นับและแสดงตัวอย่างที่ไม่มีชนิดอาหารหรืออาหารสัตว์ และเรียงรายการที่คนต้องตรวจเพื่อให้เทียบรายงานสองฉบับด้วย `diff` ได้ โหมดลองกับโหมดเขียนบนข้อมูลชุดเดียวกันให้รายงานต่างกันแค่บรรทัดแรก
