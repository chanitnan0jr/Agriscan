# `src/app` — Single App Shell & Theme Hook

ชั้น App Shell กลางชุดเดียวของแอป (`AppLayout`, `AppHeader`, `AppFooter`, `useTheme`) ใช้ร่วมกันทุกหน้าโดยไม่มี Header/Footer สองร่างและไม่สลับพฤติกรรมด้วย `if (pathname === '/')`

> **เอกสารอ้างอิง:** [Frontend README](../../README.md) · [Frontend AGENTS.md](../../AGENTS.md) · [Homepage Feature](../features/homepage/README.md) · [Auth Feature](../features/auth/README.md)

---

## 1. โครงสร้างไฟล์ (1:1 Test Pairing)

| ไฟล์ | ไฟล์เทสคู่กัน | หน้าที่หลัก |
|---|---|---|
| [`AppRoutes.tsx`](./AppRoutes.tsx) | [`AppRoutes.test.tsx`](./AppRoutes.test.tsx) | Route table (`React Router v8`, lazy) สำหรับ `/`, `/dashboard` (มี `dashboard:view_internal` → Internal, ไม่มี → Public), `/samples`, `/samples/detail`, `/samples/import`, `/samples/export` (สามที่อยู่ของรายการใช้ `SamplesPage` ตัวเดียวที่ไม่ remount และการเปิด/ปิด pop-up ไม่ย้าย focus ไปเนื้อหาหลัก), `/samples/new`, `/samples/edit`, `/account`, `/forgot-password`, `/reset-password`, `/users`, `/audit`, `/guide`, `/guide/api` และ `*` 404 (ที่อยู่คู่มือที่มี `#anchor` ให้หัวข้อนั้นรับ focus แทนเนื้อหาหลัก); ขณะ `must_change_password` ทุก route ยกเว้นสองหน้าของการลืมรหัสผ่านแสดงเฉพาะ `ForcedPasswordPage` (ไม่ mount หน้าอื่น จึงไม่มี request ที่ต้องมีสิทธิ์) เมื่อตั้งรหัสผ่านสำเร็จจะประกาศผลและย้าย focus ไปเนื้อหาหลักทุก route; เลื่อนไป `#hash` แบบ SPA |
| [`PageBoundary.tsx`](./PageBoundary.tsx) | [`PageBoundary.test.tsx`](./PageBoundary.test.tsx) | Error boundary ระดับหน้าอยู่ใน `AppLayout` เหนือ route (และอีกชั้นใน `App.tsx` ใต้ `LocaleProvider` ครอบส่วนที่เหลือทั้งหมด): หน้าโหลดไม่ได้หรือ throw ระหว่างวาดจะเหลือ header/menu/footer ไว้ และแสดง `.ws-state` พร้อมข้อความจาก `appCopy`, ปุ่มโหลดใหม่ทั้งหน้า (`window.location.reload()`) และลิงก์กลับหน้าแรก (ยกเว้นหน้าแรกและหน้าบังคับตั้งรหัสผ่าน); เมื่อ address เปลี่ยนจะล้างเฉพาะ error โดยไม่ remount หน้าที่ทำงานปกติ และตั้งชื่อแท็บตามข้อความผ่าน `usePageTitle` |
| [`GuideRoute.tsx`](./GuideRoute.tsx), [`guideLabels.ts`](./guideLabels.ts) | [`GuideRoute.test.tsx`](./GuideRoute.test.tsx), [`guideLabels.test.ts`](./guideLabels.test.ts) | ประกอบคู่มือกับชื่อปุ่มและขีดจำกัดจาก feature อื่น (lazy) |
| [`shell.ts`](./shell.ts) | [`shell.test.ts`](./shell.test.ts) | `ShellVariant` (`workspace` / `editorial`) และ `navItems` ที่ header, เมนูมือถือ, sidebar และ breadcrumb อ่านร่วมกัน (กรองตามสิทธิ์ด้วย `visibleNavItems`, รายการ `unlisted` เช่น `/account` มีแค่ breadcrumb, หาเมนูปัจจุบันจาก prefix ที่ยาวที่สุดด้วย `activeNavItem`) |
| [`AppLayout.tsx`](./AppLayout.tsx) | [`AppLayout.test.tsx`](./AppLayout.test.tsx) | โครงหลักของแอป: เลือก shell variant (palette `.ws-shell` + sidebar `WorkspaceRail` ที่จัดกลุ่มตาม `section`, ย่อ/ขยายได้และจำไว้ใน `localStorage` คีย์ `agriscan.sidebar-collapsed`, หน้านอกกลุ่มเช่น Guide กับ Public Home อยู่ท้าย), skip link (`#main-content`), แสดง `AppHeader` ทุกหน้า (รวม `/` ที่ซ้อนทับ hero), `<main ref={mainRef} tabIndex={-1}>` ที่ย้าย focus ตาม `focusKey`, `AppFooter`, เป็นเจ้าของ `<SignInDialog>`, ส่ง state ธีมให้หน้าลูก `notice` คือข้อความใน live region ที่อยู่ข้ามการสลับหน้าจอ และ `locked` ซ่อนเมนู/sidebar ระหว่างบังคับตั้งรหัสผ่าน |
| [`AppHeader.tsx`](./AppHeader.tsx) | [`AppHeader.test.tsx`](./AppHeader.test.tsx) | Header สอง variant: workspace (breadcrumb `Workspace / section / page`) และ editorial (ลิงก์ระดับบนจาก `navItems`), `MobileNav`, ปุ่มสลับภาษา, ปุ่มธีมแบบ ghost (แสดงไอคอนธีมปัจจุบัน), `DevAccountSwitcher` pill จาก `features/dev-accounts` (เฉพาะ dev) และโปรไฟล์ (avatar ตัวอักษรแรกเมื่อล็อกอิน / pill `ws-pill` "Sign in" เมื่อยังไม่ล็อกอิน) |
| [`AppFooter.tsx`](./AppFooter.tsx) | [`AppFooter.test.tsx`](./AppFooter.test.tsx) | Footer สองภาษา (TH/EN) โดย hoist `FOOTER_COLUMNS` และใช้ `<Link>` แบบ SPA เมื่ออยู่หน้าอื่น |
| [`useTheme.ts`](./useTheme.ts) | [`useTheme.test.tsx`](./useTheme.test.tsx) | อ่าน/บันทึกธีม (`agriscan-theme`) ลง `localStorage` แบบกัน exception, fallback ด้วย `prefers-color-scheme: dark` และสลับคลาส `.app-dark` บน `<html>` พร้อม cleanup ตอน unmount |

---

## 2. การไหลของสถานะใน App Shell

```mermaid
flowchart LR
    APP["App.tsx (LocaleProvider -> AuthProvider)"] --> LAY["AppLayout"]
    LAY --> HDR["AppHeader (navItems, MobileNav, Auth btn)"]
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

