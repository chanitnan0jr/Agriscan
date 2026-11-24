# Database ERD & SQL Schema (AgriScan Pro รุ่น Rewrite MVP)

แผนภาพและสคีมาฐานข้อมูล PostgreSQL 16 ฉบับกระชับสำหรับรุ่น MVP — อ้างอิงจาก `DB_Document.md` (ใน repository เดิม) แล้วตัดตารางที่อยู่นอกขอบเขต MVP, ตาราง Django boilerplate และตาราง premature abstraction ออกทั้งหมด ลดจาก **26 ตารางในระบบเดิม เหลือเพียง 6 ตารางหลัก** [ต้นฉบับ ERD (draw.io)](./AgriScan-Database-ERD.drawio) · [PostgreSQL Schema (goose)](./schema.sql) · [Database Tech Stack](../TechStack/Database.md) · [บันทึกส่งต่อ](../agent.md)

---

## 1. Entity-Relationship Diagram (6 Tables · PostgreSQL 16)

![แผนภาพ Database ERD รุ่น MVP จำนวน 6 ตารางหลัก](./erd.svg)

---

## 2. สรุปการตัดทอนจากฐานข้อมูลเดิม (26 Tables → 6 Tables)

### 2.1 ตารางที่ตัดออก (20 ตารางจากระบบเดิม + ตัดตารางเก็งอนาคต)

| กลุ่มตารางที่ตัดออก | เหตุผลและสิ่งที่ใช้แทนใน MVP |
|---|---|
| `samples_predictioncontext`, `samples_predictionestimate`, `notifications_notification`, `core_homepagecontent` | ฟีเจอร์นอกขอบเขต MVP (ML, Notifications, Homepage CMS ตาม Q6) |
| `accounts_passwordresetotp`, `accounts_emailchangerequest`, `accounts_useractionlog` | การจัดการบัญชีอยู่นอกขอบเขต MVP; ประวัติสำคัญรวมใน `audit_logs` เดียว |
| `samples_dashboardimport` *(และไม่สร้างตาราง `import_sessions`)* | ใช้ `POST /api/v1/imports/preview` (Stateless) + `POST /api/v1/imports` (Sync commit) แทน ไม่ต้องเก็บ staging JSONB และไม่ต้องมี cleanup job |
| `samples_processlog` | ไม่มี MVP Story ที่แก้ไขหรือคิวรี 6 สถานะย่อย ใช้ `samples.status` โดยตรง |
| `token_blacklist_outstandingtoken`, `token_blacklist_blacklistedtoken` | แทนที่ด้วยคอลัมน์เดียว `users.token_version INT` + signed `httpOnly` cookie สำหรับเพิกถอน session ทันที |
| 9 ตารางระบบ Django (`auth_group`, `auth_permission`, `django_session`, ฯลฯ) *(และไม่สร้าง `roles`/`role_permissions`/`toxin_catalog` ใน DB ตอน MVP)* | 2 MVP roles + 7 Actions อยู่ใน Go Policy Map (`internal/rbac/policy.go`) ที่แยก Action + DataScope ชัดเจน (ย้ายขึ้น DB ได้เมื่อมี Custom Role UI) และ 41 สารพิษคงที่อยู่ใน `internal/samples/toxins.go` (0 join, 0 seed drift) |

### 2.2 คอลัมน์เดิมที่ปรับเพื่อลดหนี้ทางเทคนิค

| ตารางใหม่ | คอลัมน์ที่ตัด / ปรับปรุง |
|---|---|
| `users` | ตัด `username`, `first_name`/`last_name`, `is_staff`, `is_superuser` → ล็อกอินด้วย `LOWER(email)` unique + `role` (`administrator`/`researcher`) + `token_version` |
| `samples` | ตัด `vegetation_variety` (ยุบเข้า `sub_type` เดียว) และ `sequence_number` · คง `collection_date NULL` · เพิ่ม `CHECK (sample_id !~* '^TEST-')` |
| `mycotoxin_results` | ใช้ `NUMERIC` แบบไม่ระบุ scale เก็บทศนิยมไม่ติดลบที่มีค่าจำกัด จึงเก็บ `0.00001` ได้ครบ `is_below_lod` แยก `<LOD` จากเลขศูนย์จริง ใช้ partial index `WHERE value > 0` สำหรับค้นผลบวกของแต่ละ Sample |

