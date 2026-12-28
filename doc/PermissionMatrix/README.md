# Permission Matrix ของ AgriScan Pro รุ่น Rewrite

**ฉบับยืนยันสำหรับ MVP (อิงมติ Q3 เมื่อ 22 พฤศจิกายน 2026 ซึ่งถูกแทนที่ด้วยมติเจ้าของวันที่ 26–27 ธันวาคม 2026)** เดิม Q3 กำหนด 3 Role คือ `Guest`, `Researcher` (ทำงานกับ Sample ของตน) และ `Administrator` (ทำงานกับ Sample ทั้งแล็บ) ปัจจุบันใช้ 5 บทบาทบัญชีคือ `administrator` (ผู้ดูแลระบบ / Administrator), `head_researcher` (หัวหน้านักวิจัย / Head researcher), `researcher` (นักวิจัย / Researcher), `research_assistant` (ผู้ช่วยวิจัย / Research assistant) และ `user` (ผู้ใช้ทั่วไป / General user) บวกผู้ที่ไม่ได้เข้าสู่ระบบ `guest` (ผู้เยี่ยมชม / Guest ซึ่งไม่ใช่บทบาทบัญชี) รวม 14 Actions ระบบยังตรวจสิทธิ์ด้วย Action + ขอบเขตข้อมูล เพื่อให้ปรับชุดสิทธิ์ได้ภายหลัง และสิทธิ์ดูยอดสรุปยังแยกจากสิทธิ์ส่งออกผลตรวจรายตัวอย่าง [ขอบเขตและ Actor](../UserStory/USER_STORIES.md#actors) · [Use Case Diagram](../UseCaseDiagram/README.md)

<a id="matrix"></a>

## ตารางสิทธิ์รุ่นแรก

อ่านตารางทีละแถว ตัวอย่างเช่น หัวหน้านักวิจัยและนักวิจัยมีสิทธิ์เหมือนกัน (เห็น ส่งออก และดู Dashboard ได้ทั้งแล็บ แก้ไขและนำเข้าผลได้ทั้งแล็บ แต่สร้างตัวอย่างใหม่ในชื่อตน) ผู้ช่วยวิจัยเห็นและส่งออกได้ทั้งแล็บแต่แก้ไขหรือนำเข้าผลได้เฉพาะ Sample ที่ตนบันทึก ส่วนผู้ใช้ทั่วไปทำได้เฉพาะงานสาธารณะ

| งานและรหัส Action | Guest | Administrator | Head researcher | Researcher | Research assistant | General user |
|---|---|---|---|---|---|---|
| เข้าชมหน้าแรก `homepage:view_public` | สาธารณะ | สาธารณะ | สาธารณะ | สาธารณะ | สาธารณะ | สาธารณะ |
| ดู Dashboard สาธารณะ `dashboard:view_public` | ยอดรวมสาธารณะ | ยอดรวมสาธารณะ | ยอดรวมสาธารณะ | ยอดรวมสาธารณะ | ยอดรวมสาธารณะ | ยอดรวมสาธารณะ |
| ใช้แม่แบบและนำเข้า Sample ใหม่ `sample:import_create` | — | สร้างในชื่อตน | สร้างในชื่อตน | สร้างในชื่อตน | สร้างในชื่อตน | — |
| นำเข้าผลตรวจหรือเขียนทับ Sample เดิม `sample:import_results` | — | แล็บ | แล็บ | แล็บ | ตน | — |
| ลงทะเบียน Sample ทีละตัว `sample:create` | — | สร้างในชื่อตน | สร้างในชื่อตน | สร้างในชื่อตน | สร้างในชื่อตน | — |
| แก้ไข Sample และผลตรวจทีละตัว `sample:edit` | — | แล็บ | แล็บ | แล็บ | ตน | — |
| ลบ Sample ทีละตัวหรือหลายตัวพร้อมกัน `sample:delete` | — | แล็บ | — | — | — | — |
| อนุมัติขั้นตอนถัดไปของ Sample `sample:advance_process` | — | แล็บ | — | — | — | — |
| ถอยขั้นล่าสุดของ Sample `sample:reverse_process` | — | แล็บ | — | — | — | — |
| เปิดรายการและรายละเอียดรายตัวอย่าง `sample:view_list_detail` | — | แล็บ | แล็บ | แล็บ | แล็บ | — |
| ส่งออกข้อมูลรายตัวอย่าง `sample:export_records` | — | แล็บ | แล็บ | แล็บ | แล็บ | — |
| ดู Dashboard ภายในและกรองยอดสรุป `dashboard:view_internal` | — | แล็บ | แล็บ | แล็บ | แล็บ | — |
| จัดการบัญชีผู้ใช้ `user:manage` | — | ทุกบัญชี | — | — | — | — |
| ดู activity log `audit:view` | — | ทุกบัญชี | — | — | — | — |

- **Guest** (`guest`) คือผู้เยี่ยมชมที่ไม่ได้เข้าสู่ระบบ (เดิมเรียก `Public Visitor`) ไม่ใช่บทบาทที่เก็บในตาราง `users` คำขอที่ไม่มีการยืนยันตัวตนได้สิทธิ์ชุดนี้ ใช้ได้เฉพาะหน้าแรก คู่มือ และ Public Dashboard **General user** (`user`) เป็นบทบาทบัญชีที่ Administrator สร้างให้ มีสิทธิ์ใน `policy` เท่ากับ Guest (`homepage:view_public` และ `dashboard:view_public` 2 รายการ) แต่เข้าสู่ระบบแล้วใช้บัญชีของตน (`/api/v1/auth/account`, `/api/v1/auth/password`) และอ่าน `/api/v1/openapi.json` ได้เพราะจุดเหล่านั้นตรวจแค่ตัวตน ไม่ใช้ Action
- **สร้างในชื่อตน** และ **ตน** มีค่า `data_scope` เป็น `own_samples` เท่ากัน แต่ใช้ต่างกันตามงาน: `sample:create` และ `sample:import_create` หมายถึงตัวอย่างใหม่ถูกบันทึกในชื่อผู้สร้าง (`recorded_by_id` = ผู้เรียก ซึ่งทั้ง 4 บทบาทแล็บทำได้) ส่วน `sample:edit` และ `sample:import_results` ของ `research_assistant` หมายถึงแก้ไข/นำเข้าผลได้เฉพาะ Sample ที่ `recorded_by_id` เป็นรหัสของตน (`ScopeFilter.CanAccessOwner`) การอัปเดตผลหรือเขียนทับคง `recorded_by_id` และ `received_at` ของเดิม ผู้ทำรายการล่าสุดอยู่ใน `updated_by_id`
- **แล็บ** (`lab_all_samples`) หมายถึง Sample ทั้งหมดของแล็บตาม Action ที่มอบให้ ทั้ง 4 บทบาทแล็บใช้ขอบเขตนี้ใน list, detail, export, Dashboard ภายใน และ weather (`policy.go` `labReadPermissions`) แบบออกแบบ MVP สมมติหนึ่งแล็บต่อหนึ่งฐานข้อมูล หากหลายแล็บจะใช้ฐานเดียวกัน ต้องกำหนดความสัมพันธ์ผู้ใช้และ Sample กับแล็บก่อนเปิดใช้ขอบเขตนี้
- **ทุกบัญชี** (`all_accounts`) หมายถึงบัญชีผู้ใช้ทั้งหมด ใช้กับ `user:manage` และ `audit:view` การดูและแก้บัญชีของตนเอง (`/api/v1/auth/account`, `/api/v1/auth/password`) ใช้แค่การเข้าสู่ระบบ ไม่ใช้ Action
- **สาธารณะ** (`public`) หมายถึงเนื้อหาหน้าแรก ส่วน **ยอดรวมสาธารณะ** (`public_aggregate`) คือยอดรวมสาธารณะจาก Public Snapshot v2 ตามมติเจ้าของ 27 ธันวาคม 2026 ไฟล์นี้เผยแพร่ทุกขนาดกลุ่ม ไม่มีการปกปิดกลุ่ม `< 5` และไม่มี complementary suppression (`suppressed_count` = 0) แต่เก็บเฉพาะยอดสรุป ไม่มีรหัสตัวอย่าง บัญชี หรือผลตรวจรายตัวอย่าง (Q7 เมื่อ 22 พฤศจิกายน 2026 ยืนยันให้เปิด Public Dashboard ในรุ่นแรก เดิมกำหนดปกปิดกลุ่ม `< 5` ซึ่งถูกแทนที่แล้ว)
- **—** หมายถึงปฏิเสธ ทุกคำขอภายในต้องผ่านการตรวจสิทธิ์และขอบเขตที่ฝั่งเซิร์ฟเวอร์ คำขอจาก Guest ไปยังงานภายในได้ `401` ผู้ที่เข้าสู่ระบบแล้วแต่ขาดสิทธิ์ (เช่น `user`) ได้ `403` (route guard ของ Import ตอบ `403 INSUFFICIENT_PERMISSION` ก่อนอ่านไฟล์อัปโหลดเมื่อบทบาทนั้นนำเข้าอะไรไม่ได้เลย) ทางลัดบนหน้าแรกแสดงตามสิทธิ์เดียวกัน
- Dashboard ทั้งภายในและสาธารณะไม่มีตัวชี้วัดที่อิงเกณฑ์ EU ในรุ่นแรก (Q5) ส่วนป้าย `n<5` บน Dashboard ภายในเป็นการแสดงผลฝั่งเบราว์เซอร์อย่างเดียว (ทำกลุ่มเล็กให้จางลงและไม่จัดอยู่ในอันดับ ค่ายังแสดงและ API ยังส่งค่าเต็ม ไม่ใช่การปกปิดข้อมูล)

<a id="enforcement"></a>

## จุดบังคับใช้สิทธิ์ในโค้ด (ตรวจเทียบ `policy.go` และ handler ปัจจุบัน)

ตาราง Role × Action × Scope มีแหล่งจริงที่เดียวคือ `policy` ใน [`rbac/policy.go`](../../backend/internal/rbac/policy.go) ตรงกับตารางด้านบนทุกช่อง (**IMPLEMENTED/TESTED**) ข้อสังเกต: ทั้ง 4 บทบาทแล็บได้ `sample:import_create` และ `sample:create` ขอบเขต `own_samples` (สร้างในชื่อตน) และได้ list, detail, export, Dashboard ภายใน ขอบเขต `lab_all_samples`; `head_researcher` กับ `researcher` ใช้ชุด `researchPermissions` เดียวกัน; `Guest` และ `user` ไม่ได้รับ Action ภายในใด ๆ

### ฝั่งเซิร์ฟเวอร์ (บังคับจริง)

| Action | Route | ชั้นตรวจสิทธิ์ | ชั้นกรองข้อมูลตาม Scope |
|---|---|---|---|
| `sample:view_list_detail` | `GET /api/v1/samples`, `/samples/{sample_id}`, `/sample-details`, `/sample-filter-options` | `rbac.Require(ActionSampleViewList)` ใน [`samples/handler.go`](../../backend/internal/samples/handler.go) (Guest `401 MISSING_TOKEN`, `user` หรือผู้ขาดสิทธิ์ `403 INSUFFICIENT_PERMISSION`; ทั้ง 4 บทบาทแล็บผ่านด้วย `lab_all_samples`) | List/filter-options: `samples.BuildWhere` เติม `TRUE` เมื่อ `lab_all_samples` (และเติม `s.recorded_by_id = $actor` หาก policy เป็น `own_samples` — [`samples/query.go`](../../backend/internal/samples/query.go), `samples/store.go` `ListFilterOptions`) · Detail: `ScopeFilter.CanAccessOwner` ใน `Service.GetBySampleID` คืน `true` ทันทีเมื่อ `lab_all_samples`; ส่วนที่เป็น `own_samples` นอกขอบเขตได้ `403 SCOPE_FORBIDDEN` (`service.go`) |
| `sample:export_records` | `GET /api/v1/samples/export` | `rbac.Require(ActionSampleExportRecords)` ใน [`export/handler.go`](../../backend/internal/export/handler.go) (ทั้ง 4 บทบาทแล็บได้ `lab_all_samples`, `user` `403 INSUFFICIENT_PERMISSION`, Guest `401`) | `BuildWhere` ใน `StreamSamples` ใช้ `lab_all_samples` ส่งออกได้ทั้งแล็บ (ขอรหัสของผู้อื่นก็ได้) · `validateAndNormalize` และ `checkOwnSampleScope` ใน [`export/service.go`](../../backend/internal/export/service.go), [`export/store.go`](../../backend/internal/export/store.go) คง fail-closed `403 SCOPE_FORBIDDEN` เมื่อ scope ไม่ถูกต้อง หรือเมื่อ scope เป็น `own_samples` และรหัสที่ขอมีของคนอื่น (กรณีหลังไม่เกิดจาก policy ปัจจุบัน) · `audit_logs` เก็บ `data_scope` |
| `dashboard:view_internal` | `GET /api/v1/dashboard`, `/dashboard/weather` | `rbac.Require(ActionDashboardInternal)` ใน [`dashboard/handler.go`](../../backend/internal/dashboard/handler.go), [`weather/handler.go`](../../backend/internal/weather/handler.go) (ทั้ง 4 บทบาทแล็บได้ `lab_all_samples`, `user` `403`, Guest `401`) | `BuildWhere` ทั้งแถวและตัวเลือกใน `Load` ([`dashboard/store.go`](../../backend/internal/dashboard/store.go)) และ `ResolveScopeStats` ([`weather/store.go`](../../backend/internal/weather/store.go)) ใช้ `lab_all_samples` ตัวกรอง `region/province/sub_type` AND กับ scope เสมอ · `data_scope` ในคำตอบ Dashboard คือ scope ที่ resolve ได้ (`lab_all_samples`) |
| `sample:import_create` | `GET /import-templates` (`mode=create`), `POST /imports/preview`, `POST /imports` (`mode=create`) | route guard `rbac.Require(ActionSampleImportCreate, ActionSampleImportResults)` ใน [`ingestion/handler.go`](../../backend/internal/ingestion/handler.go) (POST ผ่าน rate limiter ก่อน guard; Guest `401 MISSING_TOKEN`, `user` `403 INSUFFICIENT_PERMISSION` ก่อนอ่าน upload) แล้ว `Service.requireModeScope` ใน [`ingestion/service.go`](../../backend/internal/ingestion/service.go) ตรวจ `sample:import_create` ตาม `mode=create` อีกชั้น | แถวใหม่บันทึก `recorded_by_id = actor` (ในชื่อตน) · เขียนทับรหัสซ้ำที่ยืนยันแล้วต้องผ่านชั้น `import_results` ด้านล่างใน worker |
| `sample:import_results` | โหมด `update` ของ `GET`/`POST /import-templates`, `/imports/preview`, `/imports`; `GET /imports` และ `GET /imports/{id}` (ประวัติและผล); `POST /import-templates`; และการ overwrite ใน `create` | route guard `rbac.Require(ActionSampleImportResults)` สำหรับ `POST /import-templates`, `GET /imports`, `GET /imports/{id}` และ `requireImport` สำหรับ `/imports/preview`, `/imports` (`POST`) ตาม `ingestion/handler.go` แล้ว `requireModeScope` (+ `BuildPrefilledTemplate` ตรวจทั้ง view และ update ต่อรหัส → `403 INSUFFICIENT_PERMISSION` ถ้ารหัสไม่พบหรือนอกขอบเขตใดขอบเขตหนึ่ง ดังนั้น `research_assistant` ทำแม่แบบพร้อมกรอกรหัสได้เฉพาะรหัสที่ตนบันทึก) | ขอบเขตจาก policy: `research_assistant` ได้ `own_samples`, อีก 3 บทบาทแล็บได้ `lab_all_samples` · Preview `update`: `scope.CanAccessOwner` ต่อแถว (`SCOPE_FORBIDDEN` ใน `failed_rows`); Preview `create` ใส่รหัสซ้ำใน `duplicate_sample_ids` โดยไม่กรองเจ้าของ (`service.go`) · ประวัติ/รายงาน: `jobInScope` ใน [`ingestion/job_store.go`](../../backend/internal/ingestion/job_store.go) จำกัด `user_id = actor` เมื่อ `own_samples` (RA เห็นเฉพาะงานของตน) และเห็นทุกงานเมื่อ `lab_all_samples` งานไม่พบหรือนอกขอบเขตได้ `404` · ตอนบันทึก: worker ใช้ role ปัจจุบันของบัญชีและขอบเขต `sample:import_results` แล้ว `lockSampleForMutation` เรียก `samples.LockSample` ล็อกแถวและตรวจ `CanAccessOwner` ([`ingestion/store.go`](../../backend/internal/ingestion/store.go), [`samples/store_write.go`](../../backend/internal/samples/store_write.go)) แถวนอกขอบเขตรายงาน `SCOPE_FORBIDDEN` ใน `failed_rows` (`runner.go`) |
| `sample:create` | `POST /api/v1/samples` | `rbac.Require(ActionSampleCreate)` ใน [`samples/handler.go`](../../backend/internal/samples/handler.go) (4 บทบาทแล็บได้ `own_samples` ในความหมายสร้างในชื่อตน, `user` `403`, Guest `401`) | `recorded_by_id` = `scope.ActorID` ของผู้เรียกเสมอ (ไม่รับจาก body, `samples/service.go` `Create`) |
| `sample:edit` | `PATCH /api/v1/samples/{sample_id}` | `rbac.Require(ActionSampleEdit)` (`lab_all_samples` สำหรับ Admin/Head researcher/Researcher, `own_samples` สำหรับ Research assistant; `user` `403 INSUFFICIENT_PERMISSION`) | `LockSample` ใน [`samples/store_write.go`](../../backend/internal/samples/store_write.go) ตรวจ `CanAccessOwner` ภายใต้ `FOR UPDATE` → `research_assistant` แก้ Sample ของบัญชีอื่นได้ `403 SCOPE_FORBIDDEN` (เหมือน detail เมื่อ scope เป็น `own_samples`) · รวมการลบผลตรวจทีละตัวด้วย `remove_mycotoxin_results` |
| `sample:delete` | `DELETE /api/v1/samples/{sample_id}`, `POST /api/v1/sample-deletions` | `rbac.Require(ActionSampleDelete)` (เฉพาะ Administrator ตาม legacy `IsAdmin`; บทบาทอื่น `403 INSUFFICIENT_PERMISSION`) | `LockSample`/`LockSamples` เช่นเดียวกัน ขอบเขต `lab_all_samples` |
| `sample:advance_process` | `POST /api/v1/samples/{sample_id}/process-steps` | `rbac.Require(ActionSampleAdvanceProcess)` (เฉพาะ Administrator) | `AdvanceProcess` ใน [`samples/store_process.go`](../../backend/internal/samples/store_process.go) ใช้ `LockSample` เดียวกัน |
| `sample:reverse_process` | `POST /api/v1/samples/{sample_id}/process-step-reversals` | `rbac.Require(ActionSampleReverseProcess)` (เฉพาะ Administrator) | `ReverseProcess` ใน [`samples/store_process.go`](../../backend/internal/samples/store_process.go) ใช้ `LockSample` เดียวกัน |
| `user:manage` | `GET`/`POST /api/v1/users`, `GET`/`PATCH`/`DELETE /api/v1/users/{id}`, `POST /api/v1/users/{id}/reset-password` | `rbac.Require(ActionUserManage)` ใน [`users/handler.go`](../../backend/internal/users/handler.go) (เฉพาะ Administrator) | ไม่มีตัวกรองแถว · `role` ที่กำหนดได้อยู่ใน `assignableRoles` ใน [`users/validate.go`](../../backend/internal/users/validate.go) (5 บทบาทบัญชี ไม่รวม `guest`) · กติกาแถวของตนเอง (`SELF_CHANGE_FORBIDDEN`) และการตรวจซ้ำว่าผู้ทำยังเป็น Administrator (`401`) อยู่ใน [`users/store_write.go`](../../backend/internal/users/store_write.go) ภายใต้ row lock |
| `audit:view` | `GET /api/v1/audit-logs` | `rbac.Require(ActionAuditView)` ใน [`audit/handler.go`](../../backend/internal/audit/handler.go) (เฉพาะ Administrator) | ไม่มี scope รายแถว เห็นทั้งแล็บ |
| `homepage:view_public`, `dashboard:view_public` | ไม่มี route ใน Go ที่ผูกกับ 2 Action นี้โดยตรง | ปรากฏใน `policy` และใน `permissions[]` ของ login/refresh/`/auth/me` (`GET /auth/me` ตรวจแค่ตัวตน) | Public Dashboard เป็นไฟล์ snapshot ที่ฝั่ง backend สร้างโดย [`internal/snapshot`](../../backend/internal/snapshot/README.md) (`agriscan snapshot publish` จากข้อมูลทั้งแล็บ แสดงทุกขนาดกลุ่ม ไม่ปกปิดกลุ่ม `< 5`, `suppressed_count` = 0, heatmap มี `positive_count` และเก็บเฉพาะยอดสรุป) — ไม่มี HTTP route สำหรับ Public Snapshot |

กลไกกลาง: `auth.Middleware` แนบ `rbac.Identity` จาก Bearer token (ไม่มี header = Guest) บัญชีที่ยังใช้รหัสผ่านชั่วคราวถูกปฏิเสธ `403 PASSWORD_CHANGE_REQUIRED` นอก `/api/v1/auth/` ก่อนถึงการตรวจสิทธิ์ → `rbac.Require` เรียก `Resolve(role, action)` แล้วใส่ `DataScope` ลง context (`ScopeFilterFromContext`) → store ใช้ `BuildWhere` แบบ fail-closed (scope อื่นหรือ `own_samples` ที่ `ActorID <= 0` คืน `ok=false`: list คืนชุดว่าง ส่วน filter-options, dashboard, weather และ export คืน `SCOPE_FORBIDDEN`) Token ถูกเพิกถอนด้วย `user_sessions` (ทีละอุปกรณ์) หรือ `users.token_version` (ทั้งบัญชี) (ดู [API Contract](../APIContract/README.md#1-กติกามาตรฐานของ-api)) `GET /auth/me` ตรวจแค่ว่ามี identity และไม่ผ่าน `rbac.Require`

ความไม่สอดคล้องเล็กน้อยที่พบ (ไม่ใช่ช่องโหว่สิทธิ์): `GET /import-templates` ไม่มี rate limit ขณะที่ `POST /import-templates` ใช้ limiter

### ฝั่ง Frontend (การแสดงผลเท่านั้น ไม่ใช่การบังคับสิทธิ์)

| จุด | พฤติกรรม | ที่มา |
|---|---|---|
| `can(action)` | ค้นใน `permissions[]` ที่ได้จาก `/auth/login`, `/auth/refresh` | [`features/auth/AuthProvider.tsx`](../../frontend/src/features/auth/AuthProvider.tsx), [`auth.ts`](../../frontend/src/features/auth/auth.ts) |
| เมนูและทางลัด | แสดงตาม `actions` ของแต่ละเมนู (`home`, `dashboard`, `guide` ไม่ต้องมี action; `samples` ต้องมี `sample:view_list_detail`; `users` ต้องมี `user:manage`; `audit` ต้องมี `audit:view`; `account` ไม่อยู่ในเมนูแต่เข้าจาก avatar) ดังนั้น `user` เห็นเมนู home, dashboard (public) และ guide | [`app/shell.ts`](../../frontend/src/app/shell.ts) |
| Route guard | `/samples`, `/samples/export`, `/samples/import` (หน้าเดียวกัน) ผ่าน `SamplesBoundary` ด้วย `sample:view_list_detail` (ไม่ผ่านแสดงข้อความ/ปุ่มเข้าสู่ระบบ); `/samples/new` ใช้ `sample:create` และ `/samples/edit` ใช้ `sample:edit`; pop-up ส่งออก/นำเข้าแจ้งเองเมื่อไม่มีสิทธิ์; `/dashboard` เลือกหน้าภายในเมื่อ `can('dashboard:view_internal')` ไม่เช่นนั้นแสดง Public Dashboard (ทั้ง Guest และ `user`); `/users` และ `/audit` ใช้ `AuthGate` ตรวจ `user:manage` และ `audit:view`; `/account` และ `/guide/api` ใช้ `AuthGate` ตรวจแค่เข้าสู่ระบบ; `/` และ `/guide` เปิดสาธารณะ | [`SamplesBoundary.tsx`](../../frontend/src/features/samples/SamplesBoundary.tsx), [`app/AppRoutes.tsx`](../../frontend/src/app/AppRoutes.tsx), [`features/auth/AuthGate.tsx`](../../frontend/src/features/auth/AuthGate.tsx) |

การซ่อนเมนู/หน้าเป็นเพียง UX หากแก้ฝั่งเบราว์เซอร์ คำขอยังถูกปฏิเสธโดยชั้นเซิร์ฟเวอร์ข้างต้นเสมอ

## Action และ Role ที่เลื่อนไปหลังรุ่นแรก

| รายการ | เหตุผล | ข้อเสนอเมื่อเปิดใช้ |
|---|---|---|
| `homepage:edit` แก้ไข เผยแพร่ หรือคืนค่าเนื้อหาหน้าแรก | Q6 เลือกหน้าแรกแบบกระชับที่ไม่มีการจัดการเนื้อหา | มอบให้ Administrator |
| `dashboard:simulate_threshold` จำลองผลจากการปรับเกณฑ์ | Q7 ยังไม่นำ Threshold Simulation เข้ารุ่นแรก | ต้องถือร่วมกับ `dashboard:view_internal` และจำลองเฉพาะข้อมูลที่ดูได้ใน Dashboard ภายใน |
| `Custom Role (Future)` | MVP ใช้ 5 บทบาทบัญชีคงที่ (มติ 26–27 ธันวาคม 2026 แทน Q3 เดิมที่จำกัด 3 Role) ยังไม่มีหน้าจอหรือตารางสำหรับกำหนด Role เอง | Role ใหม่เริ่มโดยไม่มีสิทธิ์งานภายใน และเปิดเฉพาะ Action พร้อมขอบเขตที่มอบให้ เช่น *Lab Viewer* ที่ถือเพียง `dashboard:view_internal` ขอบเขตแล็บ |

## สิทธิ์ที่ใช้ในแต่ละกรณีใช้งาน

| Use Case และ User Story | กติกาที่ต้องตรวจได้ |
|---|---|
| [UC-HOME-01](../UseCaseDiagram/homepage.svg#UC-HOME-01) · [US-HOME-01](../UserStory/Homepage.md#us-home-01) | Guest เปิดหน้าแรกได้ ปุ่มไป Dashboard แสดงยอดรวมสาธารณะโดยไม่ต้องเข้าสู่ระบบ |
| [UC-HOME-02](../UseCaseDiagram/homepage.svg#UC-HOME-02) · [US-HOME-02](../UserStory/Homepage.md#us-home-02) | เมื่อเข้าสู่ระบบแล้ว ให้แสดงทางลัดตาม Action ของปลายทาง เช่น ทางไปตาราง Sample ตรวจ `sample:view_list_detail` Guest เห็นเฉพาะทางเข้าสาธารณะและปุ่มเข้าสู่ระบบ |
| [UC-HOME-03](../UseCaseDiagram/homepage.svg#UC-HOME-03) · [US-HOME-03](../UserStory/Homepage.md#us-home-03) | เลื่อนไปหลังรุ่นแรก (Q6) |
| [UC-IMP-01](../UseCaseDiagram/samples.svg#UC-IMP-01) · [US-IMP-01](../UserStory/Import.md#us-imp-01) | `sample:import_create` ใช้ลงทะเบียน Sample ใหม่ในชื่อผู้ส่ง รวมผลที่ส่งมาพร้อม Sample ใหม่นั้น เมื่อพบรหัสที่มีอยู่แล้ว ระบบถามผู้ใช้ก่อนว่าจะเขียนทับหรือข้าม (Q2) หากเลือกเขียนทับ ให้ตรวจ `sample:import_results` ในขอบเขตของ Sample เดิมทีละรหัสก่อนเขียน รหัสนอกขอบเขตไม่ถูกเขียนทับและแจ้งเป็นแถวผิด |
| [UC-IMP-02](../UseCaseDiagram/samples.svg#UC-IMP-02) · [US-IMP-02](../UserStory/Import.md#us-imp-02) | `sample:import_results` ตรวจขอบเขตของ Sample แต่ละรหัสในไฟล์ แถวที่ขอแก้ Sample นอกขอบเขตต้องถูกปฏิเสธ และผลเดิมของ Sample นั้นคงอยู่ |
| [UC-IMP-03](../UseCaseDiagram/samples.svg#UC-IMP-03) · [US-IMP-03](../UserStory/Import.md#us-imp-03) | รายงานแถวผิดอยู่ใน `failed_rows` ของงานนำเข้า (`GET /imports/{id}` ใช้ `sample:import_results`) `research_assistant` เห็นรายงานเฉพาะงานที่ตนส่ง ส่วน Administrator, Head researcher และ Researcher เห็นของทุกงานในแล็บ (อนุมัติพร้อมงานนำเข้าเบื้องหลัง 25 ธันวาคม 2026) |
| [UC-EXP-01](../UseCaseDiagram/samples.svg#UC-EXP-01) · [US-EXP-01](../UserStory/Export.md#us-exp-01) | `sample:export_records` ใช้ได้ทั้งการส่งออกทั้งหมด (Bulk) และการส่งออกตามตัวกรอง ระบบคำนวณชุดที่ส่งจริงจากขอบเขตของผู้ขอร่วมกับตัวกรอง (Q1) |
| [UC-EXP-02](../UseCaseDiagram/samples.svg#UC-EXP-02) · [US-EXP-02](../UserStory/Export.md#us-exp-02) | ตรวจสิทธิ์ประกอบทุกคำขอส่งออก Guest ได้ `401` ผู้ที่เข้าสู่ระบบแล้วขาดสิทธิ์ส่งออกได้ `403` การส่งออกทั้งหมดจำกัดเฉพาะ Sample ที่ได้รับสิทธิ์ การขอเจาะจงเฉพาะรหัสนอกขอบเขตถูกปฏิเสธ |
| [UC-DASH-01](../UseCaseDiagram/dashboard.svg#UC-DASH-01) · [US-DASH-01](../UserStory/Dashboard.md#us-dash-01) | `dashboard:view_internal` คำนวณยอดรวมจาก Sample ภายในขอบเขตที่มอบให้บัญชี |
| [UC-DASH-02](../UseCaseDiagram/dashboard.svg#UC-DASH-02) · [US-DASH-02](../UserStory/Dashboard.md#us-dash-02) | การกรองและล้างตัวกรองใช้ `dashboard:view_internal` เดิม เมื่อล้างตัวกรอง ยอดรวมกลับมาครบเฉพาะขอบเขตที่บัญชีดูได้ |
| [UC-DASH-03](../UseCaseDiagram/dashboard.svg#UC-DASH-03) · [US-DASH-03](../UserStory/Dashboard.md#us-dash-03) | เลื่อนไปหลังรุ่นแรก (Q7) |
| [UC-DASH-04](../UseCaseDiagram/dashboard.svg#UC-DASH-04) · [US-DASH-04](../UserStory/Dashboard.md#us-dash-04) | ทุกคนเห็นเฉพาะยอดที่เผยแพร่ ข้อมูลรายตัวอย่างและตัวกรองภายในต้องใช้สิทธิ์ของงานนั้น |

## ตัวอย่างสำหรับตรวจรับ

สมมติให้นักวิจัย (`researcher`) A และ B ลงทะเบียน Sample คนละหนึ่งรหัสในแล็บเดียวกัน และมีผู้ช่วยวิจัย (`research_assistant`) C อีกคน ตัวอย่างต่อไปนี้ใช้ตรวจผลตามตารางสิทธิ์ MVP ปัจจุบัน

| สถานการณ์ | ผลที่คาด |
|---|---|
| A ขอส่งออกทั้งหมด (Bulk) หรือขอเฉพาะรหัสของ B | ไฟล์มี Sample ที่ขอตาม scope `lab_all_samples` ของ A ทั้งการขอทั้งหมดและการระบุรหัสของ B (C ก็ส่งออกได้ทั้งแล็บเช่นกัน) |
| A เปิด Dashboard ภายใน | นับรวมทั้งสอง Sample ของ A และ B ตาม `lab_all_samples` |
| Admin หรือ A แก้ `AFB1` ของ Sample ที่ A ลงทะเบียน | A, B และ C ยังดูและส่งออก Sample นั้นได้ทุกคน (อ่านเป็น `lab_all_samples`) เจ้าของและเวลารับเดิม ส่วน `updated_by_id` เป็นคนที่แก้ |
| C เรียก `PATCH` แก้ Sample ที่ B ลงทะเบียน | `403 SCOPE_FORBIDDEN` เพราะ `sample:edit` ของ C เป็น `own_samples` ข้อมูลเดิมคงอยู่ แต่ C ยังเปิดดูรายละเอียด Sample นั้นได้ปกติ |
| A ยืนยันเขียนทับรหัสจาก Preview แล้วพบการชนเพิ่มขณะบันทึก | เฉพาะรหัสที่ยืนยันและผ่าน `sample:import_results` เขียนทับได้ รหัสที่เพิ่งชนรายงาน `DUPLICATE_REQUIRES_CONFIRMATION` ข้อมูลเดิมคงอยู่ |
| A นำเข้าไฟล์ลงทะเบียนที่มีรหัสเดิมของ A และรหัสของ B แล้วเลือกเขียนทับ | ระบบแจ้งรหัสซ้ำทั้งสองก่อนบันทึก รหัสที่ยืนยันถูกเขียนทับได้ทั้งคู่เพราะ `sample:import_results` ของ A เป็น `lab_all_samples` (แต่ถ้าเป็นคนละอันที่ C ยืนยันเขียนทับ รหัสของ B จะถูกแจ้ง `SCOPE_FORBIDDEN` ใน `failed_rows` และข้อมูลของ B คงเดิม) |
| Administrator ส่งออกตามตัวกรองจังหวัดที่ตรงกับทั้งสองรหัส | ไฟล์มีทั้งสอง Sample และ Dashboard ภายในของ Administrator นับได้สอง Sample |
| General user (`user`) เรียก `/api/v1/samples` หรือ `/api/v1/imports` | ได้ `403 INSUFFICIENT_PERMISSION` (บน `/imports` ได้จาก route guard ก่อนอ่านไฟล์อัปโหลด) ส่วนเปิด `/dashboard` เห็น Public Dashboard เพราะไม่มี `dashboard:view_internal` |
| Guest เปิด `/dashboard` และเรียก API ส่งออก | เห็นยอดรวมสาธารณะจาก Public Snapshot ครบทุกขนาดกลุ่ม (ไม่ซ่อนกลุ่ม `< 5` และ `suppressed_count` เป็น `0`) คำขอส่งออกได้ `401 MISSING_TOKEN` |

<a id="q3"></a>

## สถานะการตัดสินใจ

**Q3 ตอบแล้ว (22 พฤศจิกายน 2026) และถูกปรับโดยมติเจ้าของวันที่ 26–27 ธันวาคม 2026** คำตอบเดิมของ Q3 ให้ MVP ใช้ `Administrator`, `Researcher` และ `Guest` โดย Researcher ได้ขอบเขต “ตน” ทั้งสี่งาน (ดูยอดสรุปภายใน ดูรายการและรายละเอียด อัปเดตผลตรวจ และส่งออก) และ Administrator ได้ขอบเขต “แล็บ” ปัจจุบันถูกแทนด้วย 5 บทบาทบัญชี (`administrator`, `head_researcher`, `researcher`, `research_assistant`, `user`) บวก `guest` ผู้ที่ไม่ได้เข้าสู่ระบบ ตามตารางด้านบน: ขอบเขต “แล็บ” สำหรับ list, detail, export และ Dashboard ภายในของทั้ง 4 บทบาทแล็บ ขอบเขต “ตน” เหลือที่ `sample:edit` และ `sample:import_results` ของ `research_assistant` (ส่วน `sample:create` และ `sample:import_create` เป็น `own_samples` ในความหมายสร้างในชื่อตนสำหรับทุกบทบาทแล็บ) การสร้าง/แก้ role ของบัญชีใน DB จำกัดด้วย `users_role_check` หลัง migration `00009_legacy_roles.sql` ที่ขยายค่าเดิม บัญชี `researcher` เดิมยังเป็น `researcher` ตามเดิม และระบบไม่มีการสมัครเอง (Administrator สร้างบัญชีให้)

**เจ้าของ Sample เก่าตอนย้ายข้อมูล** `agriscan import-legacy` จับคู่ผู้บันทึกกับบัญชีที่มีอยู่ด้วยอีเมล จับคู่ไม่ได้ให้ `recorded_by_id` ว่าง ทั้ง 4 บทบาทงานแล็บยังเห็น Sample นั้น แต่ `research_assistant` แก้ไขไม่ได้ **ยังต้องยืนยัน** ว่า Administrator ต้องกำหนดเจ้าของภายหลังได้หรือไม่ ปัจจุบันโปรแกรมไม่มีช่องทางเปลี่ยน `recorded_by_id` [รายละเอียดที่ยังต้องยืนยัน](../UserStory/USER_STORIES.md#follow-ups)

**Q1, Q2, Q6 และ Q7** ตอบแล้วและมีผลต่อแถวที่เกี่ยวข้องในตารางนี้ ได้แก่ การส่งออกแบบ Bulk หรือตามตัวกรอง การถามก่อนเขียนทับรหัสเดิม การเลื่อน `homepage:edit` และ `dashboard:simulate_threshold` และการเปิดยอดรวมสาธารณะ [คำตอบของทีม](../UserStory/USER_STORIES.md#open-decisions)
