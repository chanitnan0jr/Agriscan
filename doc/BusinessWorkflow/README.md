# Business Workflow ของ AgriScan Pro รุ่น Rewrite

> **สถานะเอกสาร**: แผนภาพสรุปขั้นตอนงานหลักที่ **ถอดจากโค้ด ณ `8929e77`** (ไม่ใช่ข้อกำหนดใหม่) ความต้องการและมติทีมอยู่ที่ [User Stories](../UserStory/USER_STORIES.md) · สถานะรายเรื่องที่ [§3.1](../UserStory/USER_STORIES.md#implementation-status) · สัญญา API ที่ [API Contract](../APIContract/README.md)
> **หลักการ**: ทุกแผนภาพระบุไฟล์ต้นทางใต้ภาพ หากขั้นตอนใดไม่มี UI จะระบุว่า **API only** แผนภาพที่ยังไม่มีโค้ดจะติดป้าย `PLANNED`

| งาน | แผนภาพ | UI | สถานะ |
|---|---|---|---|
| [1. เข้าสู่ระบบ](#sign-in) | flowchart | `SignInDialog` บนทุกหน้า | `IMPLEMENTED` |
| [2. นำเข้า Sample](#import) | flowchart | `/samples/import` | `IMPLEMENTED` |
| [3. ส่งออก Sample](#export) | flowchart | `/samples/export` | `IMPLEMENTED` |
| [4. กรอง Dashboard และกลุ่มเล็ก n<5](#dashboard) | flowchart | `/dashboard` | `IMPLEMENTED` (โค้ดภายในและ Public) · การ deploy Public Snapshot ยังไม่ยืนยัน |
| [5. สถานะ cache สภาพอากาศ](#weather) | stateDiagram | ส่วน Environmental ของ `/dashboard` | `IMPLEMENTED` |

---

<a id="sign-in"></a>

## 1. เข้าสู่ระบบ (รหัสผ่าน และ Google แบบ invite-only)

```mermaid
flowchart TD
    S["ผู้ใช้เปิด SignInDialog"] --> M{"วิธีเข้าสู่ระบบ"}
    M -->|"อีเมลและรหัสผ่าน"| L["POST /api/v1/auth/login"]
    L --> V{"ตรวจ Argon2id และ is_active"}
    V -->|"ไม่ผ่าน"| E1["401 INVALID_CREDENTIALS"]
    V -->|"รหัสชั่วคราวหมดอายุ"| EXP["401 TEMPORARY_PASSWORD_EXPIRED"]
    V -->|"ผ่าน"| OK["200 Session และ cookie ag_refresh"]
    M -->|"Continue with Google"| G1["GET /api/v1/auth/google/start พร้อม redirect_to"]
    G1 --> G2["ตั้ง cookie ag_oauth_state แล้ว 302 ไป Google"]
    G2 --> G3["GET /api/v1/auth/google/callback"]
    G3 --> ST{"state และ code ถูกต้อง"}
    ST -->|"ไม่"| E2["302 /?signin_error=VALIDATION_ERROR"]
    ST -->|"ใช่"| EX{"แลก code ได้ และอีเมลยืนยันแล้ว"}
    EX -->|"ไม่"| E1G["302 /?signin_error=INVALID_CREDENTIALS"]
    EX -->|"ใช่"| INV{"มีบัญชีที่เชิญไว้ และ active"}
    INV -->|"ไม่"| E3["302 /?signin_error=ACCOUNT_NOT_INVITED"]
    INV -->|"ใช่"| RT["ตั้ง ag_refresh แล้ว 302 ไป redirect_to"]
    RT --> BOOT["หน้าเว็บเรียก POST /api/v1/auth/refresh"]
    OK --> HAS["เก็บ access token ในหน่วยความจำ แล้ว can ตรวจสิทธิ์"]
    BOOT --> HAS
    HAS --> PW{"ยังใช้รหัสผ่านชั่วคราว"}
    PW -->|"ใช่"| FORCE["ForcedPasswordPage แล้ว POST /api/v1/auth/password"]
    PW -->|"ไม่"| APP["ใช้งานตามสิทธิ์"]
    FORCE --> APP
```

- ผู้ใช้ Google ต้องถูกเชิญไว้ก่อน (ไม่มีการสมัครเอง) การผูกครั้งแรกด้วยอีเมลรับเฉพาะ Gmail หรือ Google Workspace ที่ยืนยันแล้ว
- Access token อายุ 15 นาที, refresh 7 วัน เก็บเฉพาะใน React state และ cookie `httpOnly` ไม่มีการย้ายรหัสผ่านจากระบบเดิม
- ต้นทาง: [`auth/service.go`](../../backend/internal/auth/service.go) (`Login`, `FinishGoogleOAuth`), [`auth/handler.go`](../../backend/internal/auth/handler.go) (`GoogleCallback`), [`auth/README.md`](../../backend/internal/auth/README.md), [`AuthProvider.tsx`](../../frontend/src/features/auth/AuthProvider.tsx), [`SignInDialog.tsx`](../../frontend/src/features/auth/SignInDialog.tsx)
- ออกจากระบบมีผลเฉพาะอุปกรณ์ที่กด (`POST /api/v1/auth/logout`) หากทำอุปกรณ์หาย ใช้ปุ่ม "ออกจากระบบทุกอุปกรณ์" ในหน้าบัญชีของฉัน (`POST /api/v1/auth/logout-all`, [`SignOutEverywhere.tsx`](../../frontend/src/features/account/SignOutEverywhere.tsx)) เปลี่ยนรหัสผ่านก็จบ session ของอุปกรณ์อื่นทั้งหมด
- **API only**: `POST /api/v1/auth/logout` (ปุ่มออกจากระบบเรียกผ่าน `AuthProvider`) และ `GET /api/v1/auth/me` ไม่มีหน้าจอเฉพาะ

---

<a id="import"></a>

## 2. นำเข้า Sample (create / update, ถามรหัสซ้ำ, preview token, บันทึกเบื้องหลัง)

```mermaid
flowchart TD
    A["เปิด pop-up นำเข้าบนหน้า Samples แล้วเลือกโหมด"] --> B{"โหมด"}
    B -->|"create sample:import_create"| T1["ดาวน์โหลดแม่แบบรายละเอียดตัวอย่าง GET /api/v1/import-templates"]
    B -->|"update sample:import_results"| T2["แม่แบบเติมรหัส POST /api/v1/import-templates"]
    T1 --> F["เลือกไฟล์ CSV หรือ XLSX และเพิ่มคอลัมน์สารพิษด้วยรหัสเองถ้ามีผลตรวจ"]
    T2 --> F
    F --> P["POST /api/v1/imports/preview"]
    P --> PV{"โหมด"}
    PV -->|"create"| PC["คืน duplicate_sample_ids failed_rows blank_toxin_cells ignored_columns และ preview_token"]
    PV -->|"update"| PU["คืน unmatched_sample_ids failed_rows blank_toxin_cells ignored_columns ตามขอบเขต"]
    PC --> D{"มีรหัสซ้ำ"}
    D -->|"ไม่มี"| CM["POST /api/v1/imports พร้อม preview_token"]
    D -->|"มี ให้ผู้ใช้เลือก"| PO{"duplicate_policy"}
    PO -->|"skip"| CM
    PO -->|"overwrite ต้องมีสิทธิ์ import_results"| CM
    PU --> CM2["POST /api/v1/imports mode update"]
    CM --> TK{"token ตรงกับผู้ใช้ ไฟล์ และชุดรหัสซ้ำ"}
    TK -->|"ไม่ตรงหรือหมดอายุ 15 นาที"| X["422 PREVIEW_INVALID"]
    TK -->|"ตรง"| JOB["เข้าคิวใน import_jobs ตอบ 202 ผู้ใช้ปิดหน้าได้"]
    CM2 --> JOB
    JOB --> ROW["ตัวทำงานเบื้องหลังบันทึกครั้งละชุด แต่ละแถว atomic"]
    ROW --> R["ผลใน GET /api/v1/imports/id: created overwritten updated skipped unmatched failed_rows"]
    R --> DL["ดาวน์โหลด CSV รายงานแถวผิดใน ImportReport"]
```

กติกาต่อแถวตอนบันทึกโหมด `create` ([`jobRun.handle`](../../backend/internal/ingestion/runner.go)):

| เงื่อนไข | ผล |
|---|---|
| รหัสไม่อยู่ในชุดที่ยืนยัน | สร้างใหม่ (`created_count`); ถ้าชนกันระหว่างทาง → `DUPLICATE_REQUIRES_CONFIRMATION` ให้ Preview ใหม่ |
| ยืนยัน และ policy `skip` | ตรวจว่ารหัสยังอยู่ แล้วนับ `skipped_count` |
| ยืนยัน และ policy `overwrite` | ล็อกแถว ตรวจขอบเขต (`research_assistant` ได้เฉพาะ `own_samples` บทบาทแล็บอื่นได้ `lab_all_samples`) แล้วเขียนทับ คง `recorded_by_id` และ `received_at`; นอกขอบเขต → `SCOPE_FORBIDDEN` |
| ไม่ระบุ `skip` หรือ `overwrite` | `400 VALIDATION_ERROR` |

โหมด `update` ไม่มี token: จับคู่ด้วย `sample_id` ไม่พบ → `unmatched_sample_ids` นอกขอบเขต → `SCOPE_FORBIDDEN` เขียนเฉพาะสารพิษที่มีคอลัมน์ในไฟล์ ช่องว่าง/`LOD`/`ND`/`BDL`/`<x` → `<LOD` (`0`, `is_below_lod = true`) แต่ `0` ตรง ๆ → `is_below_lod = false` ค่าติดลบ → `INVALID_TOXIN_VALUE`

- ต้นทาง: [`ingestion/service.go`](../../backend/internal/ingestion/service.go) (`Preview`), [`job.go`](../../backend/internal/ingestion/job.go) (`Start`, `Jobs`, `Job`), [`runner.go`](../../backend/internal/ingestion/runner.go) (`RunJobs`, `savePending`, `record`), [`store.go`](../../backend/internal/ingestion/store.go) (`SaveRows`), [`token.go`](../../backend/internal/ingestion/token.go), [`decimal.go`](../../backend/internal/samples/decimal.go), [`ImportDialog.tsx`](../../frontend/src/features/samples/ImportDialog.tsx), [`ImportJob.tsx`](../../frontend/src/features/samples/ImportJob.tsx), [`ImportHistory.tsx`](../../frontend/src/features/samples/ImportHistory.tsx), [`ImportReport.tsx`](../../frontend/src/features/samples/ImportReport.tsx), [`importDownload.ts`](../../frontend/src/features/samples/importDownload.ts)
- **API only**: `GET /api/v1/import-templates?mode=update&format=columns` (ใช้โดย `ImportTemplate` เพื่อเลือกคอลัมน์ ไม่มีหน้าจอเฉพาะ); การเรียก API ด้วย `curl` ตามตัวอย่างใน [`ingestion/README.md`](../../backend/internal/ingestion/README.md)
- ข้อจำกัด: ไฟล์ ≤ 20 MiB, รับพร้อมกันได้ 2 upload ต่อ instance บัญชีละ 1 (เต็ม → `429`), rate limit 2 req/s burst 5, บัญชีละ 1 งานที่ยังไม่จบ (`409 IMPORT_IN_PROGRESS`), ทั้งระบบบันทึกทีละงาน
- Preview รายงาน `blank_toxin_cells` (ช่องสารพิษว่างหรือมีแต่ช่องว่างในแถวที่ผ่านการตรวจ) และ `ignored_columns` (คอลัมน์ที่มีค่าไม่ถูกนำเข้า คอลัมน์ไร้หัวใช้ชื่อ `col_N`) หน้าต่างนำเข้าแสดงทั้งสองค่าและให้ติ๊กยืนยันช่องว่างก่อนบันทึก แม่แบบ `create` มีเฉพาะ 13 คอลัมน์รายละเอียดตัวอย่างและรับไฟล์ที่มีคอลัมน์สารพิษที่เพิ่มเองได้

---

<a id="export"></a>

## 3. ส่งออก Sample (Bulk เทียบ Filter)

```mermaid
flowchart TD
    A["เปิด pop-up ส่งออกจาก /samples, /samples/export หรือ /samples/detail"] --> Z{"มีสิทธิ์ sample:export_records"}
    Z -->|"ไม่"| D1["pop-up แจ้งว่าไม่มีสิทธิ์ส่งออก"]
    Z -->|"ใช่"| B{"เงื่อนไขที่ส่งไป"}
    B -->|"ไม่มี filter หรือเลือกทั้งหมดในขอบเขต"| BULK["Bulk ทั้งหมดตามขอบเขตสิทธิ์"]
    B -->|"มี filter region province sub_type วันที่ recorded_by หรือ sample_id"| FIL["Filter เฉพาะที่ตรง"]
    BULK --> Q["GET /api/v1/samples/export พร้อม format csv หรือ xlsx"]
    FIL --> Q
    Q --> SC["rbac.Require และ ScopeFilter lab_all_samples ของบทบาทแล็บทั้งสี่"]
    SC --> V{"format และ filter ถูกต้อง และ slot ว่าง"}
    V -->|"ไม่"| ER["400 VALIDATION_ERROR หรือ 429 RATE_LIMIT_EXCEEDED"]
    V -->|"ใช่"| ST["สตรีมแถว: ค่า is_below_lod แสดง LOD ในรูปข้อความ"]
    ST --> N{"มีแถว"}
    N -->|"ไม่มี"| E404["404 NO_RECORDS_TO_EXPORT"]
    N -->|"มี"| AU["เขียน audit_logs แล้วส่งไฟล์ attachment"]
```

- `region`/`province`/`sub_type` ซ้ำได้ (OR ในฟิลด์เดียว AND ข้ามฟิลด์ AND ขอบเขตของบัญชี) ค่าสูงสุดต่อฟิลด์ตาม `SAMPLES_MAX_FILTER_VALUES` (เกิน → `400`) `sample_id` และ `sample_ids` ใช้พร้อมกันไม่ได้ (`400`) บทบาทที่ไม่มีสิทธิ์ส่งออก → `403 INSUFFICIENT_PERMISSION`
- XLSX มีเพดานจำนวนแถว เกิน → `400` ให้ใช้ CSV หรือกรองให้แคบ ถ้าสตรีมขาดกลางทางจะบันทึก audit แบบ aborted
- ต้นทาง: [`export/handler.go`](../../backend/internal/export/handler.go) (`export`, `parseRequest`), [`export/service.go`](../../backend/internal/export/service.go) (`Export`, `validateAndNormalize`), [`SampleExportDialog.tsx`](../../frontend/src/features/samples/SampleExportDialog.tsx) (สลับ `bulk`), [`SampleExportButton.tsx`](../../frontend/src/features/samples/SampleExportButton.tsx)
- ไม่มีส่วน **API only** นอกจากการเรียก `GET /api/v1/samples/export` ตรง

---

<a id="dashboard"></a>

## 4. กรอง Dashboard (หลายค่า) และการแสดงกลุ่มเล็ก n<5

```mermaid
flowchart TD
    U["ผู้ใช้เปิด /dashboard"] --> R{"dashboard:view_internal"}
    R -->|"ไม่มี Guest หรือไม่มีสิทธิ์"| PUB["PublicDashboardPage อ่าน snapshot v2"]
    R -->|"มี"| INT["DashboardPage ภายใน"]
    INT --> FL["ตัวกรอง Commodity และ Region เลือกได้หลายค่า วันที่ ไตรมาส และจังหวัดจากแผนที่"]
    FL --> URL["URL ซ้ำ region province sub_type: trim ตัดว่างและซ้ำ เรียงลำดับ"]
    URL --> API["GET /api/v1/dashboard และ /api/v1/dashboard/weather"]
    API --> SCOPE["OR ในฟิลด์ AND ข้ามฟิลด์ AND lab_all_samples"]
    SCOPE --> LIM{"จำนวนค่าเกิน SAMPLES_MAX_FILTER_VALUES"}
    LIM -->|"เกิน"| E400["400 VALIDATION_ERROR"]
    LIM -->|"ไม่เกิน"| DATA["ข้อมูลรวม พร้อม heatmap cell ที่มี positive_count"]
    DATA --> N5{"sample_count ของกลุ่ม น้อยกว่า 5"}
    N5 -->|"ใช่"| SMALL["แสดงจางพร้อมป้าย n<5 และไม่นับใน top-3 ประโยค highest detection rate และ KPI Highest-risk commodity"]
    N5 -->|"ไม่"| FULL["แสดงปกติ ระดับความเสี่ยงจาก riskLevel"]
    PUB --> SN["แสดงทุกกลุ่มพร้อมจำนวนตัวอย่าง กลุ่ม n<5 สีจางบนแผนที่และในตารางอัตรา ซึ่งเรียงไว้ท้ายตาราง"]
```

กติการะดับความเสี่ยงใน [`riskSummary.ts`](../../frontend/src/features/dashboard/riskSummary.ts) (`riskLevel`, `MIN_GROUP_SIZE = 5`, `isSmallGroup`): `none` = 0% พอดี, `low` < 25, `medium` ≥ 25, `high` ≥ 50, `critical` ≥ 75 ใช้ร่วมกันทั้งแผนที่ legend อันดับ และ pill สรุป KPI "Highest-risk commodity" เลือกจากกลุ่ม n ≥ 5 ที่ `positive_pct` สูงสุด (เสมอให้ n มากกว่า แล้วเรียงชื่อ) ไม่มีกลุ่มผ่านเกณฑ์ → `—` / "Not enough samples" การคลิกจังหวัดบนแผนที่สลับค่าใน `province` โดยไม่ล้าง `region` (`dashboardProvinceQuery`) และไม่มีตัวชี้วัดเกณฑ์ EU (Q5)

| ส่วน | สถานะ | หมายเหตุ |
|---|---|---|
| Dashboard ภายใน (กรองหลายค่า, n<5 แบบจาง, KPI, แผนที่) | `IMPLEMENTED` | [`dashboardCriteria.ts`](../../frontend/src/features/dashboard/dashboardCriteria.ts), [`DashboardPage.tsx`](../../frontend/src/features/dashboard/DashboardPage.tsx), [`dashboard/service.go`](../../backend/internal/dashboard/service.go) |
| Public Dashboard ฝั่งอ่าน (ตรวจ Zod และ SHA-256, cache, แจ้ง stale) | `IMPLEMENTED` | [`snapshotApi.ts`](../../frontend/src/features/dashboard/snapshotApi.ts), [`PublicDashboardPage.tsx`](../../frontend/src/features/dashboard/PublicDashboardPage.tsx) |
| ตัวสร้าง Snapshot v2 (ยอดสรุปของทุกกลุ่ม) | `IMPLEMENTED` | [`internal/snapshot`](../../backend/internal/snapshot/README.md) · คำสั่ง `agriscan snapshot publish` ([`snapshot.go`](../../backend/cmd/agriscan/snapshot.go)) |
| การเผยแพร่ขึ้น S3/CloudFront รายชั่วโมง | ยังไม่ยืนยันการ deploy | [`publish-snapshot`](../../infra/aws/publish-snapshot) · [`dashboard-snapshot.yml`](../../.github/workflows/dashboard-snapshot.yml) (ทำงานเมื่อ `SNAPSHOT_ENABLED == true`) |

- ต้นทางเพิ่มเติม: [`samples/query.go`](../../backend/internal/samples/query.go) (`ParseQueryFilter`, `ValidateFilterLimits`), [`dashboard/README.md`](../../backend/internal/dashboard/README.md)
- **API only**: `GET /api/v1/dashboard` เรียกตรงได้ด้วย Bearer; ไม่มี API ของ Go สำหรับ Public Snapshot (อ่านไฟล์ JSON ตรงจาก URL ใน `VITE_SNAPSHOT_URL`)

---

<a id="weather"></a>

## 5. สถานะ cache สภาพอากาศ (fresh / stale / unavailable)

```mermaid
stateDiagram-v2
    [*] --> Resolve: "GET /api/v1/dashboard/weather"
    Resolve --> CacheLookup: "เลือกพิกัดและ window (ไม่เกิน WEATHER_MAX_WINDOW_DAYS)"
    CacheLookup --> Fresh: "มี cache และยังไม่หมดอายุ (TTL 6 ชม.)"
    CacheLookup --> Fetch: "ไม่มี cache หรือหมดอายุหรือ JSON เสีย"
    Fetch --> Fresh: "NASA POWER สำเร็จ แล้ว upsert cache"
    Fetch --> Stale: "NASA POWER ล้มเหลว และมี cache เก่า"
    Fetch --> Unavailable: "NASA POWER ล้มเหลว และไม่มี cache"
    Fresh --> [*]: "200 status fresh"
    Stale --> [*]: "200 status stale"
    Unavailable --> [*]: "200 status unavailable data null"
```

- ผล `fresh`/`stale`/`unavailable` ตอบ `200` เสมอ ส่วน PostgreSQL ล้มเหลวตอนค้นขอบเขตหรืออ่าน cache → `503`
- `data.window = {start, end, max_days, capped}` คำนวณทุกคำขอ (ไม่เก็บใน cache) `capped = true` เมื่อ `from` ที่ขออยู่ก่อนช่วงสูงสุด แล้วถูกตัด; ส่วน Environmental ของ frontend แสดงช่วงวันที่และข้อความ "capped at N days" ([`EnvironmentalKinetics.tsx`](../../frontend/src/features/dashboard/EnvironmentalKinetics.tsx) `windowText`)
- จังหวัดเดียวที่ระบุและอยู่ในตาราง 77 จังหวัดใช้พิกัดนั้น มิฉะนั้นใช้จังหวัดที่มีตัวอย่างมากสุดในขอบเขตกรอง และ fallback เป็นศูนย์กลางประเทศ
- ต้นทาง: [`weather/service.go`](../../backend/internal/weather/service.go) (`GetWeather`, `decodeCachedWeather`, `fetchAndCache`), [`weather/README.md`](../../backend/internal/weather/README.md)
- UI: `stale` แสดง tag ว่าข้อมูลเก่า (`weatherStale`) พร้อมข้อมูลเดิม ส่วน `unavailable` หรือ error แสดงข้อความ "Weather data is unavailable." ([`EnvironmentalKinetics.tsx`](../../frontend/src/features/dashboard/EnvironmentalKinetics.tsx)) ไม่มีส่วน **API only** นอกจากเรียก `GET /api/v1/dashboard/weather` ตรง
