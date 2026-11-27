# แผนคัดและปรับโค้ด Legacy Frontend

คัด `frontend/src` และ `frontend/public` ของ Legacy มาเป็นสำเนาอ้างอิงหนึ่งชุด แล้วนำ JSX, ข้อความ, รูป และส่วนแสดงผลที่ยังใช้ได้มาปรับใน feature ที่เป็นเจ้าของ ใช้ Home, Hero และ Samples ที่ใช้งานอยู่เป็นฐานย้ายฟีเจอร์ต่อ เกณฑ์ตัดสินพฤติกรรมคือ Go API, สิทธิ์ และสเปกของ Rewrite ส่วนภาพ Playwright ใช้ตรวจหน้าตาและลำดับการใช้งาน [แผนรายหน้า](2026-11-25-legacy-frontend-migration.md) · [ภาพอ้างอิง](frontend-reference/README.md)

## ความคืบหน้า

[แผน Export สำหรับ Home, Dashboard และ Samples](export-home-dashboard-samples.md) ขยายจากงานนำร่องด้านล่างและกำหนดข้อมูล รูปแบบ และสิทธิ์ของแต่ละทางเข้า

- Internal Dashboard เปิดที่ `http://127.0.0.1:5174/dashboard` ใช้ Go v2 มีตัวกรองใน URL, KPI, แผนที่และอันดับจังหวัด, heatmap, co-contamination และ Weather ทางลัด CSV/XLSX ส่งต่อตัวกรองที่ Apply แล้วไปหน้า Export ข้อมูลรายตัวอย่าง

- Checkpoint ก่อนย้ายอยู่ที่ `0396730` บน `checkpoint/pre-legacy-frontend` งานย้ายอยู่ที่ `feat/legacy-frontend-migration` ใน `.worktrees/legacy-frontend-migration`
- Export เปิดทดสอบที่ `http://127.0.0.1:5174/samples/export` ผ่าน Docker preview ที่ใช้ Go API dev เดิม Playwright ดาวน์โหลด CSV/XLSX จริง ครอบคลุมข้อมูล 30 รายการข้ามหน้าและ 26 รายการตาม scope ของ Researcher A พร้อมตรวจ audit จาก PostgreSQL
- Production entry เปลี่ยนจาก 106.91 เป็น 107.10 kB gzip และ Home ยังไม่โหลด JavaScript ของหน้า Export
- Export ผ่าน typecheck, lint, build, 255 เทสที่ coverage 100% และ mutation รวม 94.58% คะแนนหน้า Export 100% และปุ่มดาวน์โหลด 92%

## 0. เตรียมสำเนาและเก็บ baseline

- [x] ดึงเฉพาะไฟล์ tracked จาก commit `a660f88266f258d20a99515981446b95ee169d15` รวม 171 ไฟล์ (ประมาณ 13 MiB) ไปไว้ใน `/tmp` ขอบเขตนี้เก็บโค้ด เทส และ assets ที่อ้างกัน ส่วน `.env`, lockfile, build config, `node_modules` และ `dist` อยู่นอกขอบเขต มีเฉพาะไฟล์ที่ผ่านการปรับและเทสแล้วเข้า `frontend/src` ของ Rewrite จึงมีแอปและ dependency tree สำหรับ production ชุดเดียว

```bash
set -o pipefail
legacy_repo=/home/Sinu/Work/Projects/agriscan/agriscan-pro
legacy_commit=a660f88266f258d20a99515981446b95ee169d15
legacy_snapshot=$(mktemp -d /tmp/agriscan-legacy-frontend.XXXXXX) &&
  git -C "$legacy_repo" archive "$legacy_commit" frontend/src frontend/public |
  tar -xf - -C "$legacy_snapshot" &&
  printf '%s\n' "$legacy_snapshot"
```

