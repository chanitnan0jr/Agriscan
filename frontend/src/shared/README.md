# `src/shared` — API Client, Bilingual i18n, UI Primitives & Shared Assets

ชั้นพื้นฐานที่ใช้ร่วมกันข้ามหลาย Feature (`app → features → shared`) ห้าม import ย้อนกลับขึ้นไปยัง `features/` หรือ `app/` เด็ดขาด

> **เอกสารอ้างอิง:** [Frontend README](../../README.md) · [Frontend AGENTS.md](../../AGENTS.md) · [API Contract](../../../doc/APIContract/README.md)

---

## 1. โครงสร้างไฟล์ (1:1 Test Pairing)

| หมวด | ไฟล์ | ไฟล์เทสคู่กัน | หน้าที่หลัก |
|---|---|---|---|
| **API Transport** | [`api/client.ts`](./api/client.ts) | [`api/client.test.ts`](./api/client.test.ts) | `apiRequest(path, options)` (`credentials: 'same-origin'`, `DEFAULT_TIMEOUT_MS = 15_000`, `buildRequestInit`, `parseJsonOrNull`), `isRecord()` type guard กลาง และ `ApiError` (RFC 9457 `status`, `code`, `detail`, `requestId` พร้อม fallback จาก header `X-Request-ID`) |
| **i18n Context** | [`i18n/locale.ts`](./i18n/locale.ts) | [`i18n/locale.test.tsx`](./i18n/locale.test.tsx) | ชนิด `Locale` (`'en' \| 'th'`), `LocaleContext`, `useLocale()` และพจนานุกรมกลาง `appCopy` (`as const satisfies Record<Locale, AppMessages>`) |
| **i18n Provider** | [`i18n/LocaleProvider.tsx`](./i18n/LocaleProvider.tsx) | [`i18n/LocaleProvider.test.tsx`](./i18n/LocaleProvider.test.tsx) | จัดการ state ภาษาเริ่มต้น `'en'`, ซิงก์ `document.documentElement.lang` (ให้ CSS `:lang(th)` สืบทอดอัตโนมัติ) และ memoize context value |
| **UI Primitive** | [`ui/ActionLink.tsx`](./ui/ActionLink.tsx) | [`ui/ActionLink.test.tsx`](./ui/ActionLink.test.tsx) | ปุ่มลิงก์สไตล์หลัก (`primary` / `outline`) โดย hoist `BASE_STYLE` และ `VARIANT_STYLES` ขึ้นระดับ module |
| **UI Primitive** | [`ui/LanguageSwitch.tsx`](./ui/LanguageSwitch.tsx) | [`ui/LanguageSwitch.test.tsx`](./ui/LanguageSwitch.test.tsx) | สวิตช์สลับภาษา TH/EN ใน `<fieldset>` + `<legend className="sr-only">` และ `aria-pressed` โดย hoist `LOCALE_OPTIONS` ขึ้นระดับ module |
| **Shared Asset** | [`assets/thammasat-emblem.webp`](./assets/thammasat-emblem.webp) | — | ตราธรรมศาสตร์ `500×500` แบบ lossless WebP RGBA (`46.9 kB`, ลดจาก PNG `126.2 kB` ลง `62.8%`) ใช้ร่วมใน `AppHeader` และ `HeroBanner` |

---

## 2. การทดสอบและการตรวจสอบ

```bash
cd frontend
bun run test -- src/shared
bun run lint
```
