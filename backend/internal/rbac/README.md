# `internal/rbac` — Role-Based Action & DataScope Authorization

แพ็กเกจกลางสำหรับสิทธิ์ของบัญชี 5 บทบาทและผู้ที่ยังไม่เข้าสู่ระบบ (`guest`) สำหรับ 14 actions แต่ละสิทธิ์ระบุขอบเขตข้อมูลจาก 5 ค่า โดย service และ store ใช้ขอบเขตนี้ตรวจสิทธิ์ระดับแถว

> **เอกสารอ้างอิง:** [Permission Matrix](../../../doc/PermissionMatrix/README.md) · [`internal/platform`](../platform/README.md)

---

## 1. โครงสร้างไฟล์ (1:1 Test Pairing)

| ไฟล์ | ไฟล์เทสคู่กัน | หน้าที่หลัก |
|---|---|---|
| [`policy.go`](./policy.go) | [`policy_test.go`](./policy_test.go) | Policy Map, `ScopeFilter.CanAccessOwner`, Context Helpers และ Middleware `Require(action)` |

---

## 2. ตารางสิทธิ์ MVP (`Role × Action → DataScope`)

| Action | `guest` | `administrator` | `head_researcher` | `researcher` | `research_assistant` | `user` |
|---|---|---|---|---|---|---|
| `homepage:view_public` | `public` | `public` | `public` | `public` | `public` | `public` |
| `dashboard:view_public` | `public_aggregate` | `public_aggregate` | `public_aggregate` | `public_aggregate` | `public_aggregate` | `public_aggregate` |
| `sample:import_create` | — | `own_samples` | `own_samples` | `own_samples` | `own_samples` | — |
| `sample:import_results` | — | `lab_all_samples` | `lab_all_samples` | `lab_all_samples` | `own_samples` | — |
| `sample:create` | — | `own_samples` | `own_samples` | `own_samples` | `own_samples` | — |
| `sample:edit` | — | `lab_all_samples` | `lab_all_samples` | `lab_all_samples` | `own_samples` | — |
| `sample:delete` | — | `lab_all_samples` | — | — | — | — |
| `sample:advance_process` | — | `lab_all_samples` | — | — | — | — |
| `sample:reverse_process` | — | `lab_all_samples` | — | — | — | — |
| `sample:view_list_detail` | — | `lab_all_samples` | `lab_all_samples` | `lab_all_samples` | `lab_all_samples` | — |
| `sample:export_records` | — | `lab_all_samples` | `lab_all_samples` | `lab_all_samples` | `lab_all_samples` | — |
| `dashboard:view_internal` | — | `lab_all_samples` | `lab_all_samples` | `lab_all_samples` | `lab_all_samples` | — |
| `user:manage` | — | `all_accounts` | — | — | — | — |
| `audit:view` | — | `all_accounts` | — | — | — | — |

- `PermissionsFor(role)` คืนสำเนารายการตามลำดับของ policy สำหรับฟิลด์ `permissions` ใน Login, Refresh และ `/api/v1/auth/me`
- `Resolve(role, action)` คืน `(DataScope, true)` หรือ `("", false)` เมื่อไม่ได้รับอนุญาต
- ตารางนี้รวม action ตามขอบเขต MVP ปัจจุบัน โดย route ที่เปิดใช้งานแล้วได้แก่ [Samples](../samples/README.md), [Ingestion](../ingestion/README.md), [Export](../export/README.md), [Dashboard](../dashboard/README.md), [Weather](../weather/README.md), [Users](../users/README.md) และ [Audit](../audit/README.md) ส่วน Public Snapshot เป็น CLI `agriscan snapshot publish` ไม่มี route HTTP [API Contract](../../../doc/APIContract/README.md) · [จุดลงทะเบียน route](../../cmd/agriscan/main.go) (`newMux`)

---

## 3. การบังคับสิทธิ์ใน Runtime

1. **HTTP Middleware `Require(action)`**
   - อ่าน `Identity` จาก request context (`IdentityFromContext`) หากไม่มีถือเป็น `RoleGuest`
   - ใช้ `Resolve(role, action)` ตรวจสิทธิ์ก่อนส่งต่อ
     - Unauthenticated (`Guest`) → `401 Unauthorized` (`code: "MISSING_TOKEN"`)
     - Authenticated ที่ขาดสิทธิ์ → `403 Forbidden` (`code: "INSUFFICIENT_PERMISSION"`)
   - หากผ่านจะฝัง `DataScope` ลง context ตัวช่วย `ScopeFilterFromContext(ctx)` คืนขอบเขตระดับแถวเมื่อมีทั้ง identity และ scope คำขอ Guest ใช้สิทธิ์สาธารณะที่ผ่าน policy ได้โดยไม่มี `ScopeFilter`
   - `Identity.MustChangePassword` มาจาก `auth` และ [`auth.Middleware`](../auth/README.md) ใช้ปิด route นอก `/api/v1/auth/` ก่อนถึงการตรวจสิทธิ์
