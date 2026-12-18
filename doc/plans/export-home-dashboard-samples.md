# แผน Export สำหรับ Home, Dashboard และ Samples

ให้ผู้ใช้เริ่มดาวน์โหลดจากสามหน้า โดยระบุให้ชัดว่าไฟล์เป็นข้อมูลรายตัวอย่างหรือยอดสรุป ใช้ `/samples/export` และ Go Export API ที่มีอยู่เป็นฐานสำหรับข้อมูลรายตัวอย่าง ส่วน Dashboard เพิ่มไฟล์ตามข้อมูลสรุปที่มีสิทธิ์เข้าถึง แผนนี้ตีความ Export ว่าเป็นการดาวน์โหลดข้อมูลจากหน้าแอป [User Story Export](../UserStory/Export.md) · [สิทธิ์และขอบเขต](../PermissionMatrix/README.md)

## ขอบเขตของแต่ละหน้า

| หน้า | สิ่งที่ผู้ใช้ทำได้ | ข้อมูล รูปแบบ และสิทธิ์ |
|---|---|---|
| **Home** | เพิ่มส่วน **ดาวน์โหลดข้อมูล** ใต้ Hero เดิม แสดงลิงก์ **ส่งออกข้อมูลตัวอย่าง** และ **ดาวน์โหลดข้อมูลสรุปสาธารณะ** ตามความพร้อมของปลายทาง | ลิงก์แรกไป `/samples/export` เมื่อมี `sample:export_records` เปิดด้วยขอบเขตของบัญชี อีกลิงก์ไปส่วนดาวน์โหลดใน Public Dashboard เมื่อ Snapshot v2 พร้อม เปิดได้สำหรับ Guest |
| **Dashboard ภายใน** | เมนู **ดาวน์โหลดสรุป Dashboard** และทางลัด **ส่งออกรายการตัวอย่างตามตัวกรองนี้** | สรุปเสนอ CSV รายส่วนและ XLSX หลายชีตจากข้อมูลสรุปที่ Go คำนวณ ส่วนทางลัดรายการใช้ CSV/XLSX เดิมและต้องมี `sample:export_records` โดยตรวจขอบเขตนี้แยกจาก Dashboard |
| **Dashboard สาธารณะ** | เมนู **ดาวน์โหลดข้อมูลที่เผยแพร่** แสดงรุ่นและวันที่ข้อมูล | JSON ของ Snapshot v2 และ CSV รายส่วนจาก snapshot เดียวกัน ค่า `null` ที่ปกปิดเป็นช่องว่าง ตัวเลข `0` ยังคงเป็น `0` ทุกบทบาทที่เปิดมุมมองสาธารณะได้ไฟล์ชุดเดียวกัน |
| **Samples List / Detail** | รายการส่งออกทั้งหมดในสิทธิ์หรือตามตัวกรองทุกหน้า รายละเอียดส่งออกเฉพาะรหัสที่เปิด | ใช้ Go Export CSV (UTF-8 BOM) / XLSX และ `sample:export_records` ทุกทางเข้า การเลือกหลายแถวเพิ่มได้หลังสัญญาระบุรหัสผ่านกรณี comma และอักขระพิเศษ |

