# AgriScan Pro — Frontend (`frontend/`)

ส่วนหน้า **AgriScan Pro (Rewrite MVP)** พัฒนาด้วย **React 19 + React Router 8 + TypeScript (strict) + Vite + Tailwind CSS + Bun** พร้อม static hosting และ reverse proxy ผ่าน **Caddy** (เวอร์ชันที่ใช้จริงดู [`package.json`](./package.json) และ [`Dockerfile`](./Dockerfile))

> **เอกสารอ้างอิง:** [Frontend AGENTS.md](./AGENTS.md) · [Frontend Tech Stack](../doc/TechStack/Frontend.md) · [API Contract](../doc/APIContract/README.md) · [Homepage User Stories](../doc/UserStory/Homepage.md)

---

## 1. สถาปัตยกรรมและเอกสารรายโมดูล (`app → features → shared`)

```mermaid
flowchart LR
    MAIN["main.tsx -> App.tsx (BrowserRouter)"] --> APP["src/app/ (AppRoutes, AppLayout, AppHeader, AppFooter, useTheme)"]
    APP --> AUTH["src/features/auth/ (AuthProvider, SignInDialog, AuthGate, auth.ts)"]
    APP --> ACCOUNT["src/features/account/ (AccountPage, ForgotPasswordPage, ResetPasswordPage, ForcedPasswordPage)"]
    APP --> USERS["src/features/users/ (UsersPage)"]
    APP --> AUDIT["src/features/audit/ (AuditPage)"]
    APP --> GUIDE["src/features/guide/ (GuidePage, ApiDocsPage)"]
    GUIDE --> SHARED
    ACCOUNT --> SHARED
    AUDIT --> SHARED
    USERS --> SHARED
    APP --> HOME["src/features/homepage/ (HomePage, Hero, Highlights, Stories, PartnerNetwork)"]
    APP --> SAMPLES["src/features/samples/ (SamplesBoundary, SamplesPage, SampleDetailPage, Filters)"]
    APP --> DASH["src/features/dashboard/ (DashboardPage, PublicDashboardPage, snapshotApi, riskSummary)"]
    APP --> DEVACC["src/features/dev-accounts/ (DevAccountSwitcher, devAccounts — dev only)"]
    AUTH --> SHARED["src/shared/ (api/client, i18n, ui, assets)"]
    HOME --> SHARED
    SAMPLES --> SHARED
    DASH --> SHARED
    DEVACC --> SHARED
    APP --> SHARED
```

| ชั้น / โมดูล | เอกสาร | หน้าที่หลัก |
|---|---|---|
| **App Shell & Router** | [`src/app/README.md`](./src/app/README.md) | `AppRoutes` (React Router 8), `AppLayout` (`mainRef` focus), `AppHeader`/`AppFooter` (SPA `<Link>`), `useTheme` (`.app-dark`) |
| **Auth Feature** | [`src/features/auth/README.md`](./src/features/auth/README.md) | Memory-only `AuthProvider` (Strict Mode safe refresh + `forgetSession` + `O(1)` `can()`), `parseAuthSession` และ `SignInDialog` |
| **Account Feature** | [`src/features/account/README.md`](./src/features/account/README.md) | `/account` (โปรไฟล์, รหัสผ่าน, สถานะ Google, ภาษา/ธีม), `/forgot-password`, `/reset-password` และหน้าบังคับตั้งรหัสผ่านเอง |
| **Users Feature** | [`src/features/users/README.md`](./src/features/users/README.md) | `/users` สำหรับ `user:manage`: ค้นหา/กรอง, สร้าง, แก้ไข, รีเซ็ตรหัสผ่าน, ปิด/เปิดใช้งาน, ลบ |
| **Audit Feature** | [`src/features/audit/README.md`](./src/features/audit/README.md) | `/audit` สำหรับ `audit:view`: ประวัติการใช้งาน ตัวกรองใน URL, โหลดรายการเก่ากว่า และการเปลี่ยนแปลงค่าเดิม/ค่าใหม่ |
| **Guide Feature** | [`src/features/guide/README.md`](./src/features/guide/README.md) | `/guide` คู่มือผู้ใช้ (ทุกคน) และ `/guide/api` เอกสาร API จาก OpenAPI (ผู้ที่เข้าสู่ระบบ) |
| **Homepage Feature** | [`src/features/homepage/README.md`](./src/features/homepage/README.md) | หน้าแรกสาธารณะ TH/EN ครบ 5 ส่วน, `HomePage.css` แยกจาก global CSS, 20 ประเทศพันธมิตรพร้อมแผนที่ OpenStreetMap และภาพ `.webp` |
| **Samples Feature** | [`src/features/samples/README.md`](./src/features/samples/README.md) | `/samples`, `/samples/detail`, `/samples/import` (Preview → ถามซ้ำ → Commit), `/samples/export` (CSV/XLSX), `/samples/new`, `/samples/edit` ด้วย TanStack Query v5, `SamplesBoundary`, ตัวกรอง URL-synced, exact decimal & `<LOD` |
| **Dashboard Feature** | [`src/features/dashboard/README.md`](./src/features/dashboard/README.md) | `/dashboard`: `dashboard:view_internal` → Internal (ตัวกรองหลายค่า, แผนที่ Leaflet, Recharts, NASA POWER) ไม่มีสิทธิ์ → Public Snapshot v2 (อ่าน `VITE_SNAPSHOT_URL`) |
| **Dev Accounts (dev only)** | [`src/features/dev-accounts/README.md`](./src/features/dev-accounts/README.md) | `DevAccountSwitcher` pill `View as …` สลับ Guest/Admin/Researcher A/B ผ่าน props `currentEmail`/`login`/`logout` จาก `AppHeader` แสดงเฉพาะ `import.meta.env.DEV` ร่วมกับ `VITE_DEV_ACCOUNTS=true` ใน `.env` ที่ root และไม่หลุดลง `dist/` |
| **Shared Layer** | [`src/shared/README.md`](./src/shared/README.md) | `apiRequest` + RFC 9457 `ApiError`, `LocaleProvider` / `appCopy`, `LanguageSwitch` และ `thammasat-emblem.webp` |