2. **การตรวจเจ้าของแถวด้วย `ScopeFilter.CanAccessOwner(recordedByID)`**
   - `lab_all_samples` → `true`
   - `own_samples` → `true` เฉพาะเมื่อ `recordedByID != nil && ActorID > 0 && *recordedByID == ActorID`
   - Scope อื่นหรือค่าว่าง → `false` (**fail-closed**)

`GET /api/v1/samples` และ `GET /api/v1/samples/{sample_id}` ใช้ `Require(ActionSampleViewList)` ทั้งสี่บทบาทที่มีสิทธิ์ดูตัวอย่างใช้ `lab_all_samples` ส่วน `PATCH` ใช้ขอบเขตของ `sample:edit` จึงคืน `403 SCOPE_FORBIDDEN` เมื่อผู้ช่วยวิจัยแก้ตัวอย่างของบัญชีอื่น [Samples](../samples/README.md)

Import ตรวจตัวตนก่อนอ่าน multipart แล้วเลือก action ตาม mode ใน service โดย `create` ใช้ `sample:import_create` ส่วน `update` และการเขียนทับรหัสซ้ำใช้ขอบเขตจาก `sample:import_results` Store ตรวจเจ้าของ sample ใน transaction ก่อนแก้ไข แถวที่อยู่นอกขอบเขตจะรายงาน `SCOPE_FORBIDDEN` ใน `failed_rows` [Ingestion](../ingestion/README.md)

`GET /api/v1/samples/export` ใช้ `Require(ActionSampleExportRecords)` และถ้าขอบเขตเป็น `own_samples` จะตรวจภายใน `REPEATABLE READ READ ONLY` transaction (คืน `403 SCOPE_FORBIDDEN` เมื่อระบุ `sample_ids` นอกขอบเขต) ส่วน `GET /api/v1/dashboard` และ `GET /api/v1/dashboard/weather` ใช้ `Require(ActionDashboardInternal)` ทั้งสามเส้นทางใช้ `lab_all_samples` และคงการกรองด้วย `recorded_by_id` ไว้สำหรับ `own_samples` [Export](../export/README.md) · [Dashboard](../dashboard/README.md) · [Weather](../weather/README.md)

```mermaid
flowchart TD
    REQ["Incoming Request + Action"] --> ID{"IdentityFromContext?"}
    ID -->|"No"| GUEST["role = RoleGuest"]
    ID -->|"Yes"| ACT["role = Identity.Role"]
    GUEST --> RES{"Resolve(role, action)"}
    ACT --> RES
    RES -->|"Denied & Unauthenticated"| E401["401 MISSING_TOKEN"]
    RES -->|"Denied & Authenticated"| E403["403 INSUFFICIENT_PERMISSION"]
    RES -->|"Allowed"| CTX["Inject DataScope -> next Handler"]
    CTX --> ROUTE{"Sample detail?"}
    ROUTE -->|"Yes"| OWN{"ScopeFilter.CanAccessOwner"}
    ROUTE -->|"Other actions"| NEXT["Service applies action scope"]
    OWN -->|"lab_all_samples / matching owner"| OK["Allow Record Access"]
    OWN -->|"Outside scope"| F403["Handler returns 403 SCOPE_FORBIDDEN"]
```

---

## 4. การทดสอบและการตรวจสอบ

รันจาก root ของ repo ชุดเทสตรวจตารางสิทธิ์ การส่ง scope ผ่าน context และสถานะ HTTP เมื่อคำขอขาดตัวตนหรือสิทธิ์

```bash
cd backend
go test -race -count=1 -coverprofile=coverage.out ./internal/rbac
go tool cover -func=coverage.out
golangci-lint run ./internal/rbac
```

Mutation test สำหรับเครื่องที่ติดตั้ง `gremlins`

```bash
gremlins unleash --timeout-coefficient=5 --workers=4 --threshold-efficacy=90 ./internal/rbac
```

