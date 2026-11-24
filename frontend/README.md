# AgriScan Pro — Frontend (`frontend/`)

ส่วนหน้า **AgriScan Pro (Rewrite MVP)** ใช้ **React 19 + TypeScript strict + Vite + Tailwind CSS v4 + Bun** พร้อม static hosting และ reverse proxy ผ่าน **Caddy**

หน้า `/` ใช้ดีไซน์ Homepage จาก AgriScan Legacy ครอบด้วย App Shell กลาง (`AppLayout`, `AppHeader`, `AppFooter`) เริ่มจาก Hero ซ้อนการ์ดบนภาพ ตามด้วย Highlights และแถบตัวเลข ข่าว โครงการ พันธมิตร และ About [App Layout](./src/app/AppLayout.tsx) · [หน้าแรก](./src/features/homepage/HomePage.tsx) · [กติกาการวางไฟล์ Frontend](./AGENTS.md)

เมนูพาไปยังส่วนต่าง ๆ ของหน้าแรก ตัวเลข ข่าว และโครงการมาจากข้อมูลตั้งต้นของ Legacy ส่วนพันธมิตรเปิดแผนที่แบบฝังและลิงก์ตำแหน่งสถาบันได้ [Highlights](./src/features/homepage/Highlights.tsx) · [ข่าวและโครงการ](./src/features/homepage/Stories.tsx) · [เครือข่ายพันธมิตร](./src/features/homepage/PartnerNetwork.tsx)

---

## 1. Tech Stack & Runtime Versions

อ้างอิงจาก [`package.json`](./package.json) และ [`Dockerfile`](./Dockerfile):

| รายการ | เวอร์ชัน / เครื่องมือ |
|---|---|
| Package Manager / Runner | Bun `1.4` (`oven/bun:1.4-slim`) |
| UI Framework | React `^19.3.1`, React DOM `^19.3.1` |
| Language & Linter | TypeScript `~7.0.2`, Oxlint `^1.90.0` (`--deny-warnings`, `perf` + `jsx-a11y`) |
| Testing & Mutation | Vitest `^5.1.1` (100% v8 coverage per file), Testing Library, StrykerJS `^10.1.1` (≥ 90%) |
| Bundler & Styling | Vite `^8.3.6` (`@vitejs/plugin-react`), Tailwind CSS `^4.3.5` (`@tailwindcss/vite`) |
| Container Web Server (Local) | Caddy `2.10.0-alpine` ([`Caddyfile`](./Caddyfile)) |

---

## 2. คำสั่งพัฒนาและตรวจสอบคุณภาพ

```bash
cd frontend
bun install --frozen-lockfile
```

| คำสั่ง | สคริปต์เบื้องหลัง | หน้าที่ |
|---|---|---|
| `bun run dev` | `bunx --bun vite` | เปิด Vite dev server (HMR) สำหรับพัฒนา |
| `bun run typecheck` | `tsc --noEmit` | ตรวจชนิดข้อมูล TypeScript แบบ strict โดยไม่สร้างไฟล์ output |
| `bun run lint` | `oxlint --deny-warnings` | ตรวจ lint ด้วย Oxlint (0 errors, 0 warnings) |
| `bun run test` | `vitest run --coverage` | รัน unit/component tests พร้อมตรวจ coverage 100.0% รายไฟล์ |
| `bun run test:mutation` | `stryker run` | รัน mutation testing ด้วย StrykerJS (gate ≥ 90%) |
| `bun run build` | `tsc --noEmit && bunx --bun vite build` | ตรวจ typecheck และ build ไฟล์ static ลง `dist/` |
| `bun run preview` | `bunx --bun vite preview` | พรีวิวผล `dist/` ในเครื่อง |

Vite ส่งคำขอ `/api` และ `/health` ไปที่ `http://127.0.0.1:8082` โดยค่าเริ่มต้น กำหนด `VITE_API_PROXY_TARGET` เพื่อเปลี่ยนปลายทางสำหรับการพัฒนา [Vite config](./vite.config.ts)

---

## 3. Container & Reverse Proxy (`Dockerfile` & `Caddyfile`)

- **Local 3-Container Compose ([`docker-compose.yml`](../docker-compose.yml)):**
  - เปิดพอร์ต `127.0.0.1:${FRONTEND_PORT:-5173}:8080` (ค่าตัวอย่างใน [`.env.example`](../.env.example))
  - [`Caddyfile`](./Caddyfile) ส่งต่อ `/api/*` และ `/health` ไปยัง service `api:8080` ส่วน route อื่นใช้ `try_files {path} /index.html` สำหรับ SPA
  - Hardened runtime: non-root `uid 10001` (`app`), `no-new-privileges:true`, `cap_drop: [ALL]` (strip `cap_net_bind_service` ใน [`Dockerfile`](./Dockerfile)), `read_only: true`, `mem_limit: 128m`
- **Production Deployment:** Build static assets ไปยัง S3 + CloudFront (OAC) โดยไม่ต้องรัน container frontend บน EC2

---

## 4. เอกสารที่เกี่ยวข้อง

- [Root README](../README.md) · [Frontend Tech Stack](../doc/TechStack/Frontend.md) · [API Contract](../doc/APIContract/README.md)