---

## 3. สรุปความสัมพันธ์ (Relationships)

| ตารางต้นทาง → ปลายทาง | ความสัมพันธ์ | กติกา `ON DELETE` |
|---|---|---|
| `users` → `user_auth_providers` | `1 : 0..N` | `CASCADE` |
| `users` → `samples` (`recorded_by_id`, `updated_by_id`) | `1 : 0..N` | `SET NULL` (ข้อมูลแล็บไม่หายแม้ปิดบัญชี) |
| `users` → `audit_logs` (`actor_id`) | `1 : 0..N` | `SET NULL` |
| `samples` → `mycotoxin_results` | `1 : 0..N` | `CASCADE` |
| `external_weather_cache` | Standalone | แคช NASA POWER (`UNIQUE (source, cache_key)`, `ON CONFLICT DO UPDATE`) |

---

## 4. แนวทาง Migrate ข้อมูลจากฐานข้อมูลเดิม

สมมติฐานของ schema คือหนึ่งฐานข้อมูลมีข้อมูลของแล็บเดียว `lab_all_samples` จึงครอบคลุม Sample ทั้งฐาน หากจะรวมหลายแล็บในฐานเดียว ให้เพิ่มความสัมพันธ์แล็บในบัญชีและ Sample รวมถึงขอบเขตของรหัสตัวอย่างก่อนย้ายข้อมูล

<a id="account-migration"></a>

### บัญชีและการเข้าสู่ระบบครั้งแรก (Greenfield Auth)

1. ใช้การยืนยันตัวตนแบบ Greenfield ตามกติกาวิศวกรรมของโปรเจกต์ — **ไม่มีการย้ายรหัสผ่าน `pbkdf2_sha256` หรือ auto-upgrade จาก Django เดิม** ([`internal/auth`](../../backend/internal/auth/README.md))
2. บัญชีที่ใช้ email/password ใช้ **Argon2id** (`$argon2id$v=19$m=65536,t=3,p=4`) เท่านั้น ส่วนบัญชีที่เข้าสู่ระบบด้วย **Google OIDC** แบบ invite-only ตั้ง `password_hash = NULL` และผูก `user_auth_providers` กับ `provider_user_id` ที่ยืนยันแล้ว
3. แปลงบทบาทผู้ใช้เดิมให้เหลือ 2 บทบาทที่ล็อกอินได้ใน MVP (`administrator`, `researcher`) ตรวจสถานะ `is_active` และทดสอบวันเปิดระบบด้วยบัญชี email/password, Google-only และบัญชีที่ถูกปิดใช้งาน (`is_active = false`)

### Sample และผลตรวจ

1. รวมชนิดสินค้าด้วย `COALESCE(NULLIF(sub_type, ''), vegetation_variety)` ข้าม `TEST-*` และรักษาเจ้าของกับ `received_at` เดิม แถวที่ยังไม่มีเจ้าของอยู่ในรายการให้แล็บตรวจ [ประเด็นย่อย](../UserStory/USER_STORIES.md#follow-ups)
2. ย้ายค่าตัวเลขเดิมโดยไม่ปัดสี่ตำแหน่ง หาก `is_below_lod` ยืนยันว่าต่ำกว่า LOD และค่าเดิมเป็นศูนย์หรือ `NULL` ให้เก็บ `0, true` หาก `value IS NULL` และไม่มี flag ให้แยกตรวจเทียบกับแหล่งเดิม รวมถึงแถวค่าติดลบ ค่าที่ไม่จำกัด หรือ flag ที่ขัดกับค่าจริง ก่อนรับเข้าตารางผลตรวจ
3. เทียบจำนวน Sample ที่อยู่ในขอบเขตและจำนวน Sample ที่มีผล `> 0` ระหว่างต้นทางกับปลายทาง พร้อมตรวจแถวผลตรวจที่แยกไว้และตัวอย่าง `0`, `<LOD`, `0.00001` ในไฟล์ส่งออก
