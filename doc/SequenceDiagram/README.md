# Sequence Diagrams และแผนลดความซับซ้อนจากระบบเดิม (AgriScan Pro รุ่น Rewrite)

แผนภาพลำดับการทำงานทั้ง 5 เส้นทางหลักของรุ่น MVP ออกแบบตามโครงสร้าง Clean Layered **`View (React) → Handler + RBAC (net/http) → Service → Repository (pgx) → PostgreSQL / External API`** โดยตัดชิ้นส่วนเกินจำเป็นออกทั้งหมด (Stateless Preview, บันทึกเบื้องหลังใน API, `user_sessions`, Embedded 41 Toxins, 2 Containers บน EC2) เปิดภาพในแต่ละหัวข้อได้ทันที หรือเปิดต้นฉบับ 5 หน้าใน diagrams.net เพื่อแก้ไข [ต้นฉบับแผนภาพ](./AgriScan-Sequence-Diagrams.drawio) · [API Contract](../APIContract/README.md) · [Architecture Diagram](../ArchitectureDiagram/README.md) · [บันทึกส่งต่อ](../agent.md)

> **สถานะเทียบกับโค้ด (ตรวจเมื่อ 25 ธันวาคม 2026; ส่วนบทบาท/ขอบเขตและ Public Snapshot ตรวจตามมติ 26–27 ธันวาคม 2026):** Mermaid ในแต่ละหัวข้อตามรอย `handler → service → store → external` ใน `backend/internal/*` ส่วน SVG/drawio เป็นภาพย่อ (ส่วนที่ล้าสมัยในภาพวาด: ใน `AgriScan-Sequence-Diagrams.drawio` หน้า `4. Public Snapshot` cell `s14` มีข้อความ `ปกปิดกลุ่มเล็ก รวม filter_options และกราฟ` และ `p_s_t`/`p_s_b` มีคำว่า `Privacy + SHA-256`, ใน `seq-public-snapshot.svg` มีข้อความ `ปกปิดกลุ่มเล็ก รวม filter_options และกราฟ`/`Privacy + SHA-256` และใน `seq-export.svg` มีข้อความ `ผ่านสิทธิ์ → ฉีด DataScope (Researcher = own_samples / Admin = lab_all_samples)` ซึ่งไม่ตรง `lab_all_samples` ของ export ปัจจุบัน) ส่วน AWS (CloudFront/S3, SSM, systemd) มีเทมเพลตและสคริปต์ใน `infra/aws` แต่ยังไม่มีหลักฐานการ deploy (`NEEDS CONFIRMATION`)
>
> | Sequence | สถานะ | Mermaid |
> |---|---|---|
> | 1 Import | Preview/Commit และ Backup request `+5m` IMPLEMENTED | §2.1 |
> | 2 Export | IMPLEMENTED | §3.1 |
> | 3 Dashboard + Weather | IMPLEMENTED | §4.1 |
> | 4 Public Snapshot | โค้ด IMPLEMENTED ([`internal/snapshot`](../../backend/internal/snapshot/README.md)) การ deploy ยังไม่ยืนยัน | §5.1 |
> | 5 Auth | IMPLEMENTED (ไม่มี legacy PBKDF2) | §6.1-6.3 |

---

## 1. สิ่งที่ลดความซับซ้อนจาก Platform เดิม (Legacy → Rewrite MVP)

