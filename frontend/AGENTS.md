# AgriScan Pro — Frontend Agent Rules

ใช้กติกานี้กับงานใน `frontend/` ควบคู่กับ [AGENTS.md ของ repo](../AGENTS.md) ส่วนเวอร์ชันเครื่องมือและขั้นตอนรันอยู่ใน [Frontend README](./README.md) สัญญาระบบอยู่ใน [Frontend Tech Stack](../doc/TechStack/Frontend.md) และ [API Contract](../doc/APIContract/README.md)

## 1. การวางไฟล์

```text
frontend/
├── public/                         # ไฟล์ที่ต้องมี URL คงที่ เช่น favicon.svg
└── src/
    ├── main.tsx                    # mount React และโหลด global CSS
    ├── App.tsx                     # ประกอบหน้าและเชื่อม router หรือ providers
    ├── index.css                   # Tailwind v4, design tokens และ global defaults
    ├── app/                        # router, providers หรือ layout ระดับแอปเมื่อมีใช้งาน
    ├── features/
    │   ├── homepage/
    │   │   ├── HomePage.tsx        # ประกอบส่วนของ Homepage
    │   │   ├── Highlights.tsx      # ตัวอย่าง component เฉพาะหน้า
    │   │   ├── copy.ts             # ข้อความ TH/EN ของ Homepage
    │   │   └── assets/            # ภาพที่ Homepage import
    │   └── auth/
    │       └── SignInDialog.tsx    # หน้าต่างที่เป็นเจ้าของโดย Auth
    └── shared/
        ├── ui/                    # UI primitives เช่น ActionLink.tsx
        ├── api/                   # กลไก fetch และ Problem Details ที่ใช้ซ้ำเมื่อมีผู้เรียก
        └── i18n/                  # กลไก locale ส่วนกลางเมื่อมีหลาย feature ใช้
```

