# `src/shared` — API Client, Bilingual i18n, UI Primitives & Shared Assets

ชั้นพื้นฐานที่ใช้ร่วมกันข้ามหลาย Feature (`app → features → shared`) ห้าม import ย้อนกลับขึ้นไปยัง `features/` หรือ `app/` เด็ดขาด

> **เอกสารอ้างอิง:** [Frontend README](../../README.md) · [Frontend AGENTS.md](../../AGENTS.md) · [API Contract](../../../doc/APIContract/README.md)

---

## 1. โครงสร้างไฟล์ (1:1 Test Pairing)

| หมวด | ไฟล์ | ไฟล์เทสคู่กัน | หน้าที่หลัก |
|---|---|---|---|
| **API Transport** | [`api/client.ts`](./api/client.ts) | [`api/client.test.ts`](./api/client.test.ts) | `apiRequest(path, options)` (`credentials: 'same-origin'`, `DEFAULT_TIMEOUT_MS = 15_000`, `buildRequestInit`), guards กลาง (`isRecord()`, `isCount()`, `isNullableString()`, `isStringList()`, `isPositiveInt()`), `ApiError` (RFC 9457 `status`, `code`, `detail`, `requestId` พร้อม fallback จาก header `X-Request-ID`), `classifyFailure()` (422 รายช่อง / 401 / 403 / 404 / 429 / อื่น ๆ) `onPasswordChangeRequired()` แจ้งทุกครั้งที่ได้ `403 PASSWORD_CHANGE_REQUIRED` และ `onTokenUse()` ให้ผู้ฟังเปลี่ยน access token ก่อนส่ง request (`apiRequest`/`apiDownload`) |
| **Query Client** | [`api/queryClient.ts`](./api/queryClient.ts) | [`api/queryClient.test.ts`](./api/queryClient.test.ts) | `createQueryClient()` ตั้ง `networkMode: 'always'` ให้ query และ mutation ยังทำงานเมื่อเบราว์เซอร์แจ้งว่าออฟไลน์ (เครือข่ายหลุดจึงเป็นข้อผิดพลาด ไม่ค้างรอ) และเปิด `refetchOnReconnect` เมื่อสิทธิ์หมด (`401`/`403`) จะล้างข้อมูลของ query นั้นและของทุก query ที่ไม่ได้แสดงอยู่ และเมื่อสิ่งที่ขอหายไป (`404`) จะล้าง query นั้น ข้อมูลเดิมจึงไม่กลับมาหลังความล้มเหลวครั้งถัดไป |
| **Sample labels** | [`i18n/sampleLabels.ts`](./i18n/sampleLabels.ts) | [`i18n/sampleLabels.test.ts`](./i18n/sampleLabels.test.ts) | ข้อความ TH/EN ของค่าที่เก็บในตัวอย่าง (สถานะ, อาหาร/อาหารสัตว์, ภูมิภาค, การเรียงลำดับ, ตัวเลือก, ขั้นตอน) ใช้ร่วมระหว่าง samples และ audit |
| **RequestAlert** | [`ui/RequestAlert.tsx`](./ui/RequestAlert.tsx) | [`ui/RequestAlert.test.tsx`](./ui/RequestAlert.test.tsx) | ข้อความโหลดลิสต์ไม่สำเร็จ พร้อมรหัสคำขอ และปุ่มลองใหม่หรือเข้าสู่ระบบ |
| **Date Helper** | [`i18n/date.ts`](./i18n/date.ts) | [`i18n/date.test.ts`](./i18n/date.test.ts) | `isIsoDate()`, `formatDate()` (`dd/mm/yyyy` Gregorian), `formatDateTime()` (`Asia/Bangkok`) |
| **i18n Context** | [`i18n/locale.ts`](./i18n/locale.ts) | [`i18n/locale.test.tsx`](./i18n/locale.test.tsx) | ชนิด `Locale` (`'en' \| 'th'`), `LocaleContext`, `useLocale()` พจนานุกรมกลาง `appCopy` (`as const satisfies Record<Locale, AppMessages>`), `roleLabel()`, `failureText()` และ `fillTemplate()` |
| **i18n Helper** | [`i18n/initials.ts`](./i18n/initials.ts) | [`i18n/initials.test.ts`](./i18n/initials.test.ts) | อักษรย่อของ avatar รองรับชื่อไทย (ใช้ใน account และ users) |
| **i18n Provider** | [`i18n/LocaleProvider.tsx`](./i18n/LocaleProvider.tsx) | [`i18n/LocaleProvider.test.tsx`](./i18n/LocaleProvider.test.tsx) | จัดการ state ภาษา (เริ่มต้น `'en'`, จำไว้ใน `localStorage` คีย์ `agriscan-locale` แบบกัน exception), ซิงก์ `document.documentElement.lang` (ให้ CSS `:lang(th)` สืบทอดอัตโนมัติ) และ memoize context value |
| **UI Primitive** | [`ui/LanguageSwitch.tsx`](./ui/LanguageSwitch.tsx) | [`ui/LanguageSwitch.test.tsx`](./ui/LanguageSwitch.test.tsx) | สวิตช์สลับภาษา TH/EN ใน `<fieldset>` + `<legend className="sr-only">` และ `aria-pressed` โดย hoist `LOCALE_OPTIONS` ขึ้นระดับ module |
| **UI Primitive** | [`ui/PageHeading.tsx`](./ui/PageHeading.tsx) | [`ui/PageHeading.test.tsx`](./ui/PageHeading.test.tsx) | หัวหน้า workspace: h1 + `meta` (ขอบเขตข้อมูล), คำอธิบาย และ actions ชิดขวา |
| **UI Primitive** | [`ui/GoogleMark.tsx`](./ui/GoogleMark.tsx) | [`ui/GoogleMark.test.tsx`](./ui/GoogleMark.test.tsx) | โลโก้ Google สำหรับตกแต่ง ขนาดเริ่มต้น 16px |
| **UI Primitive** | [`ui/KpiCards.tsx`](./ui/KpiCards.tsx) | [`ui/KpiCards.test.tsx`](./ui/KpiCards.test.tsx) | การ์ด KPI คลิกกรองได้ 4 ใบพร้อมไอคอนและสัดส่วน ใช้ร่วมกันระหว่าง `users` และ `samples` |
| **UI Primitive** | [`ui/StatStrip.tsx`](./ui/StatStrip.tsx) | [`ui/StatStrip.test.tsx`](./ui/StatStrip.test.tsx) | แถว KPI (`dl`) พร้อม footnote ที่ผูกด้วย `aria-describedby` แสดง `—` ระหว่างรอค่า |
| **UI Primitive** | [`ui/Disclosure.tsx`](./ui/Disclosure.tsx) | [`ui/Disclosure.test.tsx`](./ui/Disclosure.test.tsx) | ปุ่มเปิดแผง/เมนู (`details`) ปิดด้วย Escape หรือคลิกด้านนอกแล้วคืน focus และปิดเมื่อ focus ย้ายไปยังองค์ประกอบอื่นของหน้าโดยไม่ดึง focus กลับ; การ blur ที่ไม่มีเป้าใหม่ไม่ปิดเอง ปรับทรง trigger ได้ด้วย `triggerClassName` (เช่น `ws-pill`) และรู้ว่าเปิดหรือปิดได้ผ่าน `onOpenChange` |
| **UI Primitive** | [`ui/MultiChoice.tsx`](./ui/MultiChoice.tsx) | [`ui/MultiChoice.test.tsx`](./ui/MultiChoice.test.tsx) | รายการเลือกได้หลายค่าใน `Disclosure` (checkbox และ All) มีผลทันที เมนูเปิดค้าง ไม่เกิน 20 ค่า รายการยาวมีช่องค้นหา |
| **UI Primitive** | [`ui/SingleChoice.tsx`](./ui/SingleChoice.tsx) | [`ui/SingleChoice.test.tsx`](./ui/SingleChoice.test.tsx) | รายการเลือกได้ค่าเดียวใน `Disclosure` (radio) คลิกหรือ Enter แล้วปิดและคืน focus ส่วนปุ่มลูกศรเปลี่ยนค่าโดยเมนูยังเปิด |
| **UI Primitive** | [`ui/FormField.tsx`](./ui/FormField.tsx) | [`ui/FormField.test.tsx`](./ui/FormField.test.tsx) | label + control + hint + error ผูก `aria-describedby` / `aria-invalid` / `aria-required` ให้ (ใช้ใน samples, account, users) |
| **UI Primitive** | [`ui/GateState.tsx`](./ui/GateState.tsx) | [`ui/GateState.test.tsx`](./ui/GateState.test.tsx) | หน้า loading เต็มจอและข้อความกั้นสิทธิ์ (`GateLoading`, `GateMessage`) |
| **UI Primitive** | [`ui/ModalDialog.tsx`](./ui/ModalDialog.tsx) | [`ui/ModalDialog.test.tsx`](./ui/ModalDialog.test.tsx) | งานใน pop-up ทับหน้าเดิม: หัวอยู่กับที่ เนื้อหาเลื่อนข้างใน เริ่ม focus ที่หัวข้อ |
| **UI Hook** | [`ui/useModalDialog.ts`](./ui/useModalDialog.ts) | [`ui/useModalDialog.test.tsx`](./ui/useModalDialog.test.tsx) | เปิด `<dialog>` ตอน mount คืน focus ตอน unmount และให้เจ้าของตัดสินการกด Escape (ใช้ใน samples, users) |
| **UI Hook** | [`ui/useSentFilters.ts`](./ui/useSentFilters.ts) | [`ui/useSentFilters.test.tsx`](./ui/useSentFilters.test.tsx) | ตัวกรองที่ฟอร์มแสดงและเพิ่งส่งไป การแก้ครั้งถัดไปจึงต่อจากครั้งก่อนได้แม้ router ยังไม่ render ถ้าตัวกรองเปลี่ยนจากที่อื่น (Back, ลิงก์) จะเรียก `onOutside` ให้ล้างข้อความที่พิมพ์ค้าง (ใช้ใน audit, users, dashboard, samples) |
| **Design System** | [`ui/workspace.css`](./ui/workspace.css) | — | palette `.ws-shell` และ class `ws-*` ที่ทุกหน้าใช้ร่วม ([กติกา](../../../.agents/rules/frontend-design-system.md)) |
| **Shared Asset** | [`assets/thammasat-emblem.webp`](./assets/thammasat-emblem.webp) | — | ตราธรรมศาสตร์ `500×500` แบบ lossless WebP RGBA (`46.9 kB`, ลดจาก PNG `126.2 kB` ลง `62.8%`) ใช้ใน `AppHeader` |

---

## 2. การทดสอบและการตรวจสอบ

```bash
cd frontend
bun run test -- src/shared
bun run lint
```