| เส้นทางงาน | ระบบเดิม | รุ่น Rewrite MVP (Lean) |
|---|---|---|
| **Import Sample & ผลตรวจ** | 10 endpoints แตก 3 pipeline, Browser แปลง `.xlsx → .csv` (`ExcelJS`/`PapaParse`), อัปโหลด S3 presigned URL แล้วลบไฟล์ทิ้ง | **6 Endpoints (0 ตาราง staging):** `import-templates` → `POST /imports/preview` (Stateless ตรวจซ้ำ) → `POST /imports` (`create` ตรวจ preview token และรหัสซ้ำที่ยืนยัน, `update` ตรวจทั้งไฟล์ แล้วเข้าคิวตอบ `202`) → ตัวทำงานเบื้องหลังบันทึกครั้งละ 50 แถว (ตรวจ `sample:import_results` ตามขอบเขตของ role: `research_assistant` เฉพาะ `own_samples` อีก 3 บทบาทแล็บ `lab_all_samples` + ปลุก On-Demand DB Backup `+5m`) → `GET /imports/{id}` ความคืบหน้าและ `failed_rows[]`, `GET /imports` ประวัติ |
| **Export Sample** | สร้างไฟล์ใน Browser ขาดผลสารพิษ/ฟิลด์/BOM/RBAC/Audit | **1 Streaming Endpoint (`GET /api/v1/samples/export`):** รองรับ Bulk & Filter, สตรีม CSV UTF-8 BOM / XLSX แสดง `"<LOD"` และเขียน `audit_logs` |
| **Dashboard & NASA POWER** | 6 endpoints ทับซ้อน + EU Threshold (`positive_pct` ผิด) + LLM | **2 Parallel Endpoints:** `GET /api/v1/dashboard` (`Positive > 0` ไม่มีเกณฑ์ EU) ยิงขนานกับ `GET /api/v1/dashboard/weather` (DB Cache + Stale Fallback) |
| **Public Snapshot** | Suppression มีจุด fallback หลุด `count >= 1` และปิดเป็น default | อ่านแถวผ่าน dashboard store ชุดเดียวกับภายใน (`lab_all_samples`) แล้วคำนวณ `BuildSections` แสดงยอดสรุปทุกขนาดกลุ่มโดยไม่ปกปิด (`suppressed_count` = 0 ตามมติ 27 ธันวาคม 2026 ที่แทนการปกปิด `< 5` เดิม เก็บเฉพาะยอดรวมไม่มีข้อมูลรายตัวอย่าง), สภาพอากาศใช้ weather service (แคชก่อน), อัปโหลด version-first ก่อน `manifest.json` (`schema_version: 2`) |
| **Auth & RBAC** | 6 Role weight ตายตัว + 2 ตาราง SimpleJWT + FE เดาสิทธิ์เอง | **10 Auth Endpoints + `user_sessions`:** ล็อกอิน Email/Google OIDC → Go RBAC Policy Map คืน `permissions[]` ให้ FE ใช้ `can(action)` · หนึ่งแถวต่อหนึ่งอุปกรณ์ จึงออกจากระบบทีละเครื่องได้ |

---

## 2. Sequence 1: Stateless Preview, Background Import & On-Demand Backup (+5m)