- เริ่มวางไฟล์ข้าง feature ที่เป็นเจ้าของก่อน เก็บหน้า, components, hooks, DTO, fixtures, ข้อความ และ assets ไว้ใน feature เดียวกัน เพิ่มโฟลเดอร์ย่อยเมื่อช่วยให้ค้นไฟล์ง่ายขึ้นและมีไฟล์ใช้งานจริง
- ใช้ `PascalCase.tsx` สำหรับไฟล์ component, `use<Name>.ts` สำหรับ hook และชื่อสื่อหน้าที่อย่าง `storyData.ts`, `copy.ts` หรือ `sampleApi.ts` สำหรับข้อมูลและฟังก์ชัน เขียนชื่อใน import ให้ตรงตัวพิมพ์ของไฟล์
- ให้หน้าอย่าง `HomePage.tsx` ประกอบ section ตามลำดับที่อ่านได้ แยก section ที่มี state, effect หรือกลุ่มเนื้อหาชัดเจน เช่น `PartnerNetwork.tsx` เก็บชิ้นส่วนเล็กไว้ในไฟล์เดียวกับเจ้าของเมื่ออ่านต่อกันง่าย [Thinking in React](https://react.dev/learn/thinking-in-react)
- Import รูปและไฟล์ที่ใช้ใน UI จากตำแหน่งเจ้าของใน `src/` เพื่อให้ Vite จัดการ build และชื่อ asset ใช้ `public/` สำหรับ URL ที่ต้องคงชื่อหรือไฟล์อย่าง `robots.txt` [Vite Static Asset Handling](https://vite.dev/guide/assets.html)

## 2. Dependency และหลักการใช้ Shared

ทิศทางหลักคือ `app → features → shared` ให้แอปประกอบ feature เข้าด้วยกันและให้ Shared ใช้เฉพาะ Shared หรือไลบรารีภายนอก

| สถานการณ์ | ตำแหน่ง |
|---|---|
| ปุ่มหรือ link มีหน้าที่ด้านการแสดงผลและใช้หลายจุด เช่น `ActionLink` | `shared/ui/` |
| Component ประกอบ UI เข้ากับสิทธิ์, copy, API หรือ workflow เช่น `SignInDialog` | feature เจ้าของ |
| แบบข้อมูลผลตรวจ, ตัวกรอง หรือ endpoint เฉพาะ Samples | `features/samples/` เมื่อมีงานนั้น |
| ตัวจัดการ HTTP และ Problem Details ที่หลาย feature ใช้ | `shared/api/` |
| Header, Footer หรือ layout ที่ใช้ร่วมกันทุกหน้า | `app/` หรือ layout ที่ app เป็นเจ้าของ ส่วนที่ผูกกับ Homepage ให้อยู่ใน Homepage |

- ย้ายเข้า `shared/` เมื่อผู้เรียกมีความต้องการร่วมกันที่ชัดเจน เปิด API ผ่าน typed props หรือฟังก์ชันขนาดเล็ก เก็บ logic และข้อมูลเฉพาะธุรกิจไว้ที่ feature เจ้าของ
- เมื่อ feature หนึ่งต้องใช้ส่วนที่ feature อื่นเป็นเจ้าของ ให้ประกอบผ่าน app เมื่อเหมาะสม หรือ import จาก component หรือ contract ที่เจ้าของเปิดให้ใช้ด้วยเส้นทางชัดเจน เช่น Homepage เรียก `SignInDialog` จาก Auth โดยตรง ให้ dependency ไหลทางเดียวและเลี่ยงการวนข้าม feature
- ใช้ relative imports ตามโครงปัจจุบัน เพิ่ม alias หรือไฟล์ `index.ts` เมื่อมีประโยชน์กับ public API ที่ใช้งานจริง หากใช้ CLI ของ shadcn/ui ให้ตั้งตำแหน่ง UI เป็น `src/shared/ui/` และให้การ resolve import ตรงกันใน TypeScript และ Vite [shadcn/ui components.json](https://ui.shadcn.com/docs/components-json)

## 3. UI, state และการเข้าถึง

- ใช้ semantic HTML ให้ตรงหน้าที่ ใช้ `<a>` สำหรับการนำทาง `<button>` สำหรับ action และ label สำหรับช่องกรอก ให้ keyboard focus มองเห็นได้ Dialog ต้องมีชื่อที่เข้าถึงได้ มีวิธีปิดด้วยคีย์บอร์ด และคืน focus ให้ปุ่มเปิดเมื่อเหมาะสม [W3C Modal Dialog Pattern](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/)
- เก็บสี ฟอนต์ และโทเคนที่ใช้ร่วมกันใน Tailwind v4 `@theme` ที่ `src/index.css` ใช้โทเคนที่มีอยู่ เช่น `brand`, `accent` และ `canvas` เก็บสไตล์เฉพาะหน้าข้าง feature เมื่อแยกได้ และจำกัดขอบเขต selector ให้ชัด [Tailwind Theme Variables](https://tailwindcss.com/docs/theme)
- เก็บ state ใน component เจ้าของและยกขึ้นไปยัง parent ร่วมเมื่อมีผู้ใช้หลายจุด คำนวณค่าที่อนุมานได้จาก props หรือ state ตอน render จัดการคำสั่งจากผู้ใช้ใน event handler และใช้ effect สำหรับประสานกับระบบภายนอกพร้อม cleanup ตามอายุงาน [Thinking in React](https://react.dev/learn/thinking-in-react) · [React Effects](https://react.dev/learn/you-might-not-need-an-effect)
- เก็บข้อความ UI ของ feature ใน typed dictionary TH/EN ตรวจข้อความ ปุ่ม ป้ายกำกับ และสถานะผิดพลาดทั้งสองภาษา อัปเดต `document.documentElement.lang` จาก locale ที่หน้าใช้งาน

## 4. API และสิทธิ์

- เรียก API ผ่าน relative URL `/api/v1/...` ตามสัญญา backend เก็บ request, response และการตรวจข้อมูลเฉพาะ endpoint ไว้กับ feature ส่วนกลไก transport ที่ใช้ซ้ำให้ไว้ใน `shared/api/` ตัดสินสถานะจาก HTTP status และ RFC 9457 code เมื่อ endpoint รองรับ [API Contract](../doc/APIContract/README.md)
- ใช้ `permissions[]` คุม action และทางลัดเมื่อหน้าใช้ข้อมูลสิทธิ์ ให้ backend เป็นผู้บังคับขอบเขตข้อมูล แยกสถานะ loading, empty, error และ access denied ตามที่เส้นทางนั้นต้องใช้ [Permission Matrix](../doc/PermissionMatrix/README.md)
- รักษาความเข้มข้นที่ API ส่งเป็น decimal string และแสดง `<LOD` ตาม `is_below_lod` ใช้ credential ตามวิธีที่ Auth API กำหนด ตัวแปร `VITE_*` ถือเป็นข้อมูลฝั่ง client ให้เก็บ secret ในฝั่ง server [API Contract](../doc/APIContract/README.md) · [Vite Env Variables](https://vite.dev/guide/env-and-mode)

## 5. การตรวจงาน

- รัน `bun run build` และ `bun run lint` จาก `frontend/` Build รวม TypeScript strict typecheck ตามสคริปต์ใน [package.json](./package.json)
- เมื่อเปลี่ยนหน้าจอ ให้ตรวจขนาดมือถือและเดสก์ท็อป ลิงก์ เมนู และการใช้งานด้วยคีย์บอร์ด เมื่อเปลี่ยน flow ที่เชื่อม API ให้ตรวจ success และสถานะล้มเหลวที่ผู้ใช้พบได้จริง
- เมื่อเพิ่มเทส ให้เก็บ `*.test.ts` หรือ `*.test.tsx` ข้าง logic หรือ feature ที่ทดสอบ และตรวจผลลัพธ์หรือพฤติกรรมที่ผู้ใช้สังเกตได้