- [ ] เก็บ baseline จาก working tree ปัจจุบันก่อนแก้หน้าใด บันทึกผล typecheck/lint/unit/mutation, ขนาด JS gzip และจำนวน API requests บน Home กับ Samples จับภาพ Playwright ที่ 1440 × 1000 และ 390 × 844 เช็ก Hero, filter สด, sort ที่หัวตาราง, 25 แถวต่อหน้า, Customize, Sample Detail และดาวน์โหลด CSV ใช้ข้อมูล dev ที่ seed ไว้ ทดสอบอย่างน้อย Guest, Researcher A/B และ Administrator แยกผลเดิมจาก regression ในแต่ละงาน
- [ ] เมื่อคัดไฟล์ ให้ไล่ imports รวม `lazy()` และ assets แล้วระบุใน PR ว่าใช้ไฟล์ต้นทางกับ commit ไหนและลงที่ใดใน Rewrite ยก JSX หรือตรรกะการแสดงผลที่เข้ากับสเปกมาใช้งานจริง จากนั้นต่อ props ที่มีชนิดชัดเจน เปลี่ยน dependency ที่ผูกกับ Legacy และลบกิ่งที่หมดหน้าที่ก่อนรวมงาน

## 1. ลำดับย้ายทีละส่วน

เส้นทางต้นทางด้านล่างเริ่มที่ `frontend/src/` ของ Legacy และปลายทางเริ่มที่ `frontend/src/` ของ Rewrite

| ลำดับ | ต้นทางที่ใช้เป็นตัวตั้ง | งานใน Rewrite และเกณฑ์รับเฉพาะส่วน |
|---|---|---|
| 1. Export เป็นงานนำร่อง | `features/samples/components/SampleList.tsx` คัดส่วนเมนูเลือก CSV/XLSX และข้อความของ action | ขยาย `features/samples/samplesApi.ts` และการใช้เกณฑ์จาก `sampleCriteria.ts` ชุดเดียว เพิ่ม `/samples/export` เป็น route ที่ตรวจ `sample:export_records` ของตัวเอง เก็บ CSV เดิมที่หน้า Samples ตรวจ Bulk และ Filter ที่มีผลเกินหนึ่งหน้า, `404` เมื่อไม่มีผล, ได้ไฟล์จริงทั้งสองรูปแบบ และตรวจ audit ฝั่ง Go ด้วยบัญชี dev |
| 2. Import | `features/samples/components/UnifiedImportForm.tsx` คัดการจัดส่วน Create/Update, ปุ่มแม่แบบ และตัวเลือกไฟล์ | เพิ่ม `features/samples/ImportPage.tsx` และ `importApi.ts` ต่อ route `/samples/import` แยกสิทธิ์ตามโหมด reuse `shared/api/client.ts` ให้ส่ง `FormData` ผ่าน error parser เดิม ให้ Go อ่านไฟล์ต้นฉบับและตรวจ 20 MiB โหมด Create ต้อง Preview ก่อนยืนยัน Skip/Overwrite โหมด Update ส่งตรงได้และ Preview เป็นตัวเลือก ตรวจไฟล์เปลี่ยนระหว่าง Preview, เขียนบางแถวสำเร็จ, กดซ้ำ และผลที่ยังยืนยันไม่ได้หลังส่ง Commit |
| 3. Internal Dashboard | `components/surveillance/{DashboardFilterBar,KPICards,RegionalRiskRanking,CoOccurrenceHeatmap,UpSetPlot,ToxinDistributionChart}.tsx` คัดโครง filter, ตารางอันดับและโค้ดแสดงกราฟที่ใช้กับ v2 ได้ `RegionalRiskMap.tsx` ใช้เทียบ interaction | เริ่มที่ `features/dashboard/{InternalDashboard,DashboardFilters,DashboardSummary}.tsx` แล้วเพิ่ม Regional, Toxins, Co-contamination และ Weather ทีละส่วน ให้ `dashboardApi.ts` รับ DTO จาก Go และ Query key แยก session/scope ใช้ filter เมื่อกด Apply และทำ URL drill-down ให้แผนที่กับอันดับตรงกัน ตรวจผลลัพธ์ศูนย์ยังกรองได้, Weather ขัดข้องยังเห็น KPI และข้อมูล A/B แยกกัน แยกโหลดกราฟและ GeoJSON จาก route หลัก ตรวจที่มาและสิทธิ์ก่อนใช้ข้อมูลแผนที่ |
| 4. Public Dashboard | `lib/dashboardSnapshot.ts` ตรวจส่วนอ่าน checksum และการแสดงสถานะ stale `components/surveillance/` คัดส่วนแสดงผลที่รับข้อมูลสำเร็จรูป | เพิ่ม `features/dashboard/{PublicDashboard.tsx,snapshotApi.ts}` ครอบ v2 schema, checksum และ cache ตามสัญญา เปิดเส้นทาง Guest หลัง publisher ผ่าน privacy tests เท่านั้น ทดสอบทั้ง `<5`, complementary suppression, ค่า `null` เทียบกับ `0` และยืนยันว่า Guest เปิด Dashboard ได้โดยไม่มีคำขอ Analytics/Weather ภายใน |
| 5. เชื่อม Home และ Samples | `pages/Homepage.tsx`, `components/PartnerMap.tsx`, `constants/partners.ts` คัดเฉพาะข้อความ ภาพ หรือ markup ที่ยังขาดตามขอบเขต MVP | ใช้ `features/homepage/` ปัจจุบันเป็นฐาน และเก็บ `HeroBanner.tsx` ที่ทีมทำไว้ เพิ่มทางลัดไป route ที่เสร็จแล้วผ่าน `app/AppRoutes.tsx` และ Shell เดิม ส่วน `features/samples/` ใช้ filter/table/detail ปัจจุบันร่วมกับเครื่องมือ Import/Export ตรวจ TH/EN, ธีม, direct link และ Back จาก Detail คืน URL เดิม |

