# AgriScan Pro — Frontend Agent Rules (`frontend/AGENTS.md`)

ใช้กติกานี้กับงานทั้งหมดใน `frontend/` ควบคู่กับ [AGENTS.md ของ repo](../AGENTS.md), [Code Quality & Performance Rule](../.agents/rules/code-quality-and-performance.md) บทเรียนกันพลาดซ้ำใน [Frontend Lessons & Guardrails](../.agents/rules/frontend-lessons-and-guardrails.md) และหน้าตาทุกหน้าตาม [Frontend Design System](../.agents/rules/frontend-design-system.md) รายละเอียดเครื่องมือและขั้นตอนรันอยู่ใน [Frontend README](./README.md) สัญญาระบบอยู่ใน [Frontend Tech Stack](../doc/TechStack/Frontend.md) และ [API Contract](../doc/APIContract/README.md)

---

## 1. โครงสร้างไฟล์และสถาปัตยกรรม (`app → features → shared`)

```text
frontend/
├── public/                         # ไฟล์ที่ต้องมี URL คงที่ เช่น favicon.ico (ตรามหาวิทยาลัย 16/32/48px), robots.txt
└── src/
    ├── main.tsx                    # mount React (explicit #root guard) และโหลด global CSS
    ├── App.tsx                     # ประกอบ Providers, Layout และ routes
    ├── index.css                   # Tailwind v4 (@import "tailwindcss", @theme, .app-dark)
    ├── app/                        # Single App Shell ระดับแอป (AppLayout, AppHeader, AppFooter, Router)
    ├── features/
    │   ├── auth/                   # Auth UI/flow เช่น SignInDialog.tsx (+ .test.tsx)
    │   ├── homepage/               # HomePage, sections, copy.ts, partners.ts, storyData.ts, assets/
    │   ├── dashboard/              # Internal & Public Snapshot dashboard (เมื่อพัฒนา)
    │   ├── dev-accounts/           # ตัวสลับบัญชี dev (DevAccountSwitcher) แสดงเฉพาะ import.meta.env.DEV
    │   └── samples/                # Sample list, import two-phase, export (เมื่อพัฒนา)
    └── shared/
        ├── assets/                 # โลโก้/ภาพที่ใช้ร่วมหลายชั้น (เช่น thammasat-emblem.webp)
        ├── api/                    # typed fetch wrapper และ RFC 9457 error parser
        ├── i18n/                   # Locale type, LocaleProvider, useLocale, appCopy (TH/EN)
        └── ui/                     # Pure UI primitives (LanguageSwitch, PageHeading, StatStrip, Disclosure)
```

### กติกา Dependency และการวางไฟล์
- **ทิศทางเดียวเด็ดขาด `app → features → shared`**:
  - `shared/` ห้าม import จาก `features/` หรือ `app/`
  - `features/<A>/` ห้าม import ข้ามไป `features/<B>/` เมื่อประกอบที่ `app/` ได้ (เช่น `AppLayout` เป็นเจ้าของ `SignInDialog` ไม่ใช่ `HomePage`)
  - ไฟล์ที่หลาย feature ใช้ร่วมกัน (โลโก้กลาง, `Locale`, `LanguageSwitch`, `fillTemplate`, `isIsoDate`) วางใน `shared/`
- **Single App Shell (`src/app/`)**:
  - Header, Footer และ Layout ระดับแอปมี **ชุดเดียว** ใน `src/app/` โดยมี 2 variant (`workspace` เป็นค่าเริ่มต้น และ `editorial`) และเมนูทั้งหมดมาจาก `navItems` ใน [`app/shell.ts`](./src/app/shell.ts) ห้ามแตก 2 ร่าง (`CoeHeader` vs `AppHeader`) หรือสลับพฤติกรรมด้วย `if (pathname === '/')` และห้ามใช้ `window.dispatchEvent` ข้าม feature
  - ถ้าหน้าใดต้องการพฤติกรรมพิเศษ (เช่นซ่อน Header ตอนเห็น `HeroBanner`) ให้สื่อสารผ่าน prop/callback ชัดเจนพร้อม cleanup ตอน unmount
- **ปรัชญา `/ponytail` (Zero Bloat & No Speculative Layers)**:
  - เริ่มวางไฟล์ข้างเจ้าของก่อน แยกไฟล์/abstraction เมื่อมีผู้เรียกมากกว่า 1 จุดหรือมีขอบเขต state/logic ชัดเจน ห้ามสร้าง wrapper file ที่มีผู้เรียกจุดเดียว (เช่น `navigation.ts` ก่อนมี Router/RBAC) และห้ามทิ้ง prop หรือ data field ที่ไม่ได้ใช้งาน
