# `src/features/auth` — Memory-Only Auth Context & Sign-In Modal

โมดูลจัดการเซสชันฝั่ง Client แบบ **Memory-Only Access Token** (ไม่เก็บ token ใน `localStorage`/`sessionStorage`), ฟื้นเซสชันอัตโนมัติผ่าน `httpOnly` cookie (`POST /api/v1/auth/refresh`), ตรวจสิทธิ์ `can(action)` แบบ `O(1)` และ Modal เข้าสู่ระบบด้วยอีเมล/รหัสผ่าน หรือ Google OIDC

> **เอกสารอ้างอิง:** [Backend `internal/auth`](../../../../backend/internal/auth/README.md) · [API Contract](../../../../doc/APIContract/README.md) · [Shared API Client](../../shared/README.md)

---

## 1. โครงสร้างไฟล์ (1:1 Test Pairing)

| ไฟล์ | ไฟล์เทสคู่กัน | หน้าที่หลัก |
|---|---|---|
| [`auth.ts`](./auth.ts) | [`auth.test.tsx`](./auth.test.tsx) | ชนิดข้อมูล (`AuthSession`, `AuthContextValue` รวม `forgetSession`, `replaceSession`, `renameUser`, `restoreFailed`, `restoreSession`; `user.must_change_password`), `AuthContext`, `useAuth()` และ runtime validator (`parseAuthSession`, `parseUser`, `parsePermissions`, `isNonBlankString`) โดยใช้ `isRecord` ร่วมจาก `shared/api/client.ts` |
| [`AuthProvider.tsx`](./AuthProvider.tsx) | [`AuthProvider.test.tsx`](./AuthProvider.test.tsx) | จัดการ `session` + `initializing` + `restoreFailed`, ยิง boot refresh (`POST /api/v1/auth/refresh`) พร้อม `AbortController` ตัวเดียวที่ตัวจับเวลา abort ด้วย `TimeoutError` ตาม `DEFAULT_TIMEOUT_MS` ของ `shared/api/client.ts` (รองรับ React 19 Strict Mode double-effect; cleanup ล้างตัวจับเวลาและ abort), กัน race condition ด้วย `prev ?? parseAuthSession(body)`, แยกผลสามทาง: ได้เซสชัน, ไม่มีเซสชัน (`401` หรือ `200` ที่ไม่ใช่เซสชัน), ถามเซิร์ฟเวอร์ไม่ได้ (`5xx`, `429`, เครือข่าย, หมดเวลา) แล้วให้ `restoreSession` ถามซ้ำได้ครั้งละหนึ่งครั้ง, expose `login`, `logout` (อุปกรณ์นี้ หรือ `logout(true)` = ทุกอุปกรณ์), `forgetSession`, `replaceSession` (รับเฉพาะผู้ใช้คนเดิมที่ยังล็อกอินอยู่), `renameUser` (แก้เฉพาะชื่อบนเซสชันปัจจุบัน), ตั้ง `must_change_password` เมื่อ request ใดได้ `403 PASSWORD_CHANGE_REQUIRED` และ memoize `allowedActions` (`Set`) ให้ `can(action)` เป็น `O(1)` |
| [`SignInDialog.tsx`](./SignInDialog.tsx) | [`SignInDialog.test.tsx`](./SignInDialog.test.tsx) | `<dialog>` รองรับ TH/EN, ใช้ `runAction()` รวม `try/catch`/pending/close ไว้จุดเดียว, `readCredentials()` ตรวจ `FormData`, ลิงก์ Google SSO แนบ `?redirect_to=<pathname+search>`, ป้องกัน double-submit, แสดงข้อความผิดพลาดทีละหนึ่งข้อความตามสาเหตุ, มีคำแนะนำเมื่อลืมรหัสผ่านใต้ช่องรหัสผ่าน, มีลิงก์ `My account` ข้างปุ่มออกจากระบบ และใส่ `aria-labelledby` บนทั้ง `<dialog>` และ `<form>` |
| [`AuthGate.tsx`](./AuthGate.tsx) | [`AuthGate.test.tsx`](./AuthGate.test.tsx) | ด่านของหน้าที่ต้องล็อกอิน (และสิทธิ์ `action` ถ้ากำหนด): loading, เซิร์ฟเวอร์ถามไม่ได้พร้อมปุ่มลองอีกครั้ง, ชวนเข้าสู่ระบบ หรือปฏิเสธสิทธิ์ ไม่ redirect เงียบ ๆ `MissingSession` เป็นที่เดียวที่เลือกข้อความเมื่อยังไม่มีเซสชัน |

---

## 2. ลำดับการทำงานของเซสชันและ Modal

