---
description: Concrete frontend engineering guardrails derived from real review and mutation-testing mistakes covering Caddyfile ordering, Auth race conditions, TypeScript 7 + StrykerJS compatibility, React Testing Library hygiene, mutation-resistant assertions, asset verification, and atomic git staging.
---

# Frontend Lessons & Guardrails (Learned from Real Mistakes)

กฎชุดนี้สรุปจากข้อผิดพลาดจริงที่เกิดขึ้นระหว่างพัฒนาและรีวิว `frontend/` เพื่อไม่ให้ Agent ตัวใดทำพลาดซ้ำอีก

---

## 1. Caddyfile & Production Caching
- **ห้ามเดาลำดับ `header` ใน Caddyfile จากบรรทัดบนลงล่าง**: Caddy v2 จัดลำดับ `header` ที่มี matcher (`@assets`) **ก่อน** `header` ที่ไม่มี matcher ทำให้ `header { Cache-Control "no-cache" }` เขียนทับ `immutable` บน `/assets/*`
- **ห้ามให้ `try_files {path} /index.html` ครอบ `/assets/*`**: ถ้า chunk เก่าหายไปจะส่ง `index.html` (`200 OK`) แทน `404` และโดน browser cache เป็น JS/CSS นาน 1 ปี
- **กฎบังคับ**:
  - แยก `handle /assets/*` (ใส่ `immutable` + `file_server` เท่านั้น ไม่มี `try_files`) ออกจาก SPA fallback `handle` (`no-cache` + `try_files`) และแชร์ security headers ผ่าน Caddy snippet `(security_headers)`
  - ทุกครั้งที่แก้ `frontend/Caddyfile` ต้องรันตรวจ compiled route JSON จริงด้วย:
    ```bash
    docker run --rm -i caddy:2.10.0-alpine caddy adapt --adapter caddyfile --config /dev/stdin --pretty < frontend/Caddyfile
    ```

