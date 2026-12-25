---
description: Workspace design system for every AgriScan frontend page — shell variants and nav catalog, page anatomy, ws-* primitives, tokens, density, states, responsive/dark rules, and how to use legacy screenshots without importing the legacy look.
---

# Frontend Design System (Workspace)

ทุกหน้าใน `frontend/` ต้องใช้กติกานี้เพื่อให้หน้าตาไปทางเดียวกัน ต้นแบบคือหน้า **Samples** ของ Rewrite ([desktop](../../doc/plans/frontend-reference/rewrite-workspace-samples-desktop.jpg) · [dark](../../doc/plans/frontend-reference/rewrite-workspace-samples-dark.jpg) · [mobile TH](../../doc/plans/frontend-reference/rewrite-workspace-samples-mobile-th.jpg)) ส่วนภาพ Legacy ใช้ดูว่า **มีข้อมูลอะไร เรียงลำดับอย่างไร และปุ่มหลักอยู่ตรงไหน** แต่ไม่ได้ใช้กำหนดหน้าตา

โค้ดอ้างอิง: [`app/shell.ts`](../../frontend/src/app/shell.ts) · [`shared/ui/workspace.css`](../../frontend/src/shared/ui/workspace.css) · [`PageHeading`](../../frontend/src/shared/ui/PageHeading.tsx) · [`StatStrip`](../../frontend/src/shared/ui/StatStrip.tsx) · [`Disclosure`](../../frontend/src/shared/ui/Disclosure.tsx)

---

## 1. Shell — แยก Editorial (`/`) และ Workspace (หน้าทำงาน)

- **Editorial shell** (`variant="editorial"`): ใช้กับหน้า `/` (เมื่อไม่ติด forced-password) — Header แบนโปร่งแสง ไม่มีแถบ sidebar ด้านซ้าย และใช้ Footer สถาบันเต็มรูปแบบ
- **Workspace shell** (`variant="workspace"`): ใช้กับทุกหน้าทำงาน (`/dashboard`, `/samples*`, `/users`, `/audit`, `/account`, `*`) — Header แบนสูง `3.5rem` (56px) พร้อม breadcrumb `Workspace / <section> / <page>` (รองรับ `subLabel` เช่น Sample ID ใน `/samples/detail`), **Collapsible Labeled Sidebar** (`14.25rem` ↔ `4rem` เก็บค่าใน `localStorage`), **Quiet Footer** แถวเดียว และ palette `.ws-shell`
  - **ห้าม**เขียน `if (pathname …)` เพื่อสลับหน้าตา header ภายใน `AppHeader` — ส่ง `variant` จาก `AppRoutes` ให้ `AppLayout`
- **เมนูนำทางมีแหล่งข้อมูลเดียวคือ `navItems`** header, เมนูมือถือ, rail และ breadcrumb อ่านจากที่นี่ทั้งหมด
  - เพิ่มหน้าใหม่ = เพิ่ม entry เดียวที่ระบุ `path`, `label` (คีย์ใน `appCopy`), `section`, `actions[]` (ว่าง = Guest เห็น) และ `icon` แล้วเพิ่ม `<Route>`
  - **ห้าม** hardcode ลิงก์เมนูในหน้าใด
- หน้าไม่ต้องสร้าง header หรือ sidebar เอง ให้เริ่มที่ `<section className="ws-page">` ซึ่งเผื่อระยะใต้ header แบบ fixed ไว้แล้ว

## 2. โครงหน้า (เรียงจากบนลงล่าง ข้ามส่วนที่หน้านั้นไม่มี)

1. `<PageHeading title meta? description? actions? />` (ตั้งชื่อแท็บเบราว์เซอร์จาก `title` ให้ด้วย หน้าที่วาง `h1` เองให้เรียก `usePageTitle` ด้วยข้อความเดียวกัน)
   - `meta` = ป้ายขอบเขตข้อมูลที่อยู่ติด h1 เช่น "All lab samples"
   - `actions` = ปุ่มของหน้าวางชิดขวา มี primary ได้ไม่เกิน 1 ปุ่ม (`ws-control ws-primary`) ที่เหลือเป็น `ws-control`