ใน `create` เซิร์ฟเวอร์ตรวจไฟล์เดิมกับ `preview_token` และ `confirmed_duplicate_ids` เฉพาะรหัสที่ยืนยันจึงเขียนทับได้หลังตรวจสิทธิ์ใน transaction ของชุดแถว หากเพิ่งชนให้คืน `DUPLICATE_REQUIRES_CONFIRMATION` แล้วบันทึกแถวอื่นต่อ `update` ตรวจสิทธิ์ผลรายแถวและคงเจ้าของกับเวลารับเดิม เมื่องานเขียนสำเร็จให้ตั้ง timer สำรอง 5 นาทีซึ่งเลื่อนได้ถึง 15 นาทีหลัง commit แรกของชุด [US-IMP-01..03](../UserStory/Import.md) · [สัญญา Import](../APIContract/README.md#import-confirmation) · [จุดกู้คืน](../TechStack/Infrastructure.md#backup-recovery-point)

![ลำดับการนำเข้า Sample: ตอบ 202 แล้วบันทึกเบื้องหลัง และการสำรองฐานข้อมูล +5 นาที](./seq-import-backup.svg)

### 2.1 Mermaid: Preview → งานเบื้องหลัง (IMPLEMENTED)

ที่มา: [`ingestion/handler.go`](../../backend/internal/ingestion/handler.go) · [`service.go`](../../backend/internal/ingestion/service.go) `Preview` · [`job.go`](../../backend/internal/ingestion/job.go) `Start` · [`runner.go`](../../backend/internal/ingestion/runner.go) `RunJobs` · [`token.go`](../../backend/internal/ingestion/token.go) · [`store.go`](../../backend/internal/ingestion/store.go)

```mermaid
sequenceDiagram
  actor U as Lab account role
  participant H as ingestion Handler
  participant S as ingestion Service
  participant W as import worker
  participant DB as PostgreSQL
  U->>H: POST /api/v1/imports/preview multipart file and mode
  H->>H: NoStore then importLimiter rate limit 2 rps burst 5, then route guard rbac.Require (import_create or import_results)
  alt IP rate limit exceeded (before guard)
    H-->>U: 429 RATE_LIMIT_EXCEEDED with Retry-After
  else guest without token, or authenticated role may import nothing such as user (guard runs before reading upload)
    H-->>U: 401 MISSING_TOKEN or 403 INSUFFICIENT_PERMISSION
  else guard passed, parseMultipartUpload in H (tryStartUpload admits two uploads and one per account, MaxBytesReader 20 MiB plus 2 MiB, waitToRead lets one file at a time go on)
    alt no place for the upload or no turn within 10 s, body over cap, bad multipart or missing file field
      H-->>U: 429 RATE_LIMIT_EXCEEDED (Retry-After 1), 413 FILE_TOO_LARGE or 400 VALIDATION_ERROR
    else upload parsed in H
      H->>S: Preview with actor, mode, file
      S->>S: requireModeScope via rbac.Resolve on action of mode (create import_create, update import_results)
      alt invalid mode or role lacks mode action
        S-->>H: ErrValidation or ErrInsufficientPermission
        H-->>U: 400 VALIDATION_ERROR or 403 INSUFFICIENT_PERMISSION
      else file too large, bad extension or empty (loadImportFile)
        S-->>H: ErrFileTooLarge or ErrInvalidFileFormat
        H-->>U: 413 FILE_TOO_LARGE or 422 INVALID_FILE_FORMAT
      else ok
        S->>DB: batch lookup of duplicate and unmatched sample_ids
        S->>S: update rows outside own_samples scope go to failed_rows SCOPE_FORBIDDEN (research_assistant) and create mode lists duplicates without owner filter
        S->>S: sign preview_token HMAC for create mode with uid, mode, file sha256, duplicate set sha256, exp 15m
        S-->>H: PreviewResponse
        H-->>U: 200 duplicates, failed_rows, preview_token create mode only
      end
    end
  end
  U->>H: POST /api/v1/imports same file, mode, preview_token, duplicate_policy, confirmed_duplicate_ids
  H->>H: NoStore, importLimiter 2 rps burst 5, then route guard rbac.Require (import_create or import_results) before reading upload
  alt refused by limiter or guard before upload read
    H-->>U: 429 RATE_LIMIT_EXCEEDED (limiter), 401 MISSING_TOKEN (guest), or 403 INSUFFICIENT_PERMISSION (role may import nothing)
  else guard passed, parseMultipartUpload in H (authenticated, tryStartUpload, MaxBytesReader 20 MiB plus 2 MiB, waitToRead)
    alt no place for the upload or no turn within 10 s, body over cap, bad multipart, missing file or bad confirmed_duplicate_ids JSON
      H-->>U: 429 RATE_LIMIT_EXCEEDED (Retry-After 1), 413 FILE_TOO_LARGE or 400 VALIDATION_ERROR
    else upload parsed in H
      H->>S: Start
      S->>S: requireModeScope, create duplicate_policy check, loadImportFile size, extension and non-empty check
      alt invalid mode or create policy, role lacks mode action, bad format or file over size limit
        S-->>H: ErrValidation, ErrInsufficientPermission, ErrInvalidFileFormat or ErrFileTooLarge
        H-->>U: 400 VALIDATION_ERROR, 403 INSUFFICIENT_PERMISSION, 422 INVALID_FILE_FORMAT or 413 FILE_TOO_LARGE
      else common checks pass
        alt create mode: check preview token and confirmed duplicates
          S->>S: verifyPreviewToken (uid, mode, file sha256, ext, exp), check confirmed count, set TotalRows from claims.Rows
          alt token invalid or expired, file changed, or confirmed count over rows
            S-->>H: ErrPreviewInvalid
            H-->>U: 422 PREVIEW_INVALID
          end
          opt confirmed IDs present
            S->>DB: FindExistingBySampleIDs for confirmed IDs
            DB-->>S: current samples by ID
          end
          S->>S: matchesDuplicates on normalized confirmed IDs and current sample PKs
          alt confirmed IDs not in preview duplicate set, gone, or replaced
            S-->>H: ErrPreviewInvalid
            H-->>U: 422 PREVIEW_INVALID
          end
        else update mode: scan whole file before queueing
          S->>S: scanValidated checks header spec, scans all rows for report cost budget, counts TotalRows
          alt bad header or file format, or report cost budget exceeded
            S-->>H: ErrInvalidFileFormat or ErrReportTooLarge
            H-->>U: 422 INVALID_FILE_FORMAT or 413 FILE_TOO_LARGE
          end
        end
        S->>DB: CreateJob insert import_jobs with the file and TotalRows
        alt an unfinished job of the same account exists
          DB-->>S: unique violation on uq_import_jobs_active_user
          S-->>H: ErrImportInProgress
          H-->>U: 409 IMPORT_IN_PROGRESS
        else ok
          DB-->>S: inserted job
          S->>W: wake worker without blocking
          S-->>H: queued job
          H-->>U: 202 job id, status queued, Location /api/v1/imports/id
        end
      end
    end
  end
  W->>DB: advisory lock, claim oldest unfinished job, read current role
  opt job was started before
    W->>DB: row numbers already saved, from audit_logs import_id
  end
  loop up to 50 rows not saved yet, in one transaction
    alt create mode
      W->>DB: samples, mycotoxin_results and audit_logs with import_id of all rows
      Note over W,DB: new id inserts. confirmed duplicate overwrites only if import_results scope allows (research_assistant own_samples, other 3 lab roles lab_all_samples). scope failure or race gives SCOPE_FORBIDDEN or DUPLICATE_REQUIRES_CONFIRMATION in failed_rows
    else update mode
      W->>DB: lock each sample, check CanAccessOwner with import_results scope, update provided columns, audit_logs (outside scope row gets SCOPE_FORBIDDEN in failed_rows)
    end
    opt the database refuses the transaction
      W->>DB: the same rows one by one, so only the bad row is reported
    end
    W->>DB: every second save progress and read current role
  end
  W->>DB: completed or failed, counts and report, file removed
  W->>W: request a backup when rows were written (debounce 5m, max 15m, marker file for the host)
  loop until the job has ended, or later from the history
    U->>H: GET /api/v1/imports/id with route guard rbac.Require (import_results)
    alt guest or role without import_results
      H-->>U: 401 MISSING_TOKEN or 403 INSUFFICIENT_PERMISSION
    else job outside own_samples job scope (research_assistant reading another users job) or missing id
      H-->>U: 404 RESOURCE_NOT_FOUND
    else in scope (research_assistant sees own jobs, other 3 lab roles see all lab jobs)
      H-->>U: 200 progress, then unmatched_sample_ids and failed_rows
    end
  end
```

---

## 3. Sequence 2: Server-Side Streaming Export (Bulk & Filter)

รองรับ [US-EXP-01..02](../UserStory/Export.md) · มติ Q1, Q3, Q4

![ลำดับการส่งออกข้อมูล Sample แบบ Streaming พร้อมตรวจสิทธิ์และ AuditLog](./seq-export.svg)

### 3.1 Mermaid: Export streaming (IMPLEMENTED)

ที่มา: [`export/handler.go`](../../backend/internal/export/handler.go) `export` · [`service.go`](../../backend/internal/export/service.go) `Export` · [`store.go`](../../backend/internal/export/store.go) `StreamSamples`/`WriteAuditLog` · [`writer.go`](../../backend/internal/export/writer.go)

```mermaid
sequenceDiagram
  actor U as Lab account role
  participant H as export Handler
  participant S as export Service
  participant ST as export PGStore
  U->>H: GET /api/v1/samples/export?format=csv or xlsx with filters
  H->>H: NoStore, rate limit 2 rps, rbac.Require sample:export_records (all 4 lab roles get lab_all_samples)
  alt Guest
    H-->>U: 401 MISSING_TOKEN
  else authenticated user without action (user role)
    H-->>U: 403 INSUFFICIENT_PERMISSION
  end
  H->>H: parse filters with lab_all_samples scope from context, repeated region province sub_type
  H->>S: Export
  alt invalid filter or too many values
    S-->>H: ErrValidation
    H-->>U: 400 VALIDATION_ERROR
  else more than 2 concurrent exports
    S-->>H: ErrTooManyExports
    H-->>U: 429 RATE_LIMIT_EXCEEDED with Retry-After
  else ok
    S->>ST: StreamSamples in one transaction
    ST->>ST: preflight, ErrScopeForbidden on invalid scope (or selected ids outside own_samples scope which policy does not grant here now)
    alt scope or empty result before first byte
      ST-->>H: ErrScopeForbidden or ErrNoRecordsToExport
      H-->>U: 403 SCOPE_FORBIDDEN or 404 NO_RECORDS_TO_EXPORT
    else rows found
      loop each row
        ST-->>S: Row with exact NUMERIC text
        S-->>U: CSV with BOM or XLSX stream, below LOD cells written as text LOD
      end
      S->>ST: WriteAuditLog sample.export_records with filters, row_count, aborted=false
      H-->>U: stream complete
    end
  end
  Note over S,U: failure after bytes sent writes audit aborted=true then panics ErrAbortHandler to cut the connection. XLSX over 10000 rows is rejected
```

---

## 4. Sequence 3: Internal Dashboard & Parallel NASA POWER

เริ่มจาก Sample ทั้งหมดในขอบเขตและตัวกรองของบัญชี `total_samples` นับหนึ่งครั้งต่อ Sample ส่วน `positive_samples` ใช้ `EXISTS` ตรวจผล `> 0` ภายใน Sample นั้น กรณีพบสองสารใน Sample แรกและมีแต่ `<LOD` ใน Sample ที่สองต้องได้ 2 ทั้งหมด 1 บวก 50% [US-DASH-01..02](../UserStory/Dashboard.md) · [สูตร KPI](../APIContract/README.md#dashboard-counts)

![ลำดับการโหลด Dashboard ภายในแบบแยกสาย KPI กับสภาพอากาศ NASA POWER](./seq-dashboard-weather.svg)

### 4.1 Mermaid: Dashboard + Weather (IMPLEMENTED)

เป็น 2 request อิสระที่ frontend ยิงขนานกัน ([`dashboardApi.ts`](../../frontend/src/features/dashboard/dashboardApi.ts) `weatherQueryOptions`) ที่มา: [`dashboard/service.go`](../../backend/internal/dashboard/service.go) · [`weather/service.go`](../../backend/internal/weather/service.go) `GetWeather` · [`weather/client.go`](../../backend/internal/weather/client.go)

```mermaid
sequenceDiagram
  actor U as Lab account role
  participant D as dashboard Service
  participant W as weather Service
  participant DB as PostgreSQL
  participant N as NASA POWER
  par KPI request
    U->>D: GET /api/v1/dashboard with filters
    D->>D: rbac.Require dashboard:view_internal gives lab_all_samples scope for all 4 lab roles, validate filter and value limit
    D->>DB: load filter options and scoped sample rows
    D-->>U: 200 schema_version 2 sections
  and Weather request
    U->>W: GET /api/v1/dashboard/weather with same filters
    W->>DB: ResolveScopeStats gives top province and max collection date
    W->>W: ResolveWindow capped by WEATHER_MAX_WINDOW_DAYS
    W->>DB: GetCache by location and window key
    alt cache present and not expired TTL 6h
      W-->>U: 200 status fresh
    else miss or expired
      W->>N: FetchHourly T2M RH2M PRECTOTCORR TS timeout 8s
      alt upstream ok
        W->>DB: UpsertCache expires in 6h
        W-->>U: 200 status fresh with data.window
      else upstream failed and expired cache exists
        W-->>U: 200 status stale
      else upstream failed and no cache
        W-->>U: 200 status unavailable and data null
      end
    end
  end
  Note over D,W: Guest gets 401 MISSING_TOKEN, user role without dashboard:view_internal gets 403 INSUFFICIENT_PERMISSION, invalid or oversize filter gets 400 VALIDATION_ERROR, DB failure gets 503 SERVICE_UNAVAILABLE
```

---

## 5. Sequence 4: Public Dashboard Snapshot v2 & Guest Delivery

สร้าง v2 จากยอดสรุปของ Sample ทั้งแล็บ (`lab_all_samples`) ครบทุก section โดยเผยแพร่ทุกขนาดกลุ่มและไม่ปกปิดกลุ่ม `< 5` (มติเจ้าของ 27 ธันวาคม 2026 แทนกติกาปกปิดของ Q7 เดิม) ให้ publisher เขียนไฟล์ข้อมูลก่อน manifest บน prefix v2 แล้วตรวจทั้งสองผ่าน CloudFront ก่อนปล่อยตัวอ่านรุ่นใหม่ [US-DASH-04](../UserStory/Dashboard.md#us-dash-04) · [ลำดับการปล่อยและย้อนกลับ](../TechStack/Infrastructure.md#snapshot-cutover)

![ลำดับการเผยแพร่ Public Snapshot v2 และการเปิดดูจาก CloudFront/S3 โดยตรง](./seq-public-snapshot.svg)

### 5.1 สถานะจริง: โค้ด IMPLEMENTED, การ deploy ยังไม่ยืนยัน

- **ผู้ผลิต:** `agriscan snapshot publish (--stdout | --out-dir DIR)` ([`cmd/agriscan/snapshot.go`](../../backend/cmd/agriscan/snapshot.go), [`internal/snapshot`](../../backend/internal/snapshot/README.md)) Go ไม่อัปโหลด S3 เอง · ใน payload `sections` มาจาก `dashboard.BuildSections` บนแถว `lab_all_samples` จึงมีทุกกลุ่ม (`suppressed_count` = 0, heatmap มี `positive_count`, `kpis`/`summary` และตัวเลขไม่เป็น `null` เพราะกลุ่มเล็ก, `dominant_toxin`/`most_common_pair` เป็นสตริงและเป็น `"None"` เมื่อไม่มีค่า) เก็บเฉพาะยอดสรุปไม่มีรหัสตัวอย่าง/บัญชี/ผลตรวจรายตัวอย่าง ส่วน `null` เหลือเฉพาะ `filter_options.date_range` และ `data_through` เมื่อไม่มีวันเก็บ และ `weather` เมื่อไม่ได้ต่อ weather source หรือไม่มีจังหวัด (ใน `weather.data` เป็น `null` เมื่อ `status` = `unavailable`) ดู [สัญญา Snapshot](../APIContract/README.md#public-privacy)
- **การเผยแพร่:** workflow [`dashboard-snapshot.yml`](../../.github/workflows/dashboard-snapshot.yml) (รายชั่วโมง เมื่อ `SNAPSHOT_ENABLED == true`) สั่ง SSM ให้ [`publish-snapshot`](../../infra/aws/publish-snapshot) อัปโหลดไฟล์เวอร์ชันก่อน manifest (ตรวจด้วย `scripts/ci/snapshot.py` ซึ่งบังคับ `suppressed_count` = 0 และไม่มีกลุ่มถูกซ่อน) ยังไม่มีหลักฐานว่ารันจริง (`NEEDS CONFIRMATION`)
- **ผู้บริโภค:** [`snapshotApi.ts`](../../frontend/src/features/dashboard/snapshotApi.ts) อ่าน `manifest.json` จาก `VITE_SNAPSHOT_URL`, ตรวจ SHA-256 และ schema ด้วย Zod, ใช้ Cache API `agriscan-public-snapshot-v2` และคำนวณ `fresh`/`stale` จาก `expires_at` · schema ปฏิเสธฟิลด์ที่ไม่รู้จัก เมื่อเปลี่ยนรูปของไฟล์จึงต้องปล่อยหน้าเว็บที่อ่านรูปใหม่ได้ก่อน

```mermaid
sequenceDiagram
  participant GH as GitHub Actions
  participant H as publish-snapshot on host
  participant P as agriscan snapshot publish
  participant S3 as Snapshot S3
  participant CF as Snapshot CloudFront
  actor G as Guest browser
  GH->>H: SSM document
  H->>P: publish --stdout
  P-->>H: version payload
  H->>S3: put versions id json first
  H->>S3: copy manifest json last
  G->>CF: GET manifest.json from VITE_SNAPSHOT_URL
  alt manifest and version file valid
    CF-->>G: manifest then version json, Zod and sha256 check in browser
  else fetch fails
    G->>G: use Cache API copy and mark stale
  end
```

---

## 6. Sequence 5: Auth, Session Refresh & Permission UI

ระบบเป็น Greenfield Authentication: รหัสผ่านตรวจด้วย **Argon2id** เท่านั้น (ไม่มี PBKDF2 หรือการย้ายบัญชี Django ในโค้ด) บัญชี Google ต้องถูกเชิญไว้ใน `users` ก่อน (invite-only) ทั้งสองช่องทางตรวจ `is_active` แล้วเปิดแถวใน `user_sessions` หนึ่งแถวต่อหนึ่งอุปกรณ์ ตามกติกา [`AGENTS.md`](../../AGENTS.md) §1.2 [US-HOME-01..02](../UserStory/Homepage.md)

![ลำดับการเข้าสู่ระบบ การตรวจ token_version และส่งรายการ Action Permission ให้ Frontend](./seq-auth-rbac.svg)

ที่มา: [`auth/handler.go`](../../backend/internal/auth/handler.go) · [`service.go`](../../backend/internal/auth/service.go) · [`token.go`](../../backend/internal/auth/token.go) · [`google.go`](../../backend/internal/auth/google.go) · [`store.go`](../../backend/internal/auth/store.go)

### 6.1 Login (IMPLEMENTED)

```mermaid
sequenceDiagram
  actor U as User
  participant H as auth Handler
  participant S as auth Service
  participant DB as PostgreSQL
  U->>H: POST /api/v1/auth/login email and password
  H->>H: rate limit 1 rps burst 5, body max 16 KiB, unknown fields rejected
  alt malformed body
    H-->>U: 400 VALIDATION_ERROR
  else
    H->>S: Login
    S->>DB: GetUserByEmail case insensitive
    alt user missing, inactive or no password hash
      S->>S: verify against dummy Argon2id hash for equal latency
      H-->>U: 401 INVALID_CREDENTIALS
    else wrong password
      H-->>U: 401 INVALID_CREDENTIALS
    else correct but temporary password expired
      H-->>U: 401 TEMPORARY_PASSWORD_EXPIRED
    else ok
      S->>DB: StartSession, insert user_sessions and audit auth.sign_in in one transaction
      S->>S: issue access 15m and refresh 7d HMAC tokens with session id and token_version
      H-->>U: 200 access_token, user, permissions, Set-Cookie ag_refresh httpOnly
    end
  end
```

### 6.2 Authenticated call, Refresh และ Logout (IMPLEMENTED)

```mermaid
sequenceDiagram
  actor U as Browser
  participant M as auth Middleware
  participant H as auth Handler
  participant S as auth Service
  participant DB as PostgreSQL
  U->>M: any API call with Bearer access token
  M->>S: AuthenticateToken
  S->>DB: GetSessionUser, users row only while the session row exists
  alt signature, type or exp bad, session ended, user inactive, or token_version differs
    M-->>U: 401 INVALID_TOKEN
  else ok
    M->>M: temporary password outside /api/v1/auth/ gives 403 PASSWORD_CHANGE_REQUIRED
    M->>M: attach Identity to context, rbac.Require resolves DataScope per route
  end
  U->>H: POST /api/v1/auth/refresh with ag_refresh cookie
  alt no cookie
    H-->>U: 401 MISSING_TOKEN
  else token invalid, session ended or token_version mismatch
    H-->>U: 401 INVALID_TOKEN and clear cookie
  else ok
    S->>DB: RenewSession, move expires_at 7d ahead
    H-->>U: 200 new access token and new refresh cookie, same session
  end
  U->>H: POST /api/v1/auth/logout
  H->>S: Logout
  S->>DB: EndSession, DELETE that user_sessions row
  H-->>U: 204 and clear cookie, other devices stay signed in
  U->>H: POST /api/v1/auth/logout-all with Bearer access token
  H->>S: LogoutEverywhere
  S->>DB: EndAllSessions, DELETE every user_sessions row of the account
  H-->>U: 204 and clear cookie, every token of the account becomes invalid
```

`POST /api/v1/auth/password` เปลี่ยนรหัสผ่าน (รวมขั้นบังคับเปลี่ยนรหัสชั่วคราว): ตรวจนโยบาย 12–128 ตัวอักษร ตั้ง hash ใหม่ ล้าง `temporary_password_expires_at` เพิ่ม `token_version` และคืน session ใหม่ ([`service.go`](../../backend/internal/auth/service.go) `ChangePassword`)

### 6.3 Google OIDC invite-only (IMPLEMENTED เมื่อตั้ง `GOOGLE_*`)

```mermaid
sequenceDiagram
  actor U as Browser
  participant H as auth Handler
  participant S as auth Service
  participant G as Google
  participant DB as PostgreSQL
  U->>H: GET /api/v1/auth/google/start?redirect_to
  alt GOOGLE_* not configured
    H-->>U: 302 /?signin_error=SERVICE_UNAVAILABLE
  else
    H-->>U: 302 to Google and Set-Cookie ag_oauth_state signed state and sanitized redirect, 10m
  end
  U->>G: authorize openid email profile
  G-->>U: 302 callback with code and state
  U->>H: GET /api/v1/auth/google/callback
  H->>S: FinishGoogleOAuth
  alt state cookie bad or state mismatch
    H-->>U: 302 /?signin_error=VALIDATION_ERROR
  else
    S->>G: POST token endpoint then GET userinfo, timeout 8s
    alt exchange failed or email not verified
      H-->>U: 302 /?signin_error=INVALID_CREDENTIALS
    else
      S->>DB: SignInWithGoogle by provider_user_id, or by email for gmail and Workspace domains
      alt no invited user
        H-->>U: 302 /?signin_error=ACCOUNT_NOT_INVITED
      else user inactive
        H-->>U: 302 /?signin_error=ACCOUNT_NOT_INVITED
      else ok
        H-->>U: 302 to sanitized relative path and Set-Cookie ag_refresh
      end
    end
  end
```

> รายการ route ทั้งหมด, JSON DTOs, Error Catalog และสเปกคอลัมน์ CSV/XLSX อยู่ใน [APIContract/README.md](../APIContract/README.md)
