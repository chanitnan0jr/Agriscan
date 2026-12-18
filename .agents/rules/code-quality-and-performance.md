---
description: Senior Developer standards for flat, tidy, non-nested code, clean project structure, zero dead code, and hot-path performance across both Backend (Go 1.26) and Frontend (React 19, TypeScript, Tailwind CSS v4).
---

# Code Quality, Anti-Nesting & Performance Rule

มาตรฐานความเรียบร้อย โครงสร้างโค้ด และประสิทธิภาพระดับ Senior Developer ที่บังคับใช้ร่วมกันทั้ง `backend/` และ `frontend/`

---

## 1. Flat Control Flow & Tidy Structure (ห้ามเขียนโค้ดซ้อนลึกหรือรก)

- **Early Return / Guard Clauses เสมอ**: กลับเงื่อนไขผิดพลาดแล้ว `return` / `continue` ออกทันทีเพื่อลด nesting
  - **Go (`backend/`)**: เป้าหมาย `nesting depth <= 3` (เพดานไม่เกิน `4` ในโค้ดธุรกิจ — ห้ามปล่อยฟังก์ชันซ้อนลึก `>= 6`)
  - **React/TS (`frontend/`)**: ห้ามปล่อย JSX ซ้อนเกิน `4` ชั้นใน component เดียว — แยก private sub-component ย่อยในไฟล์เดียวกัน (เช่น `MobileNav`, `StoryCard`, `PartnerMarquee`, `PartnerDirectory`)
- **แยกฟังก์ชันยาวโดยรักษา 1:1 Test Pairing**:
  - ฟังก์ชันที่ทำงานหลายขั้นตอน (> ~50 บรรทัด) ให้แตกเป็น private helper ตาม stage (`preflight` → `execute` → `stream`, `readCredentials` → `runAction`, `parseUser` → `parsePermissions`) **ภายในไฟล์เจ้าของเดิม** เพื่อคงคู่ `<file>` ↔ `<file>_test` แบบ 1:1 โดยไม่แตกไฟล์จิ๋วฟุ่มเฟือย
- **ห้ามซ้ำซ้อนและห้ามเขียนนิพจน์ซ้อนอ่านยาก**:
  - ห้ามใช้ nested ternary (`a ? b : c ? d : e`) และห้ามใช้ nested template literal
  - รวม utility ที่ใช้ข้ามโมดูลไว้ในชั้น `shared/` หรือ `internal/platform` (เช่น export `isRecord` จาก `shared/api/client.ts` แทนการคัดลอกไว้หลายไฟล์) และรวม `try/catch` + state transition ที่ซ้ำกันเข้า helper เดียว
  - ลบ dead code, dead CSS/Tailwind classes (เช่น `group` ที่ไม่มี `group-*` หรือคลาส `.home-*` ที่ไม่ได้นิยามใน CSS) และตัวแปรชื่อไร้ความหมาย (`image0`, `tmp1`) ทันที

---

## 2. Backend Go 1.26 Hot-Path Performance

- **Struct Map Keys แทน String Concatenation**: ใช้ comparable value struct (`heatmapKey`, `toxinPair`) เป็น map key แทนการต่อ string (`a + "\x00" + b`) แล้ว `strings.Cut` เพื่อลด heap allocation
- **Zero-Alloc Sort Comparator**: เก็บ precomputed sort key คู่ไว้ใน item ก่อน sort เพื่อหลีกเลี่ยงการจัดสรรหน่วยความจำ `O(N log N)` (เช่น `strings.Join`) ภายใน `slices.SortFunc`
- **Stack Value Accumulators**: หลีกเลี่ยง intermediate slice หรือ map ว่างที่ไม่ถูกใช้ใน accumulator — ใช้ value struct ขนาดเล็กบน stack (`countPair`, `runningMean`)
- **Cache Validation & Single-Pass Parsing**:
  - แคชผลการตรวจซ้ำที่ราคาแพง (เช่นตรวจรูปแบบวันที่ด้วย `time.Parse` วันละครั้งแทนทุกชั่วโมง)
  - อ่าน XML/CSV attribute ในลูปรอบเดียว ห้ามสแกน attribute เดิมซ้ำหลายรอบ
- **Hoist Static Tables & Zero-Alloc Switch**:
  - ยก slice/array/map ค่าคงที่ (เช่น `xlsxDateLayouts`, `coContamBucketKeys`) ขึ้นระดับ package แทนการสร้างใหม่ทุกการเรียก
  - ใช้ `switch` สำหรับเช็กชุด literal คงที่ขนาดเล็กแทน `slices.Contains([]string{...}, x)`

---

## 3. Frontend React 19 + TypeScript + Tailwind v4 Performance & Hygiene

- **แยก CSS ตามขอบเขตชั้น (`index.css` vs Feature CSS)**:
  - `src/index.css` เก็บเฉพาะ global `@theme`, `:focus-visible`, smooth scroll และ `.app-dark` เท่านั้น
  - กฎ CSS เฉพาะหน้า/ฟีเจอร์ (เช่น `.home-*`, `@keyframes home-marquee`) ต้องแยกไว้ใน `src/features/<feature>/<Feature>.css`
- **Hoist Static Data & Single Source of Truth**:
  - ยก static arrays, variant style maps, option tuples และโครงสร้างเมนู (`NAV_LINKS`, `FOOTER_COLUMNS`, `VARIANT_STYLES`, `LOCALE_OPTIONS`, `MARQUEE_COPIES`) ขึ้นระดับ module เพื่อไม่ให้ allocate ใหม่ทุก render
  - Derive validation sets (เช่น `VALID_HASHES`) จาก catalog เดียว ห้ามคัดลอกรายการเดิมซ้ำสองจุด
- **Skip Work สำหรับ UI ที่พับหรือยังไม่แสดง**:
  - คำนวณค่าที่มีต้นทุน (เช่น `URLSearchParams`, `bbox`, URL builder) ภายใน child component ที่ mount เฉพาะตอนเปิด/ขยายแล้วเท่านั้น ไม่คำนวณทิ้งตอนพับอยู่
- **Render, State & Lookup Efficiency**:
  - ใช้ `useMemo(() => new Set(...))` สำหรับเช็กสิทธิ์ซ้ำ (`can(action)`) ให้เป็น `O(1)`
  - ใช้ functional updater (`setState((prev) => !prev)`) เมื่อ state ใหม่ขึ้นกับ state เดิม
- **Assets & Semantic HTML**:
  - ใช้ `.webp` (lossless สำหรับโลโก้/ตราที่มี alpha และความคมชัดสูง, lossy quality-tuned สำหรับภาพถ่าย) และระบุ `width`/`height` จริงทุก `<img>` พร้อม `loading="lazy" decoding="async"` สำหรับภาพ below-the-fold
  - ใช้แท็ก HTML5 ตามความหมายตรง ๆ (`<section aria-label>` แทน `<div role="region">`, `<form aria-labelledby>` เพื่อให้เข้าถึงได้ด้วย `getByRole('form')` โดยไม่ต้องพึ่ง `querySelector`)
- **Strict Static Perf Gate**:
  - บังคับ `oxlint --deny-warnings` พร้อม `"categories": { "correctness": "error", "perf": "error" }`, `jsx-a11y` และ `react/only-export-components: error` ใน `frontend/.oxlintrc.json`