2. `<StatStrip stats note? />` แถว KPI 2–6 ช่อง (หรือ `<KpiCards>` เมื่อเป็นการ์ดมีไอคอนที่กดเพื่อกรองรายการ) ถ้าค่าไม่ครบจะแสดง `—` จนโหลดเสร็จ
   - ถ้าตัวเลขนับเฉพาะหน้าที่แสดงอยู่ ให้ใส่ `note` บอก
3. Toolbar
   - ใช้ `.ws-surface` + แถบตัวกรองแบบ flex/grid
   - ช่องค้นหาใช้ `.ws-field.ws-field-search`
   - ตัวกรองใช้ `.ws-control` และเปิดแผงด้วย `<Disclosure>`
   - Dashboard ให้กดตัวกรองแล้วกด **Apply** ส่วน Samples ใช้ตัวกรองแบบสด
4. `.ws-tabs` (ถ้ามี) เป็นลิงก์ที่เปลี่ยน query และมี `aria-current="page"`
5. เนื้อหาอยู่ใน `.ws-surface` หลายกล่อง ภายในใช้ `.ws-surface-body` ซ้อนกัน มีเส้นคั่นอัตโนมัติ
   - หัวข้อส่วนใช้ `h2.ws-section-title` คำอธิบายใช้ `.ws-section-note`
   - ตารางใช้ `.ws-table-frame > .ws-table-scroll > table.ws-table` และ `.ws-pagination`
   - ระยะห่างระหว่างกล่องใช้ `.ws-stack` หรือ `mt-4` (1rem)

## 3. Primitive และ class ที่ใช้ร่วมกัน (`shared/ui/`)

| ต้องการ | ใช้ |
|---|---|
| การ์ด KPI ที่กดเพื่อกรอง | `<KpiCards label busy items />` (`.ws-kpi*`) แต่ละใบมีไอคอน ตัวเลข สัดส่วน (`share`) และลิงก์ ค่า `null` แสดง `—`, `tone` กำหนดสี ใช้ใน Samples และ Users |
| ปุ่ม / ลิงก์ปุ่ม | `.ws-control` (สูงขั้นต่ำ 2.75rem = 44px), primary ใช้ `.ws-control.ws-primary` |
| ปุ่มทรง pill บน header | `.ws-pill` (สูง 2.25rem ขอบมน) ใช้กับ `Sign in` และ `View as …` ส่วน trigger ของ `<Disclosure>` ส่งผ่าน `triggerClassName="ws-pill"` |
| เมนูหรือแผงที่เปิดลงมา | `<Disclosure label icon? triggerClassName?>` (ปิดด้วย Escape หรือคลิกด้านนอก แล้วคืน focus) + `.ws-popover` |
| งานที่เปิดเป็น pop-up ทับหน้าเดิม | `<ModalDialog title icon note? closeLabel wide? onClose>` หัวอยู่กับที่ เนื้อหาเลื่อนข้างใน ปิดด้วยปุ่มหรือ Escape แล้วคืน focus ส่วนคำถามยืนยันสั้น ๆ ใช้ `<ConfirmDialog>` |
| สถานะในตาราง | `<span className="ws-status" data-tone="…"><i aria-hidden />label</span>` |
| ป้ายผลหรือค่า | `.ws-badge[data-tone]`, จุดใช้ `.ws-dot[data-tone]` |
| กำลังโหลด | ไอคอน `.ws-spinner` + `<output>` |