สถานะใน branch `feat/legacy-frontend-migration` คือ Samples List และ Detail รองรับ CSV/XLSX ผ่าน `/samples/export` และ Home มีทางเข้าตามสิทธิ์แล้ว ทดสอบดาวน์โหลดจริงและ audit ของไฟล์หนึ่งตัวอย่างบน preview พอร์ต 5174 Internal Dashboard เปิดแล้วพร้อมทางลัดส่งออกตัวอย่างตามตัวกรอง แต่ไฟล์สรุปภายในยังต้องยืนยันสิทธิ์ และการดาวน์โหลดสาธารณะขึ้นกับ publisher ของ Public Snapshot v2 [ความคืบหน้าปัจจุบัน](legacy-frontend-code-reuse.md#ความคืบหน้า) · [Route ปัจจุบัน](../../frontend/src/app/AppRoutes.tsx) · [Snapshot](../../backend/internal/snapshot/README.md)

## 1. ทำ Samples ให้ครบ แล้วเชื่อมทางลัดจาก Home

- [x] ใช้ `SampleExportPage.tsx`, `SampleExportButton.tsx`, `samplesApi.ts` และ `sampleCriteria.ts` ต่อจากของปัจจุบัน เพิ่มการทดสอบว่า filter และ sort ที่มีผลถูกส่งไปครบ ข้อมูลครอบคลุมทุกหน้าโดยตัด `page` และ `page_size` ปุ่ม Export ยังทำงานเมื่อผู้ใช้มีสิทธิ์ Export อย่างเดียว และใช้ปุ่มกลับรายการเฉพาะผู้ที่เปิดรายการได้
- [x] เพิ่มตัวระบุแบบ `sample_id=<id>` ซ้ำได้ใน Go Export handler สำหรับ Detail และการเลือกแถว โดยคง `sample_ids` เพื่อความเข้ากันได้กับ caller เดิม กำหนดจำนวนรหัสสูงสุดผ่าน config และปฏิเสธเมื่อส่งทั้งสองรูปแบบมาพร้อมกัน หรือเมื่อระบุรหัสว่าง ใช้ค่า `URLSearchParams.append()` ต่อรหัสเพื่อคง comma, `+`, `/`, `.`, `..` และภาษาไทย ตัดสินรายการที่ส่งออกและตรวจ scope ใน Go ใช้แนวทดสอบเดิมของ store จริง หากมีรหัสนอกขอบเขตให้คืน `403` ก่อนเริ่มส่งไฟล์
- [x] เพิ่ม action **ส่งออกตัวอย่างนี้** ใน `SampleDetailPage.tsx` เปิดตัวเลือก CSV/XLSX โดยใช้ ID จากหน้าที่โหลดสำเร็จ คง Bulk/Filter เป็นทางหลักสำหรับชุดใหญ่
- [ ] หากเพิ่มการเลือกหลายแถวในงานต่อยอด ให้รีเซ็ต selection เมื่อเปลี่ยน filter หรือ scope และระบุจำนวนที่เลือกให้ชัด
- [x] เพิ่มส่วนดาวน์โหลดใน `features/homepage/HomePage.tsx` และข้อความ TH/EN ใน `features/homepage/copy.ts` ส่งลิงก์ที่ตรวจสิทธิ์แล้วจาก `app/AppRoutes.tsx` ตามแนว Shell เดิม ให้ Home โหลดเฉพาะ UI ของตัวเอง และเริ่มคำขอ Export หลังผู้ใช้เลือกดาวน์โหลดจากหน้าปลายทาง
- [ ] เทส Import → Detail → Export ด้วยข้อมูลล่าสุด ตรวจ `0.00001`, ศูนย์จริง, `<LOD`, วันที่ว่าง, ข้อความไทยและ comma/quote คงรูปตามสัญญา Go ตรวจไฟล์จริงทั้งสองรูปแบบและ audit ที่บันทึก actor, scope, filters, format และจำนวนรายแถว [สเปก Sample Export](../UserStory/Export.md) · [Go Export](../../backend/internal/export/README.md)

## 2. เพิ่ม Export บน Dashboard ภายใน

- [ ] เริ่มเมื่อหน้า Internal Dashboard โหลดและแสดงข้อมูลจริงจาก `GET /api/v1/dashboard` ได้ รุ่นแรกของรายงานสรุปเสนอให้ใช้ `dashboard:view_internal` และ scope ของ action นั้น เพราะมีเฉพาะข้อมูลที่หน้าจอแสดงได้อยู่แล้ว ขอให้ทีมยืนยัน policy นี้ก่อนเปิดปุ่ม เนื่องจาก User Story ปัจจุบันระบุสิทธิ์ดูสรุปเท่านั้น หากต้องการสิทธิ์หรือ audit แยก ให้ตกลง policy และอัปเดต Permission Matrix ก่อนส่งงาน กลุ่มที่ดู Dashboard ได้แต่ไม่มี `sample:export_records` ต้องเรียก Sample Export ไม่ได้
- [ ] สร้าง `GET /api/v1/dashboard/export?format=csv|xlsx` ใน `backend/internal/dashboard/` ใช้ typed filter และ service คำนวณ v2 ชุดเดิม เพิ่ม writer พร้อมเทสคู่กัน ให้ CSV เลือก `section` จากรายการที่อนุญาตและให้ XLSX มีชีต Metadata, KPI, Regions/Provinces, Commodities, Toxins, Heatmap และ Co-contamination ระบุ filter, scope และเวลาสร้างไฟล์ ส่งออกค่าจากการอ่านข้อมูลตอนสร้างรายงาน จึงอาจต่างจากหน้าจอหากฐานเปลี่ยนระหว่างสองคำขอ ให้เทียบความตรงกันโดยใช้ dataset คงที่
- [ ] เพิ่ม CSV สำหรับ Weather ที่ `WeatherPanel.tsx` จากผล weather ของตัวกรองที่แสดงอยู่ คงสถานที่ วันจริง สถานะ fresh/stale และหน่วย 4 พารามิเตอร์ เมื่อ Weather ใช้ไม่ได้ยังดาวน์โหลดสรุปหลักได้ ระบุใน Metadata ว่า Weather ดาวน์โหลดเป็นไฟล์แยก การกด Export สรุปหลักไม่เริ่มคำขอ NASA POWER เพิ่ม
- [x] ส่งต่อเฉพาะตัวกรองที่ Apply แล้ว `region`, `province`, `sub_type`, `from`, `to` ไป `/samples/export` ผ่าน URL แบบมีชนิดชัดเจน ใช้ค่าว่างสำหรับ All Time เพื่อรวม Sample ที่ไม่มีวันที่เก็บ การ drill-down จังหวัดจากแผนที่ต้องเปลี่ยน URL ที่ใช้ส่งออกด้วย ถ้าขอบเขต Dashboard และ Sample Export ต่างกันให้แสดงขอบเขตไฟล์ที่หน้า Export ก่อนดาวน์โหลด
- [ ] เพิ่มการดาวน์โหลดสรุปและลิงก์ส่งออก Sample ใน `frontend/src/features/dashboard/InternalDashboard.tsx` รักษาขอบเขต `app → features → shared` ให้ app ประกอบ URL ที่ข้าม feature ย้าย lifecycle ดาวน์โหลดที่ใช้ร่วมจริงไป `shared/` เมื่อมี caller ที่สอง ให้ transport เดิมดูแล auth header, RFC 9457 และการยกเลิกคำขอ ส่วนข้อความเกี่ยวกับ Scope, XLSX limit และชุดว่างอยู่ที่ feature เจ้าของ
- [ ] ทดสอบ KPI ตาม Go contract รวม Sample ที่ไม่มีผลตรวจและนับ Positive เพียงครั้งเดียวเมื่อมีสารบวกหลายตัว ให้ Dashboard ที่ได้ศูนย์ยังปรับตัวกรองได้ แยกยอดศูนย์ในรายงานสรุปจาก `404 NO_RECORDS_TO_EXPORT` ของไฟล์รายตัวอย่าง และวัดการดาวน์โหลด XLSX/CSV ผ่าน proxy จริงที่ขนาดใช้งานของแล็บ [Dashboard v2](../APIContract/README.md#dashboard-counts)

## 3. เปิดดาวน์โหลด Public Dashboard และเชื่อม Home สาธารณะ

- [ ] เปิดส่วนดาวน์โหลดหลัง publisher และหน้า Public Dashboard อ่าน Snapshot v2 ที่ตรวจ checksum แล้ว ให้ Home ลิงก์ไป `/dashboard?view=public#downloads` เมื่อ route พร้อม และให้มุมมอง Public ใช้งานได้แม้ล็อกอินอยู่หรือ Go API ภายในขัดข้อง
- [ ] ดาวน์โหลด JSON จาก snapshot รุ่นเดียวกับหน้าจอ และสร้าง CSV ของ KPI, พื้นที่, สินค้า, สารพิษ, heatmap, co-contamination หรือ weather เฉพาะส่วนที่ snapshot อนุญาต ใช้ projection แบบ allowlist ต่อส่วน คงวันที่ snapshot และหน่วยในไฟล์ แปลง CSV จากชุดข้อมูลที่ตรวจ schema แล้วและ escape ข้อความสำหรับ spreadsheet แบบเดียวกันทุกส่วน
- [ ] ใช้ข้อมูลหลัง suppression กับไฟล์ทุกชนิด รวมถึงหัวตาราง พิกัดหรือชื่อสถานที่ และ metadata กรณีชุดเผยแพร่ว่างให้แสดงสถานะไม่มีข้อมูลและงดไฟล์ที่ไม่มีข้อมูลให้ใช้ ทดสอบกลุ่ม 4 รายการ, complementary suppression, กลุ่ม 8 รายการที่มีผลบวก 2, กลุ่มที่ถูกปกปิดทั้งหมด และความต่างระหว่าง `null` กับ `0` ตรวจทั้งเนื้อหาไฟล์และ network requests ของ Guest [Public privacy contract](../APIContract/README.md#public-privacy) · [Snapshot cutover](../TechStack/Infrastructure.md#snapshot-cutover)

## เกณฑ์ตรวจรับและลำดับส่งงาน

| ตรวจรับ | ผลที่ต้องได้ |
|---|---|
| Home และการนำทาง | Guest ไปส่วนข้อมูลสาธารณะได้เมื่อพร้อม ผู้ถือ export-only ไปหน้า Export รายตัวอย่างได้ ทั้งสามหน้าใช้คำเรียกไฟล์ต่างกันชัดเจน และ direct URL ตรวจสิทธิ์จริง |
| ตารางและตัวกรอง | เริ่มจากหน้า 2 ที่แสดงเพียงส่วนเดียว ไฟล์ Filter ต้องมีข้อมูลครบทั้งชุด Back คืน filter, sort, page และ page size เดิม รายการที่ส่งออกจาก Detail มีรหัสเดียวตรงต้นทาง |
| Scope และข้อมูล | Researcher A/B เห็นเฉพาะข้อมูลของตัวเองตาม action, Administrator ได้ทั้งแล็บ, Dashboard-only ส่งออก raw Sample ไม่ได้, Public file ไม่มี Sample ID หรือข้อมูลที่ใช้ย้อนหากลุ่มปกปิดได้ |
| ไฟล์และสถานะ | เปิดอ่าน CSV/XLSX/JSON ที่ดาวน์โหลดจริง ตรวจ filename, MIME, BOM, จำนวนแถว, ตัวเลข และข้อความไทย ทดสอบ timeout, 401/403/404, 429, response ขาดกลางทาง และ XLSX ถึงเพดาน ป้องกันการกดซ้ำและยกเลิกงานเมื่อเปลี่ยน session |
| Browser และ performance | Playwright ผ่าน Docker/Caddy กับ PostgreSQL dev ครอบคลุมสองภาษา มือถือ/เดสก์ท็อป และคีย์บอร์ด เทียบ JS gzip และคำขอจาก Home กับ baseline วัดเวลาเริ่มดาวน์โหลด เวลารวม และหน่วยความจำของไฟล์ขนาดจริง |

ส่งงานเป็นสามชุดตามลำดับ **Samples + ทางลัด Home ตามสิทธิ์ → Internal Dashboard → Public Dashboard + ทางลัด Home สาธารณะ** แต่ละชุดมีเทส 1:1 และจุดย้อนแยกตาม commit ก่อนเปิดลิงก์ ใช้ `bun run typecheck`, `bun run lint`, `bun run build`, `bun run test`, `bun run test:mutation` และ Go race/coverage/lint ตามเกณฑ์ repo ทดสอบที่ migration preview ก่อนนำเข้า branch หลัก [Frontend AGENTS.md](../../frontend/AGENTS.md) · [แผน migration](legacy-frontend-code-reuse.md)
