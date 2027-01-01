# `src/features/account` — บัญชีของฉัน

`/account` สำหรับผู้ใช้ที่ล็อกอินทุกคน หน้าบังคับ "ตั้งรหัสผ่านของคุณเอง" ระหว่างใช้รหัสผ่านชั่วคราว และสองหน้าสำหรับผู้ที่ลืมรหัสผ่าน

> **อ้างอิง:** [API Contract](../../../../doc/APIContract/README.md) · [Auth Feature](../auth/README.md) · [Users Feature](../users/README.md)

## โครงสร้างไฟล์ (1:1 Test Pairing)

| ไฟล์ | หน้าที่ |
|---|---|
| [`AccountPage.tsx`](./AccountPage.tsx) | การ์ดสามใบ: โปรไฟล์กับการตั้งค่าทางซ้าย ความปลอดภัย (รหัสผ่าน, สถานะ Google, อุปกรณ์ที่เข้าสู่ระบบ) ทางขวา แคบกว่า 1024px เรียงเป็นคอลัมน์เดียว; บันทึกชื่อแล้วอัปเดตชื่อใน header |
| [`ForcedPasswordPage.tsx`](./ForcedPasswordPage.tsx) | หน้าจอเดียวที่ใช้ได้ขณะ `must_change_password`: ฟอร์มรหัสผ่าน ภาษา ธีม ออกจากระบบ |
| [`ForgotPasswordPage.tsx`](./ForgotPasswordPage.tsx) | `/forgot-password` ขอลิงก์ทางอีเมล ถ้าเซิร์ฟเวอร์ไม่ได้ตั้งค่าอีเมลจะบอกให้ติดต่อผู้ดูแลระบบ |
| [`ResetPasswordPage.tsx`](./ResetPasswordPage.tsx) | `/reset-password#token=…` ตั้งรหัสผ่านจากลิงก์ สำเร็จแล้วลืมเซสชันเดิมและให้เข้าสู่ระบบใหม่ |
| [`passwordResetApi.ts`](./passwordResetApi.ts) | เรียก API สามเส้นของ `password-reset` |
| [`ProfileForm.tsx`](./ProfileForm.tsx) | อักษรย่อ ชื่อที่บันทึกแล้ว และป้ายบทบาท; แก้ชื่อได้ อีเมลอ่านอย่างเดียว |
| [`PasswordForm.tsx`](./PasswordForm.tsx) | เปลี่ยนหรือตั้งรหัสผ่าน ตรวจความยาวก่อนส่ง วาง error จากเซิร์ฟเวอร์ตามช่อง แต่ละช่องมีปุ่มแสดงรหัสผ่านของตัวเอง |
| [`SignOutEverywhere.tsx`](./SignOutEverywhere.tsx) | แถวอุปกรณ์ที่เข้าสู่ระบบและปุ่มออกจากระบบทุกอุปกรณ์ (`logout(true)`) สำเร็จแล้วอุปกรณ์นี้ออกด้วย |
| [`Preferences.tsx`](./Preferences.tsx) | ภาษาและธีม ใช้ state ชุดเดียวกับ header |
| [`GeneralAlert.tsx`](./GeneralAlert.tsx) | error ที่ไม่ผูกกับช่อง พร้อมปุ่มเข้าสู่ระบบเมื่อเซสชันหมดอายุ |
| [`useAccount.ts`](./useAccount.ts) | โหลด `GET /auth/account`; ถ้าโหลดซ้ำเบื้องหลังล้มเหลว ข้อมูลเดิมยังอยู่ |
| [`accountApi.ts`](./accountApi.ts), [`accountCopy.ts`](./accountCopy.ts), [`accountProblem.ts`](./accountProblem.ts) | เรียก API พร้อมตรวจชนิด, ข้อความ TH/EN, แปลง field error เป็นข้อความตามภาษาปัจจุบัน |

## กติกา

- เปลี่ยนรหัสผ่านสำเร็จแล้วใช้เซสชันใหม่ที่เซิร์ฟเวอร์ส่งมา (`replaceSession`) ผู้ใช้ไม่หลุดออกจากระบบ
- บันทึกชื่อใช้ `renameUser` ซึ่งแก้เฉพาะชื่อบนเซสชันปัจจุบัน ห้าม spread เซสชันที่จับไว้ (token เก่าที่ถูกเพิกถอนจะกลับมา)
- ข้อความและ error เก็บเป็นคีย์/รหัส แล้วแปลตอน render เพื่อให้สลับภาษาแล้วเปลี่ยนตาม