- `data-tone` ที่มี: `completed` `negative` → success, `in_progress` → warning, `flagged` `positive` → danger, `zero` `tested` → info, `pending` `neutral` `lod` → muted
- ถ้าต้องใช้ tone ใหม่ ให้เพิ่มใน `workspace.css` ที่เดียว
- ส่วนประกอบที่ใช้กับหน้าเดียว ให้เก็บไว้ใน `features/<name>/` และ `<Name>.css`
- ถ้ามีหน้าที่ 2 ต้องใช้ด้วย ให้ย้ายเข้า `shared/ui/` แล้วตั้งชื่อ class ใหม่เป็น `ws-*`
- **ห้าม** import CSS หรือ component ข้าม feature

## 4. Token, รูปทรง และความหนาแน่น

- **สี**ใช้ semantic token เท่านั้น: `brand`, `brand-hover`, `body`, `muted`, `canvas` (`#f8f6f2` light / `#151213` dark), `surface`, `success`, `warning`, `danger`, `info`, `--ws-border`, `--ws-border-strong`, `--ws-surface-subtle`
  - ใน `.app-dark .ws-shell`: คง `--color-brand: #f0a1ab` สำหรับข้อความ/ลิงก์ (WCAG AA/AAA) และใช้ `--ws-primary-bg: #c43c4a` + `--ws-primary-ink: #ffffff` เฉพาะพื้นปุ่ม Primary (`.ws-control.ws-primary`) เพื่อให้ปุ่มใน Dark Mode ดูสุขุม ไม่เป็นสีชมพูพาสเทล
  - **ห้าม**ใช้ hex ตรง ๆ หรือ token ชุด `gfs-*` ใน workspace
  - สีของกราฟให้ประกาศเป็นตัวแปร `--<feature>-chart-*` ไว้ใต้ `.ws-shell` และ `.app-dark .ws-shell` ใน CSS ของ feature
- **รูปทรง**:
  - กล่องและ popover มีมุมโค้ง 8px, ปุ่มและช่องกรอก 6px, ใช้ `999px` เฉพาะ badge/dot
  - ข้อยกเว้นที่ตั้งใจใน `features/samples` ให้เป็น pill ได้: ปุ่มปรับมุมมอง (`.samples-customize-btn`), ปุ่ม View และปุ่ม ⋯ ในแถวตาราง (`.samples-view-details`, `.samples-more-btn`) และตัวกรองผลในหน้ารายละเอียด (`.sample-result-pill`)
  - กล่องใช้เส้นขอบ ไม่ใช้เงา
  - **ห้ามใช้** `rounded-2xl`, `shadow-card`, ปุ่มทรงแคปซูล (นอกจากข้อยกเว้นข้างบน, `.ws-pill` ใน §3 และ Dashboard ใน §7.1), พื้นหลังไล่สี, หัวข้อเล็กตัวพิมพ์ใหญ่ทั้งหมดสีแบรนด์ หรือแถบสีทองหน้าหัวข้อ ซึ่งเป็นหน้าตาของ legacy/editorial
- **ตัวอักษร**:
  - ฐาน Inter/Sarabun ขนาด 14px
  - h1 2rem น้ำหนัก 650 (มือถือ 1.75rem), h2 1rem น้ำหนัก 650
  - label ขนาด 0.8125rem สี muted, หัวตาราง `.ws-table thead` ใช้ sentence case (ไม่ใช้ `text-transform`, `letter-spacing: normal`) ขนาด 0.8125rem น้ำหนัก 500 สี muted เหมือนกันทุกตาราง (label ของ KPI card ยังเป็นตัวพิมพ์ใหญ่ตามดีไซน์)
  - ตัวเลขทุกตัวใช้ `tabular-nums`
- **ข้อมูล**: ค่าความเข้มข้นแสดงเป็น string ตามที่ API ส่งมา, `<LOD` แสดงเป็นข้อความ และกลุ่มที่ถูกปกปิด (`null`) แสดงเป็น `—` พร้อมคำอธิบาย ไม่แสดงเป็น `0`

## 5. สถานะที่ทุกหน้าต้องมี