## 2. Async Auth State & OAuth Context
- **ห้ามให้ background/boot effect ทับ state ที่ผู้ใช้เพิ่งอัปเดต**: ใน `AuthProvider` boot refresh (`POST /api/v1/auth/refresh`) ต้องใช้ functional update `setSession((prev) => prev ?? parseAuthSession(body))` เพื่อไม่ให้ refresh ที่ตอบช้าล้าง session ที่เพิ่ง `login()` สำเร็จ
- **กัน race ฝั่ง UI ระหว่าง `initializing`**: ปุ่ม auth บน Header ต้องรับ `initializing` เพื่อ `disabled` + `aria-busy` ระหว่างฟื้น session ตอนเปิดหน้า
- **รักษาหน้าเดิมหลัง Google OAuth**: ลิงก์ `/api/v1/auth/google/start` ต้องแนบ `?redirect_to=${encodeURIComponent(pathname + search)}` เสมอ (ตาม `US-HOME-02` AC #3)

## 3. Zero Premature Abstractions (`/ponytail` Before Coding)
- **ห้ามสร้างไฟล์ wrapper ที่มีผู้เรียกจุดเดียว**: เช่นแยก `navigation.ts` ก่อนมี Router/RBAC หรือเพิ่ม optional prop ที่ไม่มีผู้เรียกส่ง (`defaultLocale`)
- **ใช้ความสามารถ Native ของ Platform ก่อนเขียน prop**: CSS `:lang(th)` สืบทอดจาก `<html lang>` โดยอัตโนมัติ ห้ามส่ง prop `locale` ลงลูกแค่เพื่อแปะ `lang={locale}`
- **ห้ามคัดลอกคำแปลข้าม dictionary**: แชร์คีย์กลางด้วย `...appCopy.en` / `...appCopy.th` และบังคับความเท่ากันของคีย์ด้วย `as const satisfies Record<Locale, Messages>`

## 4. Toolchain Reality Check (TypeScript 7 + StrykerJS)
- **ห้ามเชื่อ `peerDependencies` อย่างเดียวเมื่อใช้ Major Version ใหม่**: `typescript@7.0.2` (native compiler) ไม่มี JS API `ts.parseConfigFileTextToJson` จึงใช้ `@stryker-mutator/typescript-checker` ไม่ได้
- **กฎบังคับ**: คง `checkers: []` และ `tsconfigFile: ''` ใน [stryker.config.mjs](../../frontend/stryker.config.mjs) และตรวจ strict types ผ่าน `bun run typecheck` (`tsc --noEmit`) แยกต่างหาก

## 5. Mutation-Resistant Testing & RTL Hygiene (100% Coverage ≠ Good Tests)
100% line/branch coverage ยังปล่อย mutant รอดได้หาก assertion หลวม ให้ยึดกติกานี้ในทุกไฟล์เทส:
- **นามสกุลไฟล์ให้ตรงเนื้อหา**: ไฟล์เทสใดที่มี JSX (แม้ทดสอบ hook/util `.ts`) ต้องตั้งชื่อเป็น **`.test.tsx`**
- **ห้ามใช้ `!`, `as` และห้ามใช้ CSS/DOM `querySelector` / `document.getElementById` ในไฟล์เทส**: ใช้ `within(region).getByRole(...)`, `getByLabelText(...)`, `queryByRole(...)` แทน — โดยฝั่ง component ให้ใช้ semantic HTML (`<section aria-label>`, `<form aria-labelledby>`) แทน `<div role="region">` เพื่อผ่าน `jsx-a11y/prefer-tag-over-role` และให้เทส query ได้ตรง ๆ (สำหรับ element ที่มี attribute `hidden` ให้ใช้ `queryByRole(...).not.toBeInTheDocument()` ก่อนเปิด และ `getByRole(...).toBeVisible()` หลังเปิด)
- **ฆ่า Mutant ที่ชอบรอดให้หมดตั้งแต่รอบแรก**:
  - ทดสอบเงื่อนไข `a || b` / `a && b` โดยให้แต่ละตัวแปร fail **แยกเคสกันทีละตัว** (ห้ามลบทั้งคู่พร้อมกัน)
  - ทดสอบ `.some()` / `.filter()` / `.find()` ด้วยข้อมูล **≥ 2 รายการ** เสมอ (1 รายการจะแยก `.some()` กับ `.every()` ไม่ออก)
  - ตรวจ URL/query string ครบทุกพารามิเตอร์ที่คำนวณ (`bbox`, `layer`, `marker`, `redirect_to`) และตรวจทุก entry ใน override table
  - ตรวจ cleanup จริง (`removeEventListener`, `IntersectionObserver.disconnect`, `AbortSignal.aborted`), `event.defaultPrevented`, `tabIndex`, `aria-controls`, และค่าเริ่มต้นของ state (เช่น `initializing === true` ก่อน promise resolve)
  - ถ้า Stryker เจอ equivalent mutant จากโค้ดซ้ำซ้อน (เช่น `.catch(() => setSession(null))` เมื่อค่าเริ่มต้นเป็น `null` อยู่แล้ว หรือ `if (text.length > 0)` หน้า `try { JSON.parse }`) ให้ลบความซ้ำซ้อนใน production code แทนการเขียนเทสหลอก

## 6. Static Asset Verification & CSS Scoping
- ก่อนใช้หรือรีวิวรูปใน `src/*/assets/` ให้ตรวจชนิดไฟล์จริงและขนาดด้วย `file` / PIL — ระวังไฟล์ที่นามสกุลไม่ตรงเนื้อหา (เช่น PNG ที่ตั้งชื่อ `.jpg` หรือ JPEG ที่ตั้งชื่อ `.png`)
- ลบ asset ที่ไม่มีการ import ทิ้ง, แปลงภาพ raster ขนาดใหญ่เป็น `.webp` (ใช้ lossless WebP สำหรับโลโก้/ตราที่มี alpha), ระบุ `width`/`height` จริงบน `<img>` ทุกจุด และใส่ `decoding="async"` บนภาพ lazy below-the-fold
- ห้ามปล่อย CSS เฉพาะ feature ไว้ใน global `src/index.css` และห้ามทิ้ง dead CSS/Tailwind classes (`group` ที่ไม่มี `group-*` หรือคลาส `.home-*` ที่ไม่ได้นิยาม) ไว้ใน JSX

## 7. Atomic Multi-Commit Git Staging
- ก่อนแบ่งหลาย commit ให้ตรวจ `git status --short` ทั้งคอลัมน์ staged (index) และ unstaged เสมอ
- ไฟล์ที่เคยสั่ง `git rm` หรือ `git mv` ไว้ก่อนหน้าจะค้างอยู่ใน index — ให้ `git reset -- <paths>` ออกก่อนเริ่ม commit แรก เพื่อไม่ให้ไฟล์ลบหลุดไปปนกับ commit อื่น (เช่น `docs`) และตรวจให้ทุก commit คอมไพล์ผ่านในตัวเอง

