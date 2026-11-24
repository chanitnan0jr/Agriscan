# `src/app` — Single App Shell & Theme Hook

ชั้น App Shell กลางชุดเดียวของแอป (`AppLayout`, `AppHeader`, `AppFooter`, `useTheme`) ใช้ร่วมกันทุกหน้าโดยไม่มี Header/Footer สองร่างและไม่สลับพฤติกรรมด้วย `if (pathname === '/')`

> **เอกสารอ้างอิง:** [Frontend README](../../README.md) · [Frontend AGENTS.md](../../AGENTS.md) · [Homepage Feature](../features/homepage/README.md) · [Auth Feature](../features/auth/README.md)

---

## 1. โครงสร้างไฟล์ (1:1 Test Pairing)

| ไฟล์ | ไฟล์เทสคู่กัน | หน้าที่หลัก |
|---|---|---|
| [`AppLayout.tsx`](./AppLayout.tsx) | [`AppLayout.test.tsx`](./AppLayout.test.tsx) | โครงหลักของแอป: skip link (`#main-content`), ซ่อน/แสดง `AppHeader` ตาม `headerHidden`, `<main tabIndex={-1}>`, `AppFooter` และเป็นเจ้าของ `<SignInDialog>` ผ่าน `useRef<HTMLDialogElement>` |
| [`AppHeader.tsx`](./AppHeader.tsx) | [`AppHeader.test.tsx`](./AppHeader.test.tsx) | Navigation bar หลัก (`NAV_LINKS` เป็น Single Source of Truth + `VALID_HASHES` derive จากตารางเดียว), sync `hashchange` พร้อม cleanup, `MobileNav` ที่มี `aria-current="page"` เทียบเท่าเดสก์ท็อป, ปุ่มสลับภาษา/ธีม และปุ่ม Auth ที่ล็อก `disabled` + `aria-busy` ระหว่าง `initializing` |
| [`AppFooter.tsx`](./AppFooter.tsx) | [`AppFooter.test.tsx`](./AppFooter.test.tsx) | Footer สองภาษา (TH/EN) โดย hoist โครงสร้าง `FOOTER_COLUMNS` ขึ้นระดับ module |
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
