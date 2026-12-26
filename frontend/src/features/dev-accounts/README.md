# `src/features/dev-accounts` — Dev-Only Account Switcher

ตัวสลับบัญชีทดสอบแบบเร็ว (Guest / Administrator / Head researcher / Researcher A / Researcher B / Research assistant / General user) สำหรับ **โหมดพัฒนาเท่านั้น** แสดงเป็น pill `View as {label}` บน header ใช้ตรวจ RBAC (`own_samples` และ `lab_all_samples`) โดยไม่ต้องพิมพ์รหัสผ่านซ้ำ

> **เงื่อนไขก่อนใช้:** ต้องรัน `./scripts/seed-dev.sh` เพื่อสร้างบัญชี dev ในฐานข้อมูลก่อน มิฉะนั้นจะขึ้นข้อความแจ้งให้ seed

---

## 1. โครงสร้างไฟล์ (1:1 Test Pairing)

| ไฟล์ | ไฟล์เทสคู่กัน | หน้าที่หลัก |
|---|---|---|
| [`devAccounts.ts`](./devAccounts.ts) | [`devAccounts.test.ts`](./devAccounts.test.ts) | Catalog บัญชี dev (อีเมลโดเมน `.invalid`, ป้าย TH/EN, หมายเหตุขอบเขตข้อมูล) และรหัสผ่าน dev ที่ใช้ร่วมกัน |
| [`DevAccountSwitcher.tsx`](./DevAccountSwitcher.tsx) | [`DevAccountSwitcher.test.tsx`](./DevAccountSwitcher.test.tsx) | UI pill + เมนู (`Disclosure`) รับ props `currentEmail`, `login`, `logout` ไม่เรียก `useAuth` เอง |

## 2. การเชื่อมต่อและการกัน production

- โมดูลนี้ **ไม่ import จาก `features/auth`**; `app/AppHeader.tsx` เป็นผู้ต่อสาย `useAuth()` เข้ากับ props (ทิศทาง `app -> features -> shared`)
- เปิดใช้เมื่อ `.env` ที่ root ของ repo มี `VITE_DEV_ACCOUNTS=true` (Vite อ่าน `.env` ที่ root ผ่าน `envDir: '..'`) ค่าอื่นหรือไม่ตั้งค่าจะไม่แสดงตัวสลับ และ `./scripts/seed-dev.sh` จะไม่ยอมสร้างบัญชี
- จุดเรียกใช้เดียวถูกครอบด้วย `import.meta.env.DEV && import.meta.env.VITE_DEV_ACCOUNTS === 'true'` ถึงตั้ง flag ไว้ ตอน build production ก็ยังไม่มีตัวสลับ เพราะ `import.meta.env.DEV` ทำให้ Vite ตัดโค้ด รหัสผ่าน และอีเมล dev ออกจาก bundle ตอน `bun run build` (ตรวจด้วย `grep -rE "agriscan\\.invalid|AgriScan-dev-only|View as" dist` ต้องไม่พบ)
- บัญชี dev มีอยู่เฉพาะฐานข้อมูลที่ seed ด้วยสคริปต์ dev เท่านั้น
