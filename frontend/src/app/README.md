# `src/app` — Single App Shell & Theme Hook

ชั้น App Shell กลางชุดเดียวของแอป (`AppLayout`, `AppHeader`, `AppFooter`, `useTheme`) ใช้ร่วมกันทุกหน้าโดยไม่มี Header/Footer สองร่างและไม่สลับพฤติกรรมด้วย `if (pathname === '/')`

> **เอกสารอ้างอิง:** [Frontend README](../../README.md) · [Frontend AGENTS.md](../../AGENTS.md) · [Homepage Feature](../features/homepage/README.md) · [Auth Feature](../features/auth/README.md)

---

## 1. โครงสร้างไฟล์ (1:1 Test Pairing)

| ไฟล์ | ไฟล์เทสคู่กัน | หน้าที่หลัก |
|---|---|---|
| [`AppRoutes.tsx`](./AppRoutes.tsx) | [`AppRoutes.test.tsx`](./AppRoutes.test.tsx) | Route table (`React Router v7`, lazy) สำหรับ `/`, `/dashboard` (มี `dashboard:view_internal` → Internal, ไม่มี → Public), `/samples`, `/samples/detail`, `/samples/import`, `/samples/export` และ `*` 404 พร้อมรีเซ็ต `heroVisible` และเลื่อนไป `#hash` แบบ SPA |
| [`shell.ts`](./shell.ts) | [`shell.test.ts`](./shell.test.ts) | `SHELL_VARIANT` (`workspace` / `editorial`) และ `navItems` ที่ header, เมนูมือถือ, rail และ breadcrumb อ่านร่วมกัน (กรองตามสิทธิ์ด้วย `visibleNavItems`, หาเมนูปัจจุบันจาก prefix ที่ยาวที่สุดด้วย `activeNavItem`) |
| [`AppLayout.tsx`](./AppLayout.tsx) | [`AppLayout.test.tsx`](./AppLayout.test.tsx) | โครงหลักของแอป: เลือก shell variant (palette `.ws-shell` + `WorkspaceRail`), skip link (`#main-content`), ซ่อน/แสดง `AppHeader`, `<main ref={mainRef} tabIndex={-1}>` ที่ย้าย focus ตาม `focusKey`, `AppFooter` และเป็นเจ้าของ `<SignInDialog>` |
| [`AppHeader.tsx`](./AppHeader.tsx) | [`AppHeader.test.tsx`](./AppHeader.test.tsx) | Header สอง variant: workspace (breadcrumb `Workspace / section / page`) และ editorial (ลิงก์ระดับบนจาก `navItems`), `MobileNav`, ปุ่มสลับภาษา, ปุ่มธีมแบบ ghost (แสดงไอคอนธีมปัจจุบัน), `DevAccountSwitcher` pill จาก `features/dev-accounts` (เฉพาะ dev) และโปรไฟล์ (avatar ตัวอักษรแรกเมื่อล็อกอิน / pill `ws-pill` "Sign in" เมื่อยังไม่ล็อกอิน) |
| [`AppFooter.tsx`](./AppFooter.tsx) | [`AppFooter.test.tsx`](./AppFooter.test.tsx) | Footer สองภาษา (TH/EN) โดย hoist `FOOTER_COLUMNS` และใช้ `<Link>` แบบ SPA เมื่ออยู่หน้าอื่น |
| [`useTheme.ts`](./useTheme.ts) | [`useTheme.test.tsx`](./useTheme.test.tsx) | อ่าน/บันทึกธีม (`agriscan-theme`) ลง `localStorage` แบบกัน exception, fallback ด้วย `prefers-color-scheme: dark` และสลับคลาส `.app-dark` บน `<html>` พร้อม cleanup ตอน unmount |

---

## 2. การไหลของสถานะใน App Shell

```mermaid
flowchart LR
    APP["App.tsx (LocaleProvider -> AuthProvider)"] --> LAY["AppLayout (headerHidden)"]
    LAY --> HDR["AppHeader (NAV_LINKS, MobileNav, Auth btn)"]
    LAY --> MAIN["main#main-content (children)"]
    LAY --> FTR["AppFooter (FOOTER_COLUMNS)"]
    LAY --> DLG["SignInDialog (dialog ref)"]
    HDR -->|"onOpenSignIn"| DLG
    HDR -->|"onToggleDark"| THM["useTheme (.app-dark + localStorage)"]
```

---

## 3. การทดสอบและการตรวจสอบ

```bash
cd frontend
bun run test -- src/app
bun run lint
```