- **การตั้งชื่อไฟล์**:
  - `PascalCase.tsx` สำหรับ component, `use<Name>.ts` สำหรับ hook, `camelCase.ts` สำหรับข้อมูล/logic/types และให้ case ของ import ตรงกับชื่อไฟล์เสมอ

---

## 2. React 19 Best Practices

- **ใช้ API ยุค React 19 ตรง ๆ**:
  - ส่ง `ref` เป็น prop ปกติใน function component (ห้ามใช้ `forwardRef`)
  - ใช้ `<Context value={...}>` แทน `<Context.Provider>` และ memoize context value ด้วย `useMemo` เมื่อ parent มี state ที่เปลี่ยนบ่อย (เช่น scroll/intersection) เพื่อป้องกัน consumer re-render เกินจำเป็น
  - ใช้ `useActionState` / `useFormStatus` / `use()` เมื่อทำงานกับ async actions หรือ Suspense ที่เหมาะสม
- **State, Effects & Render Performance ที่สะอาด**:
  - คำนวณ derived state ตอน render ห้ามเก็บค่าที่คำนวณได้ลง `useState` แล้วซิงก์ด้วย `useEffect` [You Might Not Need an Effect](https://react.dev/learn/you-might-not-need-an-effect)
  - Hoist static arrays, variant style maps, option tuples และโครงสร้างเมนูขึ้นระดับ module เพื่อไม่ให้ allocate ใหม่ทุก render; ใช้ functional updater (`setState((prev) => !prev)`); ย้ายการคำนวณของ UI ที่พับอยู่เข้า child component ที่ mount เฉพาะตอนเปิด; และ memoize `Set` สำหรับ lookup สิทธิ์ (`can(action)`) แบบ `O(1)`
  - ห้ามเขียน JSX ซ้อนลึกเกิน 4 ชั้นหรือ nested ternary — แยก private sub-component ในไฟล์เดิมเพื่อรักษา 1:1 test pairing
  - ใช้ `useEffect` เฉพาะการเชื่อมต่อระบบภายนอก (`document.documentElement.lang`, `IntersectionObserver`, timers, subscriptions) และต้องมี cleanup function เสมอ (รวมถึง reset state ที่ส่งออกนอกหน้าเมื่อ unmount)
  - ป้องกันการกดส่งซ้ำ (double-submit) ระหว่าง pending และใช้ `AbortSignal.timeout` หรือ `AbortController` สำหรับคำขอเครือข่าย
- **Semantic HTML, Assets & Accessibility (W3C APG)**:
  - ใช้แท็ก HTML5 ตรงตามความหมาย (`<a>` นำทาง, `<button type="button|submit">` สำหรับ action, `<section aria-label>` แทน `<div role="region">`, `<form aria-labelledby>`, `<label>` คู่ `<input>`) พร้อม `aria-current="page"` (ทั้งเดสก์ท็อปและมือถือ), `aria-pressed`, `aria-expanded`, `aria-controls` และ `role="alert"`
  - ภาพ raster ใช้ `.webp` (lossless สำหรับตรา/โลโก้ alpha), ระบุ `width`/`height` จริงทุก `<img>` และใส่ `loading="lazy" decoding="async"` สำหรับภาพ below-the-fold
  - Modal/Dialog ต้องมี `aria-labelledby`, ปิดด้วยคีย์บอร์ด (`Escape`) ได้ และคืน focus ให้จุดเปิดอย่างถูกต้อง [W3C Modal Dialog Pattern](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/)

---

## 3. TypeScript Strict Best Practices

- **บังคับ Compiler Strictness ใน [tsconfig.json](./tsconfig.json)**:
  - ต้องเปิดครบ: `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitReturns`, `noUnusedLocals`, `noUnusedParameters`, `noFallthroughCasesInSwitch`, `verbatimModuleSyntax`, `erasableSyntaxOnly`
- **Zero Unsafe Escape Hatches**:
  - **ห้ามใช้ `any`**, **ห้ามใช้ non-null assertion `!`** (เช่น `getElementById('root')!` → ใช้ explicit null guard) และ **ห้ามใช้ `as` type assertion** ยกเว้นมีเหตุผลชัดเจนที่ไม่สามารถ narrow ได้
  - **ห้ามใช้ `enum`** (ขัดกับ `erasableSyntaxOnly`) ให้ใช้ `as const` object / literal union แทน
  - แยก `import type` กับ value import เสมอ (`verbatimModuleSyntax`)
- **Type-First Data & State Modeling**:
  - **State Machine ใช้ Discriminated Union**: ห้ามใช้ boolean flags แยกหลายตัว (`pending`, `failed`, `name`) ที่ก่อให้เกิด impossible state — ให้ประกาศ union ที่มี `status` หรือ `kind` ชัดเจน (`AuthDialogState`, `Story`)
  - **Runtime Type Guards ทุก Boundary ภายนอก**: ข้อมูลจาก `response.json()` ต้องรับเป็น `unknown` แล้วตรวจด้วย type predicate (`value is T`) หรือ Zod schema (เช่น Public Snapshot v2), ค่าจาก `FormData.get()` ต้อง narrow `typeof v === 'string'`, และค่าจาก `<select>`/`URLSearchParams` ต้องผ่าน type guard (`isPartnerCountry`)
  - **Exact Bilingual Dictionary Schemas**: พจนานุกรม TH/EN ทุกไฟล์ต้องล็อกคีย์ให้ตรงกัน 100% ด้วย `as const satisfies Record<Locale, Messages>` (ห้ามใช้ `Record<Locale, unknown>` หรือ `Record<Locale, Record<string, string>>`) และใช้ fixed-length tuple (`readonly [string, string, ...]`) + tuple index สำหรับชุดข้อมูลที่มีจำนวนช่องคงที่ ลดการเขียนซ้ำโดย spread `appCopy`
  - **Single Source of Truth Catalogs**: ข้อมูลที่ผูกคีย์กัน (เช่น ประเทศ ↔ พิกัด ↔ สถาบัน หรือรหัสสารพิษ ↔ ชื่อแสดงผล) ต้องรวมอยู่ในโครงสร้างเดียวแล้ว derive union key ด้วย `keyof typeof ...` เพื่อป้องกันข้อมูลหลุดไม่ตรงกัน
  - ใช้ `ComponentProps<'element'>` ของ React แทนการเขียนซ้ำ HTML attribute props

---

## 4. Tailwind CSS v4 & Styling Best Practices

- **CSS-First Configuration**: ใช้ `@import "tailwindcss";` และนิยาม design tokens ใน `@theme` ที่ [src/index.css](./src/index.css) (ไม่มี `tailwind.config.js` หรือ PostCSS)
- **Layout & Spacing ด้วย Tailwind Utility ทั้งหมด**:
  - จัด layout ด้วย `flex`, `grid`, `max-w-*`, `size-*`, `scroll-mt-*`, responsive breakpoints (`sm:`, `md:`, `lg:`, `xl:`) และ ARIA/state variants (`aria-pressed:`, `disabled:`)
  - ใช้ semantic color tokens (`bg-canvas`, `bg-surface`, `text-brand`, `text-body`, `text-muted`, `border-brand/*`) เพื่อให้ `.app-dark` ทำงานสอดคล้องทุกหน้า ห้าม hardcode สีสุ่มที่พังใน dark mode
- **ขอบเขตของ Custom CSS**:
  - `src/index.css` เก็บเฉพาะ global `@theme`, `:focus-visible`, smooth scroll และ `.app-dark` เท่านั้น — กฎเฉพาะ feature (`.home-*`, `@keyframes` เฉพาะหน้า) ต้องแยกไว้ใน `src/features/<feature>/<Feature>.css`
  - เก็บเฉพาะสิ่งที่เขียนด้วย CSS ล้วนสะอาดกว่า: `@theme`, `.app-dark`, pseudo-element overlay (`::before`), `:lang(th)` typography (สืบทอดจาก `<html lang>` โดยไม่ต้องส่ง prop `lang` ซ้ำลงลูก), `@keyframes` และ `@media (prefers-reduced-motion: reduce)` และห้ามทิ้ง dead CSS / dead Tailwind class (`group` ที่ไม่มี `group-*`) ใน JSX

---

## 5. API, สิทธิ์ (RBAC) และกติกาโดเมนฝั่ง Frontend

- เรียก API ผ่าน relative URL `/api/v1/...` ด้วย `credentials: 'same-origin'` เก็บ transport + RFC 9457 Problem Details parser ไว้ใน `shared/api/` และเก็บ DTO/endpoint ของแต่ละโดเมนไว้ใน `features/<feature>/`
- คุมเมนู ปุ่ม และทางลัดด้วย **`permissions[]`** จาก `GET /api/v1/auth/me` (`can(action)`) ห้ามเดาสิทธิ์จากชื่อ Role และต้องแยก UI ให้ชัดครบ 4 สถานะ: `loading`, `empty`, `error`, และ `access denied` (ไม่เด้งกลับ `/` เงียบ ๆ)
- รักษาความเข้มข้นสารพิษเป็น **exact decimal string** (ห้ามปัดหรือแปลงผ่าน `Number`/`float64` ก่อนแสดงผล), แสดง `"<LOD"` ตาม `is_below_lod`, คงแถบตัวกรอง Dashboard ไว้เสมอเมื่อผลเป็น `0` รายการ, และรองรับ `null` / อาร์เรย์ว่างสำหรับกลุ่มที่ถูกปกปิดใน Public Snapshot v2
- ตัวแปร `VITE_*` ถือเป็นข้อมูลสาธารณะฝั่ง client ห้ามใส่ secret ใด ๆ ลง `VITE_*`

---

## 6. Linting, Unit Testing, 100.0% Coverage & Mutation Testing (No Lazy Testing)

มาตรฐานคุณภาพฝั่ง Frontend ต้องเข้มงวดเท่าฝั่ง Backend ([backend/AGENTS.md](../backend/AGENTS.md)):

### 6.1 Static Analysis & Lint (`Oxlint` + `TypeScript`)
- ใช้ **Oxlint** ([.oxlintrc.json](./.oxlintrc.json)) ด้วย plugin `react`, `typescript`, `oxc`, `jsx-a11y`, categories `correctness: error` + `perf: error`, พร้อม `react/rules-of-hooks: error` และ `react/only-export-components: error` โดยรันด้วย `oxlint --deny-warnings`
- แยก non-component exports (context, hooks, types, data) ไว้ไฟล์ `.ts` คนละไฟล์กับ component `.tsx` เพื่อไม่ให้ละเมิด `react/only-export-components` และคง Fast Refresh ให้สมบูรณ์
- **เกณฑ์ผ่าน**: `bun run typecheck`, `bun run build`, `bun run lint` (`oxlint --deny-warnings`) ต้องได้ **0 errors, 0 warnings** เสมอ

### 6.2 Test Architecture & 1:1 File Pairing
- **จับคู่ไฟล์เทสแบบ 1:1 เสมอ**: ทุกไฟล์ logic, hook, guard, API client และ component (`<File>.ts` ↔ `<File>.test.ts`, `<Component>.tsx` ↔ `<Component>.test.tsx`) ต้องมีไฟล์เทสคู่กันข้างไฟล์เจ้าของ ห้ามยัดเทสหลายไฟล์รวมในไฟล์เดียว
- **ชุดเครื่องมือมาตรฐานเมื่อรัน Unit & Mutation Testing**:
  - **Runner & Coverage**: **Vitest** (`provider: 'v8'`, `environment: 'jsdom'`) — ตั้ง `thresholds: { perFile: true, statements: 100, branches: 100, functions: 100, lines: 100 }`
  - **Component & Interaction**: **React Testing Library (`@testing-library/react`)** + **`@testing-library/user-event`** (ห้ามใช้ `fireEvent` เมื่อ `userEvent` จำลองพฤติกรรมผู้ใช้ได้ตรงกว่า)
  - **Mutation Testing**: **StrykerJS** (`@stryker-mutator/core`, `@stryker-mutator/vitest-runner`; ไม่ใช้ `typescript-checker` เพราะ TypeScript 7 native ไม่มี JS API — type safety ตรวจด้วย `bun run typecheck` แทน ดู [stryker.config.mjs](./stryker.config.mjs)) พร้อม `coverageAnalysis: "perTest"` และ `vitest: { related: true }`
  - **Mutation Score Gate**: ตั้ง `thresholds: { high: 90, low: 80, break: 90 }` — คะแนน mutation ต้อง **≥ 90%** บนไฟล์ logic, hooks, guards และ interactive components

### 6.3 100.0% Statement & Branch Coverage Mandate — ห้าม Lazy Testing เด็ดขาด
ทุก statement และทุก branch ในโค้ดที่ทดสอบต้องถูกพิสูจน์ด้วย **3 กลุ่มเคสครบถ้วน** พร้อม assertion เชิงพฤติกรรมจริง:

1. **Positive Cases (Happy Path)**
   - ตรวจผลลัพธ์จริงที่ผู้ใช้เห็นหรือรับรู้ได้: ข้อความที่เรนเดอร์ทั้ง `en` และ `th`, ค่าคืนกลับที่แม่นยำ, attribute สำคัญ (`document.documentElement.lang`, `aria-pressed`, `aria-expanded`, `aria-current`, `hidden`), URL/query ที่สร้าง (`URLSearchParams`, `encodeURIComponent`) และ state transition ที่คาดหวัง
2. **Negative Cases (Error / Invalid / Unauthorized)**
   - ตรวจเส้นทางล้มเหลวครบทุก branch: HTTP `400`/`401`/`403`/`422`/`500`/`503`, network rejection / timeout, payload JSON เสียหรือขาด field ที่ type guard ต้องปฏิเสธ, `FormData` ที่ไม่ใช่ string (เช่น `File` หรือ `null`), ค่า `<select>`/input นอก union ที่ type guard ต้องไม่ยอมรับ, การเรียก hook นอก Provider (`useLocale` ต้อง throw), และสิทธิ์ไม่พอ (`permissions[]` ขาด action ต้องซ่อนปุ่มหรือแสดงหน้าปฏิเสธสิทธิ์)
3. **Edge Cases & Boundary Conditions**
   - ตรวจขอบเขตทั้งหมด: ลิสต์ว่าง (`0` แถวในตาราง/Dashboard โดยแถบตัวกรองยังใช้งานได้), ค่า `<LOD` เทียบกับ `0` / `0.00001` decimal string, ค่า `null` จาก Public Snapshot k-anonymity, การกด submit ซ้ำขณะ `status === 'pending'` (ต้องไม่ยิง `fetch` ซ้ำ), สลับภาษา/ธีมไปมา, เปิด/ปิดเมนูมือถือและกดซ้ำเพื่อ toggle ปิด, การ unmount component (ตรวจว่า `IntersectionObserver.disconnect()` และ callback reset ทำงาน), และ boundary ของเงื่อนไข (`>`, `>=`, `===`, `&&`, `||`) เพื่อฆ่า mutant ให้หมด

### 6.4 ข้อห้ามของ Lazy Testing (Anti-Patterns ที่ไม่อนุญาต)
- **ห้าม** render component ผ่าน ๆ แล้ว assert แค่ `toBeTruthy()` / `not.toThrow()` โดยไม่ตรวจข้อความ, ARIA state หรือ side effect จริง
- **ห้าม** ใช้ `toMatchSnapshot()` แบบเหมารวมเพื่อปั่น coverage แทนการ assert พฤติกรรมที่ชัดเจน
- **ห้าม** query ด้วย implementation details (`container.querySelector('.some-class')`, ตรวจ internal state) — ให้ query ตามลำดับการเข้าถึงของผู้ใช้: `getByRole` → `getByLabelText` → `getByText` → `getByTestId` (เฉพาะเมื่อไม่มี semantic role/label)
- **ห้าม** mock โค้ดภายในโมดูลเพื่อหนี logic จริง — mock เฉพาะ boundary ภายนอก (`fetch`, `IntersectionObserver`, timers) และต้อง cleanup DOM + restore mocks หลังทุก test case เสมอ (กัน state leak ที่ทำให้ Stryker ได้ผลเพี้ยน)
- **ห้าม** ปิด mutation operator หรือใส่ `// Stryker disable` เพื่อหนี surviving mutant โดยไม่มีเหตุผลเชิงเทคนิคที่พิสูจน์แล้ว (equivalent mutant เท่านั้น)

---

## 7. Checklist ก่อนจบงานใน `frontend/`

รันจาก root ทุกครั้งก่อนรายงานจบงาน (สคริปต์ตั้ง PATH ให้เอง):

```bash
scripts/verify.sh frontend         # 1:1 pairing, typecheck, lint, test (100.0% per file), build
scripts/verify.sh frontend --full  # + StrykerJS mutation testing (>= 90% mutation score)
```

ตรวจซ้ำด้วยตาเปล่าเมื่อเปลี่ยน UI: เดสก์ท็อป + มือถือ, โหมดภาษา TH + EN, โหมดแสงสว่าง + `.app-dark`, คีย์บอร์ด (`Tab`/`Escape`) และลิงก์/ปุ่มที่ทำงานได้จริงทั้งหมด