แต่ละแถวส่งได้ทีละงานย่อยตาม contract เดิม เริ่มจาก **เมนูเลือก format → test ตรวจ query, สิทธิ์และไฟล์ → ใช้ Go endpoint → ทดสอบผ่าน browser** สำหรับ Export และ **เลือกโหมด/แม่แบบ → เลือกไฟล์ → Preview → ยืนยัน/Commit → รายงานผล** สำหรับ Import เมื่อรูปแบบหน้า Export ผ่าน ให้นำวิธีคัด JSX และต่อ API ไปใช้กับงานถัดไป รายละเอียด URL, query, error codes และการวัดขนาดไฟล์อยู่ในแผนหลัก [API Contract](../APIContract/README.md) · [รายละเอียด Export](2026-11-25-legacy-frontend-migration.md#5-bulk-และ-filter-export) · [รายละเอียด Import](2026-11-25-legacy-frontend-migration.md#4-import-csvxlsx)

## 2. เกณฑ์คุณภาพก่อนนำแต่ละชิ้นเข้าโค้ดหลัก

| สิ่งที่ตรวจ | เกณฑ์ผ่าน |
|---|---|
| โครงสร้างและการอ่านโค้ด | `app → features → shared` มี Shell, Auth, transport และ locale ชุดเดียว ใช้ UI primitive ปัจจุบันก่อน Component รับข้อมูลกับ callback เท่าที่ใช้ แยกเฉพาะเมื่อมีขอบเขต state หรือ behavior จริง ใช้ guard clauses, JSX ลึกไม่เกิน 4 ชั้น, CSS เฉพาะ feature และลบ imports/classes/props ที่หมดหน้าที่ |
| TypeScript และ React | ใช้ strict flags ที่ repo เปิดอยู่ ตรวจ JSON ที่ boundary เป็น `unknown` แล้ว narrow ใช้ discriminated union สำหรับ Import และ async state ที่สลับสถานะ Locale TH/EN ใช้ชุดคีย์เดียวกัน ทุก timer, listener และ request มีขอบเขตและ cleanup |
| สิทธิ์และความถูกต้อง | ใช้ `permissions[]` และ Go API `/api/v1` ผ่าน client เดิม ตรวจสิทธิ์ของ list, import, export และ dashboard แยกกัน API เป็นเจ้าของ scope, parser, ผลนับ, กติกา `<LOD>` และไฟล์ส่งออก เก็บ `0.00001`, ศูนย์จริง และวันที่ว่างตามสัญญา คำขอ Commit มีการกันกดซ้ำ และผลตอบล่าช้าข้ามบัญชีต้องถูกทิ้ง |
| การใช้ dependency และ performance | เปลี่ยนส่วนที่เรียก Axios, Django auth, ExcelJS/Papa Parse และ client-side analytics ไปใช้ API/primitive ที่มีอยู่ ตรวจ React 19 และค่า bundle ก่อนรับ dependency ของกราฟเพิ่ม Home ต้องโหลดเฉพาะโค้ดที่ใช้เอง เปรียบเทียบ gzip ต่อ route, จำนวน request, เวลา Import/Export และหน่วยความจำกับ baseline ในสภาพแวดล้อมเดียวกัน |
| การทดสอบและการใช้งาน | เทส 1:1 ข้างไฟล์เจ้าของ พร้อม assertion happy path, error/denied และ boundary ใช้ thresholds ปัจจุบัน 100% statements/branches/functions/lines ต่อไฟล์และ mutation gate ≥90% ตรวจรายไฟล์ logic, hooks, guards และ interactive components ของงานที่ย้าย ตรวจผ่าน Playwright บน Docker กับ Go/PostgreSQL จริง ครอบคลุม desktop/mobile, TH/EN, light/dark, keyboard, loading, empty และ error |

ใช้ baseline ของรอบล่าสุดเป็นข้อมูลตั้งต้นเท่านั้น รอบ redesign มี mutation รวม 93.62% และ `AppLayout` กับ `SampleDisclosure` ต่ำกว่า 90% รายไฟล์ หากงานย้ายต้องแก้ไฟล์เหล่านี้ ให้วัดซ้ำและเพิ่ม assertion สำหรับพฤติกรรมที่ยังขาดในงานนั้น [Frontend AGENTS.md](../../frontend/AGENTS.md) · [Stryker config](../../frontend/stryker.config.mjs) · [Code Quality & Performance](../../.agents/rules/code-quality-and-performance.md)

รันจาก `frontend/` หลังจบแต่ละชิ้น

```bash
bun run typecheck && bun run lint && bun run build && bun run test && bun run test:mutation
```

ก่อนรวมงานให้รันจาก `backend/` โดยใช้ PostgreSQL 16 ของสภาพแวดล้อมทดสอบ เกณฑ์ผ่านคือ coverage 100.0% และ lint 0 issues

```bash
go test -race -coverprofile=coverage.out ./... &&
  go tool cover -func=coverage.out &&
  golangci-lint run ./...
```

ทดสอบ Docker preview ของโปรเจกต์ผ่าน Caddy ที่ `http://127.0.0.1:5173` ตรวจ deep link, API และการดาวน์โหลดด้วยบัญชี dev และ fixture ชุดเดียวกับ baseline

## 3. จุดหยุดและการย้อนกลับ

| ความเสี่ยง | เงื่อนไขเปิดใช้และทางย้อนกลับ |
|---|---|
| Import หรือ Export ถูกผูกใต้สิทธิ์ดู Samples | ก่อนเปิดลิงก์ ต้องผ่าน direct URL ของบัญชีที่มีเฉพาะ action นั้นและบัญชีที่ไม่มีสิทธิ์ ถ้าไม่ผ่าน ให้ย้อนชุด route/UI ของงานนั้น รุ่นก่อนยังเปิด Samples และส่งออก CSV ได้ตามสิทธิ์เดิม |
| Import ขาดการตอบกลับหลังเริ่มเขียน | ปล่อยเมื่อเห็นผลต่อแถวและมีขั้นตอนตรวจรายการล่าสุดก่อนส่งซ้ำ หากพบการเขียนผิดให้หยุดใช้ route UI รอบนั้นและตรวจผลในฐานทดสอบแยก การย้อน build ย้อนเฉพาะ frontend |
| Dashboard แสดงผลผิดหรือโหลดหนัก | เปิดแต่ละส่วนเมื่อ DTO และ performance ผ่าน วาง Internal และ Public แยกกัน หากหน้าภายในผิดให้ย้อน route/chunk รอบนั้น หาก Public พบข้อมูลถูกปกปิดหลุด ให้หยุดเสิร์ฟ v2 ตามลำดับ cutover และย้อนหน้าเว็บกับ URL ไปพร้อมกัน [Snapshot cutover](../TechStack/Infrastructure.md#snapshot-cutover) |

ผู้ดูแลแต่ละรอบใช้ผล Playwright, ผล quality checks และ diff ของ route เป็นเกณฑ์รวมงาน เก็บจุดย้อนกลับเป็น changeset ต่อ feature เพื่อให้แก้หรือย้อนส่วนที่มีปัญหาได้โดยไม่ต้องสลับทั้งแอปกลับไปใช้ Legacy