- **Global CSS ([`src/index.css`](./src/index.css)):** เก็บเฉพาะ `@theme`, `:focus-visible`, smooth scroll และ `.app-dark` (ไม่มี CSS เฉพาะ feature ปะปน)
- **หน้าว่างเมื่อสคริปต์ไม่โหลด:** [`index.html`](./index.html) ใส่ข้อความไทยและอังกฤษพร้อมลิงก์โหลดหน้าเดิมอีกครั้งไว้ใน `#root`; [`public/boot-fallback.css`](./public/boot-fallback.css) ซ่อนข้อความนั้นไว้สองสามวินาทีด้วย CSS อย่างเดียว React แทนที่เมื่อเริ่มทำงาน และถ้าไฟล์ CSS นั้นไม่โหลด ข้อความยังอ่านได้
- **สถานะงาน MVP:** `/dashboard` Internal, `/samples/import` และ `/samples/export` มี UI แล้ว (`IMPLEMENTED`) ส่วน Public Dashboard อ่าน Snapshot v2 ที่เผยแพร่ด้วย `agriscan snapshot publish` (โค้ดพร้อม ยังไม่ยืนยันการ deploy) และ `.env.example` ไม่กำหนด `VITE_SNAPSHOT_URL` ([สถานะ Story](../doc/UserStory/USER_STORIES.md#implementation-status))
- **Routes** (`src/app/AppRoutes.tsx`): `/`, `/dashboard`, `/samples`, `/samples/detail`, `/samples/import`, `/samples/export` (สองที่อยู่หลังเป็น pop-up บนหน้า Samples), `/samples/new`, `/samples/edit`, `/account`, `/forgot-password`, `/reset-password`, `/users`, `/audit`, `/guide`, `/guide/api`, `*` (404)

---

## 2. Tech Stack & Runtime Versions

เลขเวอร์ชันเต็มดูใน [`package.json`](./package.json) และ [`Dockerfile`](./Dockerfile) ตารางนี้บอกเฉพาะรุ่นหลักที่ต้องรู้ก่อนเปิดเอกสารของไลบรารี:

| รายการ | เครื่องมือ |
|---|---|
| Package Manager / Runner | Bun |
| UI Framework & Routing | React `19`, React Router `8`, TanStack Query `5`, Recharts `3` |
| Language & Linter | TypeScript (strict + `noUncheckedIndexedAccess` + `exactOptionalPropertyTypes`), Oxlint (`--deny-warnings`, `correctness: error`, `perf: error`, `jsx-a11y`) |
| Testing & Mutation | Vitest (**100.0%** per-file v8 coverage), Testing Library (`@testing-library/react`, `user-event`), StrykerJS (gate `>= 90%`) |
| Bundler & Styling | Vite (`@vitejs/plugin-react`), Tailwind CSS `4` (`@tailwindcss/vite`) |
| Container Web Server (Local) | Caddy ([`Caddyfile`](./Caddyfile)) |

---

## 3. คำสั่งพัฒนาและตรวจสอบคุณภาพ

```bash
export PATH="$HOME/.bun/bin:$PATH"
cd frontend
bun install --frozen-lockfile
```

| คำสั่ง | สคริปต์เบื้องหลัง | หน้าที่ / เกณฑ์ผ่าน |
|---|---|---|
| `bun run dev` | `bunx --bun vite` | เปิด Vite dev server (HMR) proxy `/api` และ `/health` ไป `http://127.0.0.1:8082` (ปรับผ่าน `VITE_API_PROXY_TARGET` ใน [`vite.config.ts`](./vite.config.ts); ค่าเริ่มต้นใน config และ [`.env.example`](../.env.example) คือ `8082`) ตัวสลับบัญชี dev ต้องมี `VITE_DEV_ACCOUNTS=true` และทำงานเฉพาะ dev server หลัง Quick Start พอร์ต `5173` ถูก container `frontend` ใช้อยู่ ให้ทำตาม [ขั้นที่ 5 ของ Quick Start](../README.md#frontend-dev-server) |
| `bun run typecheck` | `tsc --noEmit` | ตรวจชนิดข้อมูล TypeScript strict (`0 errors`) |
| `bun run lint` | `oxlint --deny-warnings` | ตรวจ lint ตาม [`.oxlintrc.json`](./.oxlintrc.json) (`correctness`/`perf` เป็น error + plugin `jsx-a11y`) (`0 errors, 0 warnings`) |
| `bun run test` | `vitest run --coverage` | รัน 1:1 unit/component tests ทั้งหมดใน `src/` (**100.0%** Stmts/Branch/Funcs/Lines รายไฟล์) |
| `bun run test:mutation` | `stryker run` | รัน mutation testing ด้วย [`stryker.config.mjs`](./stryker.config.mjs) (gate `>= 90%`, ปิด TS checker เพราะ TS 7 native ไม่มี JS API `parseConfigFileTextToJson` โดยแยกตรวจผ่าน `typecheck`) |
| `bun run build` | `tsc --noEmit && bunx --bun vite build` | ตรวจ typecheck และ build static assets ลง `dist/` |
| `bun run preview` | `bunx --bun vite preview` | พรีวิวผล `dist/` ในเครื่อง |

---

## 4. Container, Security Headers & Reverse Proxy (`Dockerfile` & `Caddyfile`)

- **Local 3-Container Compose ([`docker-compose.yml`](../docker-compose.yml)):**
  - เปิดพอร์ต `127.0.0.1:${FRONTEND_PORT:-5173}:8080` (ค่าตัวอย่างใน [`.env.example`](../.env.example))
  - [`Caddyfile`](./Caddyfile) แยก route เป็น 3 บล็อกชัดเจนพร้อมแชร์ `(security_headers)` (`nosniff`, `DENY`, `no-referrer`, `Permissions-Policy`, `CSP` ที่อนุญาต `frame-src https://www.openstreetmap.org` และ `img-src` จาก `https://tile.openstreetmap.org`):
    1. `@api path /api/* /health` → `reverse_proxy api:8080`
    2. `handle /assets/*` → `Cache-Control "public, max-age=31536000, immutable"` + `file_server` (ไม่มี `try_files` เพื่อป้องกัน chunk เก่าคืน `index.html` `200 OK`)
    3. `handle` (SPA fallback) → `Cache-Control "no-cache"` + `try_files {path} /index.html` + `file_server`
  - Hardened runtime: non-root `uid 10001` (`app`), `no-new-privileges:true`, `cap_drop: [ALL]` (strip `cap_net_bind_service` ใน [`Dockerfile`](./Dockerfile)), `read_only: true`, `mem_limit: 128m`
- **ตรวจ compiled Caddy config หลังแก้ไข `Caddyfile`:**
  ```bash
  docker run --rm -i "$(sed -n 's/^FROM \(caddy:.*\) AS runtime$/\1/p' frontend/Dockerfile)" caddy adapt --adapter caddyfile --config /dev/stdin --pretty < frontend/Caddyfile
  ```
- **Production Deployment:** Build static assets ไปยัง S3 + CloudFront (OAC) โดยไม่ต้องรัน container frontend บน EC2

---

## 5. เอกสารที่เกี่ยวข้อง

- [Root README](../README.md) · [Frontend AGENTS.md](./AGENTS.md) · [Frontend Tech Stack](../doc/TechStack/Frontend.md) · [API Contract](../doc/APIContract/README.md)
