# `src/features/homepage` — Public Homepage (TH/EN)

หน้าแรกสาธารณะ (`/`) ของ **CoE-GFS · AgriScan Pro** รองรับภาษาไทย/อังกฤษเต็มรูปแบบ (รวมหัวข้อข่าว โครงการ และชื่อประเทศพันธมิตร), แยก CSS เฉพาะ feature ออกจาก global `src/index.css`, และใช้ภาพ `.webp` พร้อม `decoding="async"`

> **เอกสารอ้างอิง:** [Homepage User Stories](../../../../doc/UserStory/Homepage.md) · [Frontend README](../../../README.md) · [App Shell](../../app/README.md)

---

## 1. โครงสร้างไฟล์ (1:1 Test Pairing)

| ไฟล์ | ไฟล์เทสคู่กัน | หน้าที่หลัก |
|---|---|---|
| [`HomePage.tsx`](./HomePage.tsx) | [`HomePage.test.tsx`](./HomePage.test.tsx) | ประกอบ 5 sections (`HeroBanner`, `Highlights`, `Stories`, `PartnerNetwork`, `#about`), import [`HomePage.css`](./HomePage.css) และใช้ `IntersectionObserver` (`rootMargin: '-1px 0px 0px'`) แจ้ง `onHeroVisibilityChange` พร้อม cleanup ตอน unmount |
| [`HomePage.css`](./HomePage.css) | — | สไตล์เฉพาะหน้าแรก (`.home-hub`, `.home-eyebrow`, `.home-hub-title`, `.home-metrics`) แยกขาดจาก global `src/index.css` |
| [`HeroBanner.tsx`](./HeroBanner.tsx) | [`HeroBanner.test.tsx`](./HeroBanner.test.tsx) | Full-viewport hero พร้อมภาพพื้นหลัง `fetchPriority="high"`, ตราธรรมศาสตร์ `.webp`, CTA links และ Workflow card 3 ขั้นตอน (ใช้คู่กับ [`HeroBanner.css`](./HeroBanner.css)) |
| [`Highlights.tsx`](./Highlights.tsx) | [`Highlights.test.tsx`](./Highlights.test.tsx) | การ์ดจุดเด่น 3 ด้านและแถบตัวเลขสรุป 5 ค่า โดย zip ด้วย literal tuple indices ปลอดภัยภายใต้ `noUncheckedIndexedAccess` |
| [`Stories.tsx`](./Stories.tsx) | [`Stories.test.tsx`](./Stories.test.tsx) | แสดงกลุ่มข่าวสาร (`#news`) และโครงการวิจัย (`#projects`) สองภาษาผ่าน `StoryCard` + `StoryGroup` พร้อม `loading="lazy" decoding="async"` |
| [`PartnerNetwork.tsx`](./PartnerNetwork.tsx) | [`PartnerNetwork.test.tsx`](./PartnerNetwork.test.tsx) | แถบรายชื่อ 20 ประเทศพันธมิตร (`PartnerCountries` แบบเลื่อนแนวนอนที่คลิกเปิดประเทศนั้นบนแผนที่ได้) และ `PartnerDirectory` ที่ mount เฉพาะตอนเปิด พร้อม sandboxed OpenStreetMap embed และลิงก์ Google Maps |
| [`copy.ts`](./copy.ts) | [`copy.test.ts`](./copy.test.ts) | พจนานุกรม `homeCopy` (`en` / `th`) ที่ spread `appCopy` และล็อกคีย์เท่ากัน 100% ด้วย `as const satisfies Record<Locale, HomeMessages>` |
| [`partners.ts`](./partners.ts) | [`partners.test.ts`](./partners.test.ts) | Catalog 20 ประเทศ (`partnerByCountry` รวม `thaiName`, พิกัด, สถาบัน), type guard `isPartnerCountry`, `institutionMapsQuery` และ `partnerMapUrl` |
| [`storyData.ts`](./storyData.ts) | [`storyData.test.ts`](./storyData.test.ts) | ข้อมูล `news` (`kind: 'news'`) และ `projects` (`kind: 'project'`, `funder`) แบบ discriminated union พร้อมคำแปล `en`/`th` และขนาดภาพจริง (`width`/`height`) |

---

## 2. สินทรัพย์ภาพ (`assets/`)

ภาพทั้งหมดใน `src/features/homepage/assets/` แปลงเป็น `.webp` พร้อมระบุ `width`/`height` จริงในโค้ดเพื่อป้องกัน CLS:
- Above-the-fold: `rice-field-sampling.webp` (`1440×1080`, `fetchPriority="high"`)
- Below-the-fold (`loading="lazy" decoding="async"`): `laboratory-research.webp`, `blog-safety-chart.webp`, `DetectionToPrediction.webp`, `Labpic.webp`, `blog-1.webp`, `blog-2.webp`, `blog-3.webp`

---

## 3. การทดสอบและการตรวจสอบ

```bash
cd frontend
bun run test -- src/features/homepage
bun run lint
```