ต้องมีครบ loading → empty → error (`role="alert"` + ปุ่มลองใหม่ / เข้าสู่ระบบอีกครั้งเมื่อได้ 401) → access denied
- เมื่อผลเป็น 0 รายการ ต้องยังเห็นตัวกรองและปุ่มล้างตัวกรอง
- ระหว่างรอผล ให้ปิดปุ่มที่กดซ้ำได้ (`disabled` + `aria-busy`)

## 6. Responsive, ธีม และ a11y

- ตรวจ 1440×1000 และ 390×844:
  - ต่ำกว่า 640px StatStrip เหลือ 2 คอลัมน์
  - ตารางเลื่อนแนวนอนได้โดยคอลัมน์แรกตรึงไว้
  - ต่ำกว่า 1024px popover กว้างเต็ม
  - บน mobile ไม่มี rail และใช้เมนู ☰
- ตรวจทั้ง `.app-dark` และ TH/EN (ข้อความไทยยาวกว่า ต้องไม่ล้นหรือตัดคำจนอ่านไม่ได้)
- a11y:
  - focus ต้องมองเห็นได้
  - ปุ่มที่มีแต่ไอคอนต้องมี `aria-label`
  - กราฟต้องมีตารางหรือข้อความสรุปที่ screen reader อ่านได้

## 7. การใช้ภาพ Legacy

- คงลำดับข้อมูล ชุด KPI ตัวกรอง และตำแหน่งปุ่มหลักตาม legacy เมื่อเข้ากับสเปกและ Go API
- แปลงหน้าตาทั้งหมดเป็นภาษาของ workspace ตาม §2–§4
- ฟีเจอร์ legacy ที่อยู่นอก MVP ห้ามนำมา ได้แก่ เกณฑ์ EU, threshold simulation, LLM summary และป้าย Real-time

## 7.1 Dashboard card language (`features/dashboard`, matches legacy)

หน้า Internal Dashboard ใช้หน้าตาแบบ legacy โดยเจตนา และ**ใช้เฉพาะ `features/dashboard`** หน้าอื่นยังต้องตาม §2–§4 (`ws-*`) ตามเดิม

- ทุก section ใช้ `<DashboardCard title subtitle? actions? flush?>` ([`DashboardCard.tsx`](../../frontend/src/features/dashboard/DashboardCard.tsx)) และ class `.db-*` ใน [`Dashboard.css`](../../frontend/src/features/dashboard/Dashboard.css) (README ของ feature มีรายการเต็ม)
- การ์ด: พื้นขาว มุมโค้ง 14px, เส้นขอบ `brand` 15%, เงา `--db-card-shadow`, ระยะห่างระหว่างการ์ด 2rem (`.db-page`) และพื้นหน้าครีม `--db-canvas` (dark ใช้ `--color-canvas`)
- หัวการ์ด: แถบทอง 4px (`.db-accent`) + ชื่อสีแบรนด์ตัวหนา 1.375rem ฟอนต์ `--font-display` (Plus Jakarta Sans self-host ใช้กับชื่อและตัวเลขใหญ่เท่านั้น) + คำอธิบายสี muted + เส้นคั่น
- ปุ่มและ trigger ของตัวกรองเป็น pill (`.ws-control.db-pill`), ป้ายเป็น `.db-badge`, ระดับความเสี่ยงเป็น `.db-level`
- สีใหม่ประกาศเป็น CSS variable พร้อมค่า dark ใน `Dashboard.css` ห้ามใช้ hex ใน component

## 8. Checklist ตรวจ Draft

1. ใช้ shell, PageHeading และ StatStrip/KpiCards ไม่สร้าง header หรือ sidebar ซ้อน
2. ข้อมูลและลำดับครบเมื่อเทียบกับภาพ legacy ของหน้านั้น
3. ไม่มี hex ตรง ๆ, `rounded-2xl`, `shadow-*` หรือ class legacy/editorial ในส่วนใหม่
4. มีครบ 4 สถานะใน §5
5. ภาพ 1440/390, TH/EN และ light/dark อ่านได้ครบ
6. `scripts/verify.sh frontend` ผ่าน
