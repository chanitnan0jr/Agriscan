# Tech Stack: Frontend (AgriScan Pro รุ่น Rewrite)

> **สถานะเอกสาร**: บันทึก Tech Stack ฝั่ง Frontend ฉบับกระชับสำหรับรุ่น MVP (22 พฤศจิกายน 2026)  
> **เอกสารที่เกี่ยวข้อง**: [บันทึกส่งต่อ](../agent.md) · [API Contract](../APIContract/README.md) · [User Stories](../UserStory/USER_STORIES.md) · [Permission Matrix](../PermissionMatrix/README.md#matrix)

---

## 0. สถานะจริงเทียบกับ Tech Stack ที่เลือก (ตรวจจาก `frontend/package.json` และโค้ด ณ `8929e77`)

ตารางหัวข้อ 1–4 คือการตัดสินใจของทีม ส่วนนี้บันทึกจุดที่โค้ดปัจจุบันต่างออกไป (ไม่ได้เปลี่ยนมติ) แถว Charts ถึง Tests ตรวจใหม่เมื่อ 26 ธันวาคม 2026 เลขเวอร์ชันเต็มดูใน [`package.json`](../../frontend/package.json)

| หัวข้อ | ที่ระบุในเอกสาร | ที่พบในโค้ด | สถานะ |
|---|---|---|---|
| UI primitives | shadcn/ui (`Dialog`, `Tabs`, `Sonner` ฯลฯ) | ไม่มี shadcn/radix/sonner ใน `package.json`; ใช้ `<dialog>` เอง กับ primitive ใน `src/shared/ui/` (`DateField`, `Disclosure`, `LanguageSwitch`, `ModalDialog`, `MultiChoice`, `SingleChoice`, `PageHeading`, `KpiCards`, `StatStrip` ฯลฯ) และ `lucide-react` | UNVERIFIED เจตนา: ยังไม่ได้นำ shadcn เข้ามา |
| Thailand Map | SVG GeoJSON ไม่พึ่ง tile server | `leaflet` (เรียกตรง ไม่ใช้ `react-leaflet`) ขอบเขตจังหวัดในเครื่อง ส่วนแผนที่ฐานโหลดจาก `tile.openstreetmap.org` (CSP อนุญาตใน `Caddyfile`) | ต่างจากเอกสาร |
| Charts | Recharts | `recharts` v3 และ `d3-force` (กราฟเครือข่าย co-contamination) | ตรงและมีเพิ่ม |
| Data fetching | TanStack Query v5 + fetch wrapper | `@tanstack/react-query`, `shared/api/client.ts` | ตรง |
| Zod | ตรวจ Snapshot | `zod` ใช้ใน `snapshotApi.ts` และ `dashboardApi.ts` | ตรง |
| Routing | React Router v7 library mode | `react-router` v8 ตาราง route ใน `app/AppRoutes.tsx` (lazy) | ต่างจากเอกสาร (มติ v7, โค้ด v8) |
| Tests | `bun test` | Vitest (`bun run test` = `vitest run --coverage`) + StrykerJS | ต่างจากหัวข้อ 1 |

### Routes ที่มีจริง (`src/app/AppRoutes.tsx`)

| Route | หน้า | สิทธิ์ | สถานะ |
|---|---|---|---|
| `/` | `HomePage` | public | `IMPLEMENTED` |
| `/dashboard` | `DashboardPage` (มี `dashboard:view_internal`) หรือ `PublicDashboardPage` | public / internal | `IMPLEMENTED` (Public: ฝั่งอ่าน; ตัวเผยแพร่ Snapshot ฝั่ง backend เป็น IMPLEMENTED ใน `internal/snapshot` + CLI `snapshot publish` — ยังไม่ได้ยืนยันข้อมูลบน production) |
| `/samples`, `/samples/detail` | `SamplesPage`, `SampleDetailPage` | `sample:view_list_detail` | `IMPLEMENTED` |
| `/samples/import` | `SamplesPage` + pop-up `ImportDialog` | `sample:view_list_detail` ที่ route; pop-up ต้องมี `sample:import_create` หรือ `sample:import_results` | `IMPLEMENTED` |
| `/samples/export` | `SamplesPage` + pop-up `SampleExportDialog` | `sample:view_list_detail` ที่ route; pop-up ต้องมี `sample:export_records` | `IMPLEMENTED` |
| `/samples/new` | `SampleNewPage` | `sample:create` | `IMPLEMENTED` |
| `/samples/edit` | `SampleEditPage` | `sample:edit` | `IMPLEMENTED` |
| `/account` | `AccountPage` | เข้าสู่ระบบ | `IMPLEMENTED` |
| `/forgot-password` | `ForgotPasswordPage` | public | `IMPLEMENTED` |
| `/reset-password` | `ResetPasswordPage` | public (ฟอร์มแสดงเมื่อมี `#token` จากลิงก์ในอีเมล) | `IMPLEMENTED` |
| `/users` | `UsersPage` | `user:manage` | `IMPLEMENTED` |
| `/audit` | `AuditPage` | `audit:view` | `IMPLEMENTED` |
| `/guide` | `GuidePage` | public | `IMPLEMENTED` |
| `/guide/api` | `ApiDocsPage` | เข้าสู่ระบบ | `IMPLEMENTED` |
| `*` | `NotFoundPage` | — | `IMPLEMENTED` |

ตัวสลับบัญชี dev (`features/dev-accounts`) แสดงเมื่อ `import.meta.env.DEV` และ `VITE_DEV_ACCOUNTS=true` เท่านั้น ไม่อยู่ใน production bundle [Workflow งานหลัก](../BusinessWorkflow/README.md)

---

## 1. Core Stack ที่ยืนยัน (`[ทีมยืนยัน]`)

| ชั้นงาน | เทคโนโลยี | บทบาทและเหตุผล |
|---|---|---|
| **UI Library** | **React 19** | ต่อยอดจากฐานความรู้ของทีมในระบบเดิม (อัปเกรดจาก React 18) |
| **Language** | **TypeScript (strict mode)** | คุม type safety ตลอด API DTO, ตัวกรอง และพจนานุกรมภาษา TH/EN |
| **Runtime & Package Manager** | **Bun** (`bun install`, `bun run`; ทดสอบด้วย Vitest ดู §0) | ติดตั้งแพ็กเกจเร็ว ใช้ lockfile เดียว (`bun.lock`) และรัน script/test ได้ไว |
| **Bundler & Dev Server** | **Vite** (รันผ่าน `bunx --bun vite`) | ใช้ Vite สำหรับ React HMR, `@tailwindcss/vite`, code-splitting กราฟ/แผนที่ และสร้าง static build (`dist/`) |
| **Styling** | **Tailwind CSS v4** (`@tailwindcss/vite`) | CSS-first configuration ไม่ต้องมี `postcss.config.js` / `autoprefixer` |

---

## 2. ชุดไลบรารีระดับ MVP (Zero Bloat)

| หมวด | แพ็กเกจที่เลือก | เหตุผลที่ผูกกับความต้องการ MVP |
|---|---|---|
| **UI Primitives** | **shadcn/ui** + **Lucide React** | คัดลอกเฉพาะ component ที่ใช้จริง (`Button`, `Dialog`, `AlertDialog` สำหรับถาม Overwrite/Skip, `Table`, `Select`, `Input`, `Badge`, `Tabs`, `Sonner`) |
| **Data Fetching & Cache** | **TanStack Query v5** + **Typed `fetch` wrapper (~30 บรรทัด)** | แคชผล Dashboard ตามตัวกรอง + ยิง NASA POWER ขนาน + invalidate หลัง Import (ไม่ต้องมี OpenAPI codegen pipeline สำหรับ ~12 API calls) |
| **Schema Validation** | **Zod** | ตรวจ schema และ SHA-256 checksum ของ Public Dashboard Snapshot (`US-DASH-04`) |
| **Sample Table** | **Plain shadcn `<table>`** | ตาราง Sample เป็น server-paginated read-only 1 หน้า ไม่ต้องลง `@tanstack/react-table` |
| **Charts** | **Recharts** | ต่อยอดกราฟสรุปและกราฟสภาพอากาศ NASA POWER (`T2M`, `RH2M`, `PRECTOTCORR`, `TS`) จากระบบเดิมได้ทันที |
| **Routing** | **React Router v7** *(Library mode)* | ทีมคุ้นอยู่แล้วจากระบบเดิม |
| **Thailand Map** | **SVG Thailand Map (GeoJSON)** | เบา โหลดเร็ว ไม่พึ่ง external map tile server โดยเฉพาะบน Public Dashboard |
| **i18n (TH/EN)** | **Typed TS Dictionary** (`Record<'th' \| 'en', Messages>`) | คอมไพเลอร์ตรวจ key ครบทั้ง TH/EN โดยไม่ต้องลงไลบรารี i18n เพิ่ม |

---

## 3. สิ่งที่ตัดออกจาก Frontend ระบบเดิม

อ้างอิงจาก [frontend/package.json](../../frontend/package.json):
1. **ตัด `exceljs` และ `papaparse`** → ย้ายการอ่านไฟล์ CSV/XLSX (Import) และการสร้างไฟล์ Export (CSV UTF-8 BOM / XLSX พร้อม `"<LOD"` และตรวจสิทธิ์) ไปทำฝั่ง **Go Backend** ที่เดียว
2. **ตัด `axios`** → ใช้ native `fetch` wrapper ที่แนบ Bearer token และจัดการ refresh cookie ได้ตรงไปตรงมา
3. **ตัดไลบรารีส่วนเกินจาก boilerplate เดิม:** `lovable-tagger`, `framer-motion`, `vaul`, `embla-carousel-react`, `cmdk`, `input-otp`, `react-resizable-panels` และ `@radix-ui/*` กว่า 20 ตัวที่ไม่ได้ใช้ใน MVP
4. **ไม่ขึ้นโครงหน้านอก MVP:** `/prediction`, หน้าประชาสัมพันธ์ CoE-GFS, CMS แก้ไขหน้าแรก (`US-HOME-03`), Threshold Simulation (`US-DASH-03`) และการ์ดเกณฑ์ EU Safety Threshold (Q5)

---

## 4. สถาปัตยกรรม Frontend สำหรับ MVP

```text
frontend/src/
├── app/                 # Single App Shell (AppLayout, AppHeader, AppFooter, useTheme) และ Router (เมื่อขยาย)
├── features/
│   ├── auth/            # AuthProvider (memory-only + can(action)), SignInDialog, auth.ts
│   ├── homepage/        # US-HOME-01..02 (หน้าแรก TH/EN, Hero, Highlights, Stories, PartnerNetwork)
│   ├── samples/         # US-IMP-01..03 (Preview -> Overwrite/Skip -> Commit), US-EXP-01..02 (Table + Export)
│   ├── dashboard/       # US-DASH-01..02 (Internal + Filter + NASA POWER), US-DASH-04 (Public Snapshot)
│   └── dev-accounts/    # ตัวสลับบัญชี dev (เฉพาะ import.meta.env.DEV ไม่อยู่ใน production bundle)
└── shared/
    ├── api/             # client.ts (typed fetch wrapper + RFC 9457 ApiError + isRecord)
    ├── assets/          # สินทรัพย์ภาพร่วมหลายชั้น (เช่น thammasat-emblem.webp)
    ├── i18n/            # Typed TH/EN dictionary (appCopy) + LocaleProvider + useLocale()
    └── ui/              # Pure UI primitives (LanguageSwitch, Disclosure และ shadcn/ui เมื่อใช้งานจริง)
```

### กติกาหลักที่ต้องยึด
- **Permission-Driven UI (`US-HOME-02`, `US-EXP-02`):** อ่านรายการ `permissions[]` จาก Auth session (`/api/v1/auth/login`, `/api/v1/auth/refresh` หรือ `/api/v1/auth/me`) แล้วใช้ `can(...)` คุมปุ่มและทางลัดทุกจุด (ไม่เดาสิทธิ์จากชื่อ Role)
- **Routing (`US-HOME-01..02`, `US-DASH-04`):** `/` เปิดสาธารณะ, `/dashboard` โหลด Public Snapshot JSON (Zod + SHA-256) สำหรับ `Guest` และโหลด Internal API สำหรับผู้มีสิทธิ์, `/samples` แจ้งให้เข้าสู่ระบบหรือปฏิเสธสิทธิ์ชัดเจนไม่เด้งกลับ `/` เงียบ ๆ, และคงบริบทหน้าเดิมหลังเข้าสู่ระบบ
- **Dashboard 0-Result Safety (`US-DASH-02`):** คงแถบตัวกรองไว้เสมอแม้ผลลัพธ์เป็น `0` รายการ
- **Dashboard Risk-Level Catalog (กติกาเดียว, `features/dashboard/riskSummary.ts`):** แผนที่ Legend อันดับจังหวัด และ pill สรุปใช้ `riskLevel()` เดียวกัน — `none` = 0% พอดี (เทา), `low` < 25, `medium` >= 25, `high` >= 50, `critical` >= 75; `MIN_GROUP_SIZE = 5` ใช้ทั้งสองหน้า หน้าสาธารณะทำให้กลุ่มที่เล็กกว่านี้จางลงบนแผนที่ (พร้อม `n<5` ใน tooltip และคำอธิบายสี) และในตารางอัตรา ซึ่งเรียงกลุ่มเหล่านี้ไว้ท้ายตาราง ส่วน Dashboard ภายในแสดงจางพร้อมป้าย `n<5` และไม่นับใน top-3 hotspot ประโยค "highest detection rate" และ KPI "Highest-risk commodity" (ไม่มีกลุ่มที่ผ่านเกณฑ์ → `—` / "Not enough samples")
- **Dashboard Multi-select Filters:** `region`, `province`, `sub_type` เป็น query param ซ้ำได้ (OR ในฟิลด์เดียวกัน, AND ข้ามฟิลด์; trim, ตัดค่าว่างและซ้ำ, เรียงลำดับคงที่) การคลิกจังหวัดบนแผนที่สลับค่าใน `province` โดยไม่ล้าง `region`
- **Import Overwrite/Skip** โหมด `create` เก็บไฟล์เดิม, `preview_token` และรายการ `duplicate_sample_ids` จาก Preview ให้ผู้ใช้เห็นรหัสก่อนเลือก แล้วส่งรายการนั้นเป็น `confirmed_duplicate_ids` พร้อม `duplicate_policy` ตอน Commit หากเปลี่ยนไฟล์ให้ Preview ใหม่ แสดง `DUPLICATE_REQUIRES_CONFIRMATION` ข้างแถวที่เพิ่งชน หลังยืนยัน หน้าเว็บถามสถานะงานจนจบ ผู้ใช้ออกจากหน้าได้ และเปิดผลย้อนหลังจากรายการนำเข้าล่าสุด [สัญญา Import](../APIContract/README.md#import-confirmation)
- **ผลตรวจและ Snapshot** แสดงผลรายสารจาก decimal string ของ API และใช้ `is_below_lod` แสดง `<LOD` หน้าสาธารณะแสดงทุกกลุ่มพร้อมจำนวนตัวอย่าง ไฟล์ที่ไม่มีตัวอย่างแสดงศูนย์ ส่วน `—` ใช้กับค่าที่ไม่มีอยู่ เช่น ช่อง heatmap ที่ไม่มีตัวอย่าง ตั้ง `VITE_SNAPSHOT_URL` เป็นค่า `SnapshotUrl` แล้วเผยแพร่ snapshot ครั้งแรก [ลำดับการเผยแพร่](./Infrastructure.md#snapshot-cutover)
- **Export UX (`US-EXP-01..02`):** ปุ่ม Bulk Export / Filter Export ยิง `GET /api/v1/samples/export` ตรง (ปิดปุ่มหรือแจ้งเตือนเมื่อผลกรองเป็น `0` รายการ)

---

## 5. Build, Testing และ CI/CD (Bun)

| ขั้นตอน | คำสั่ง | หมายเหตุ |
|---|---|---|
| ติดตั้งแพ็กเกจ | `bun install --frozen-lockfile` | ล็อกเวอร์ชันจาก `bun.lock` |
| Dev / Build | `bun run dev` · `bun run build` (`bunx --bun vite`) | `dev` เปิด dev server ส่วน `build` สร้าง Static SPA ใน `dist/` |
| Type Check & Lint | `bun run typecheck` · `bun run lint` | `tsc --noEmit` (TypeScript 7 strict) + Oxlint (`--deny-warnings`, `correctness`/`perf`/`jsx-a11y`) |
| Unit & Coverage | `bun run test` | Vitest + Testing Library + v8 coverage (**100.0%** Stmts/Branch/Funcs/Lines รายไฟล์แบบ 1:1) |
| Mutation Testing | `bun run test:mutation` | StrykerJS (`>= 90%` mutation score gate) |