```mermaid
sequenceDiagram
    participant P as AuthProvider
    participant API as Go API (/api/v1/auth/*)
    participant D as SignInDialog

    Note over P: Mount (initializing = true)
    P->>API: POST /api/v1/auth/refresh (same-origin cookie)
    alt Valid ag_refresh cookie
        API-->>P: 200 AuthSession
        P->>P: setSession(prev => prev ?? parseAuthSession(body))
    else 401 / 200 without a session
        P->>P: stay guest (session = null)
    else 5xx / 429 / network / time limit
        P->>P: restoreFailed = true (cookie may still be good)
    end
    Note over P: initializing = false

    D->>P: login(email, password)
    P->>API: POST /api/v1/auth/login
    API-->>P: 200 AuthSession + Set-Cookie ag_refresh
    P->>P: parseAuthSession -> setSession -> rebuild O(1) allowedActions Set
    D->>D: form.reset() & dialog.close()
```

---

## 3. กติกาความปลอดภัยและการเข้าถึง

- **ห้ามเก็บ Access Token ใน Web Storage:** เก็บเฉพาะใน React state (`AuthProvider`) เท่านั้น และใช้ `credentials: 'same-origin'` สำหรับ cookie `ag_refresh`
- **ต่ออายุ Access Token ก่อนใช้:** เมื่อ request กำลังจะส่ง token ที่หมดอายุ (คิดจาก `expires_in` เผื่อ 30 วินาที) `AuthProvider` เรียก `/auth/refresh` หนึ่งครั้งแล้วส่ง token ใหม่แทน ไม่ใช้ timer (timer หยุดเมื่อเครื่อง sleep) และรับเฉพาะเซสชันของผู้ใช้คนเดิม เพราะทุกแท็บใช้ cookie เดียวกัน ส่วน request ที่ยังถือ token ของบัญชีที่เข้าระบบก่อนหน้าจะไม่ถูกเปลี่ยนเป็น token ของบัญชีปัจจุบัน หากต่ออายุล้มเหลวด้วย `401` จะ fallback ส่ง token เดิมให้ server ตอบสถานะเอง แต่ความผิดพลาดอื่น (`503`, `429`, เครือข่าย) จะ `reject` request ที่รอการต่ออายุทั้งหมดโดย **ไม่ส่ง request นั้นออกไป** และไม่ล้างเซสชัน (หน้าเว็บแสดงสถานะโหลดไม่สำเร็จตามปกติ ไม่ใช่ session หมดอายุ) แล้ว request ถัดไปจะเรียกต่ออายุใหม่อีกครั้ง
- **ข้อความล้มเหลวแยกตามสาเหตุ:** `failureKind()` เลือกสาเหตุ และ dialog แสดงข้อความเดียว `INVALID_CREDENTIALS` ใช้ประโยคเดียวทั้งไม่มีบัญชี บัญชีถูกปิด และรหัสผิด เพื่อไม่บอกว่ามีอีเมลนี้หรือไม่ ส่วน error ที่ไม่ใช่ `ApiError` (เน็ตหลุด หมดเวลา 15 วินาที หรือคำตอบที่ไม่ได้มาจาก API) บอกให้ตรวจการเชื่อมต่อ ตอนออกจากระบบไม่มีข้อความใดพูดถึงรหัสผ่าน
- **ลืมรหัสผ่าน:** ใต้ช่องรหัสผ่านมีลิงก์ไป `/forgot-password` ([`features/account`](../account/README.md)) กดแล้วปิด dialog
- **ออกจากระบบเครื่องนี้ไม่ส่ง Access Token:** `POST /auth/logout` ใช้ cookie `ag_refresh` อย่างเดียว token ที่หมดอายุจึงไม่ทำให้ออกจากระบบไม่ได้ (`logout-all` ยังส่ง token)
- **ป้องกัน Race Condition ตอนเปิดหน้า:** ปุ่ม Auth บน `AppHeader` จะ `disabled` + `aria-busy` ระหว่าง `initializing` และผลตอบกลับช้าของ boot refresh จะไม่ทับเซสชันที่ผู้ใช้เพิ่ง `login()` สำเร็จ เมื่อถามเซิร์ฟเวอร์ไม่ได้ หน้าทำงานแสดงว่าเชื่อมต่อไม่ได้พร้อมปุ่มลองอีกครั้ง โดยไม่บอกให้เข้าสู่ระบบ และยังเข้าสู่ระบบจากปุ่มบน Header ได้
- **รักษาบริบทหน้าเดิมหลัง Google OIDC:** ปุ่ม `Continue with Google` แนบ `redirect_to` ของ path + query ปัจจุบันเสมอ (ตาม `US-HOME-02` AC #3)

---

## 4. การทดสอบและการตรวจสอบ

```bash
cd frontend
bun run test -- src/features/auth
bun run test:mutation
```

