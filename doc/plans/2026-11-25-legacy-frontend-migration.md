# แผนย้าย Frontend จาก AgriScan Pro Legacy

ย้ายการใช้งาน Homepage, Dashboard, Import และ Export มาสู่ AgriScan Pro Rewrite พร้อมหน้า Samples ที่ใช้ร่วมกัน อ้างอิง legacy เพื่อเก็บพฤติกรรมและกรณีทดสอบ ใช้ข้อสรุป Q1–Q7 และสัญญา Go API ของ rewrite ตัดสินเมื่อสองฝั่งต่างกัน

ใช้ React 19, TypeScript strict, Bun, Vite และ Tailwind v4 ตามโครง `app → features → shared` เพิ่ม React Router v7, TanStack Query v5, Recharts และ Zod เมื่อเริ่มงานที่ใช้จริงตาม Frontend Tech Stack ใช้ App Shell เดียว, native `fetch` และ `/api/v1/...` สำหรับงานภายใน ส่วน Public Dashboard อ่าน Snapshot v2 จากปลายทาง static ของตัวเอง

[บันทึกส่งต่อ](../agent.md) · [ข้อสรุป Q1–Q7](../UserStory/USER_STORIES.md#open-decisions) · [API Contract](../APIContract/README.md) · [Permission Matrix](../PermissionMatrix/README.md) · [Frontend Tech Stack](../TechStack/Frontend.md) · [Frontend AGENTS.md](../../frontend/AGENTS.md)

ภาพจาก Playwright บน Docker ใช้กำหนดลำดับข้อมูลและตำแหน่งปุ่มหลักของแต่ละหน้า โดยมีภาพ rewrite ปัจจุบันเป็นฐานของ Homepage และภาพจาก legacy สำหรับ Dashboard, Samples, Import และ Export [ชุดภาพและเป้าหมายสำหรับแต่ละหน้า](frontend-reference/README.md)

เริ่มงานจาก [แผนคัดและปรับโค้ด Legacy ให้เข้ากับฐานปัจจุบัน](legacy-frontend-code-reuse.md) ซึ่งกำหนดซอร์สที่จะใช้ งานที่ทำไปแล้ว ลำดับย้าย และเกณฑ์ผ่านของแต่ละชิ้น ส่วนด้านล่างเก็บรายละเอียด API และกรณีตรวจรับของแต่ละหน้า

## สิ่งที่ตรวจพบจากสอง repository

อ่าน legacy ที่ `/home/Sinu/Work/Projects/agriscan/agriscan-pro` (`a660f88`) และ rewrite ที่ `ab52538` เส้นทาง legacy ในตารางอ้างจาก `frontend/src/` ของ repository เดิม

| งาน | พฤติกรรมและที่มาใน legacy | ขอบเขต rewrite |
|---|---|---|
| Homepage | `pages/Homepage.tsx`, `pages/CoEGfsPage.tsx`, `components/Header.tsx`, `components/LoginModal.tsx`, `components/PartnerMap.tsx` มี Hero, highlights, ข่าว/โครงการ, partner map, หน้า CoE-GFS, CMS และปุ่ม Prediction บาง URL เด้งกลับหน้าแรก | ใช้ `features/homepage/` ที่มีอยู่สำหรับเนื้อหาแนะนำและภาพที่ใช้จริง เก็บ TH/EN, Dashboard, Sign in และทางลัดตามสิทธิ์ Q6 เลื่อน CMS และตัดหน้าประชาสัมพันธ์แยก, Prediction และลิงก์ไปปลายทางเดิมออกจาก MVP |
| Internal Dashboard | `components/surveillance/SurveillanceDashboard.tsx` รวม filter, KPI, แผนที่/อันดับ, commodity/toxin analytics, heatmap, Co-contamination และ NASA POWER กับ EU risk, simulation และ LLM summary กรองได้ศูนย์แล้ว filter หาย | ย้าย analytics ที่มีใน v2, province drill-down, All Time และสภาพอากาศ ใช้ `Positive Samples` จาก API ตัด threshold, risk level, simulation, LLM summary, trend/delta ที่ไม่มีข้อมูล และตัวเลขคำนวณซ้ำจาก `lib/sampleAnalytics.ts` |
| Public Dashboard | `lib/dashboardSnapshot.ts` อ่าน v1, ตรวจ manifest/checksum, เก็บ cache และแจ้ง stale ส่วน `SurveillanceDashboard.tsx` ผสม public, internal และ fallback | แชร์ส่วนแสดงผลที่รับ DTO ชัดเจน แยกแหล่งข้อมูล, query cache และสิทธิ์ ใช้ Snapshot v2 เท่านั้น ทดสอบจุดรั่วของ legacy ที่ heatmap และ co-contamination กลับไปใช้กลุ่มเล็กเมื่อทุกกลุ่มถูกปกปิด |
| Samples | `features/samples/components/{SampleList,SampleTable,SampleDetailModal,MycotoxinResults}.tsx` มีค้นหา, กรอง, สถานะ, รายละเอียดและผลตรวจ พร้อม watchlist, CRUD, investigation, approval, timeline และปุ่มสร้าง/ลบข้อมูลทดสอบ | ย้าย list/detail แบบอ่านอย่างเดียวและ server pagination ให้รองรับ Import/Export แยกสิทธิ์แต่ละงาน Watchlist, การแก้มือ, approval, investigation, timeline และเครื่องมือ test records อยู่นอก MVP รวมถึง `/users`, profile/settings/activity/notifications และ `/doc` ของระบบเดิม |
| Import | `UnifiedImportForm.tsx`, `lib/dataImport.ts`, `lib/api.ts` แปลง XLSX เป็น CSV, เดาหัว LC-MS/MS, ทำ CSV template ฝั่ง browser และบางเส้นทาง presign/upload/poll หรือ upsert อัตโนมัติ | ใช้แม่แบบและ parser Go, ส่งไฟล์เดิมแบบ multipart, Preview/Commit ตามโหมด, ถามก่อน overwrite หรือ skip และแสดงผลรายแถว ยกเลิกการพึ่ง CSV/XLSX parser ฝั่ง browser และ workflow ของ Django |
| Export | `SampleList.tsx` สร้างไฟล์ใน browser จาก `filteredSamples` ขาดผลตรวจบางส่วน ค่าว่าง/ภาษาไทย/quote มีปัญหา และตรวจเพียงว่าล็อกอิน | ให้ Go ส่งไฟล์ข้อมูลล่าสุดพร้อม audit, รองรับ Bulk/Filter ทุกหน้าและ CSV/XLSX, คุมด้วย action ส่งออกและ scope ของเซิร์ฟเวอร์ |

ฐาน rewrite ปัจจุบันมี Home และ Hero, App Shell, Auth, ตัวอ่าน RFC 9457, `/samples`, `/samples/detail?sample_id=...` และปุ่มส่งออก CSV ตามตัวกรองบนหน้า Samples แล้ว หน้า Import, เครื่องมือ Bulk/Filter Export แบบ CSV/XLSX และ Dashboard ยังไม่เปิดใน Router ฝั่ง Go มี API สำหรับ auth, samples, ingestion, export, dashboard และ weather ส่วน `internal/snapshot` ยังมี README และตัวรวมข้อมูลใน `dashboard/aggregator.go` ใช้กับ Dashboard ภายใน จึงต้องมี publisher ที่ผ่านกติกาเผยแพร่ก่อนเปิด Public Dashboard

[AppRoutes.tsx](../../frontend/src/app/AppRoutes.tsx) · [Samples API client](../../frontend/src/features/samples/samplesApi.ts) · [Go route wiring](../../backend/cmd/agriscan/main.go) · [Snapshot](../../backend/internal/snapshot/README.md) · [Backup](../../backend/internal/backup/README.md)

## ความเสี่ยงที่ต้องแก้จากแผนเดิม

| ลำดับ | ปัญหาที่พบ | การเปลี่ยนในแผน |
|---|---|---|
| P0 | Sample ID `import` หรือ `export` ชนหน้าเครื่องมือ `export` ยังชน Go endpoint จริง และ browser normalize `.`/`..` แม้ผ่าน `encodeURIComponent` | ใช้ URL รายละเอียดแบบ query string ทั้ง frontend และ canonical Go endpoint คง Go path เดิมสำหรับ caller ที่ใช้อยู่ ทดสอบ round-trip ของ ID จริงก่อนขึ้น UI |
| P0 | Refresh แปลงทุกข้อผิดพลาดจาก DB เป็น `401 INVALID_TOKEN` แล้วลบ cookie ขณะที่แผนเดิมคาดว่าแยกเหตุขัดข้องได้ และหลายคำขออาจ replay งานที่เปลี่ยน state | แก้สัญญาข้อผิดพลาดฝั่ง API และให้ AuthProvider คุมการ refresh หนึ่งครั้งต่อ session ที่ยังใช้งาน ป้องกัน response เก่าข้ามบัญชี แยก policy สำหรับ Query และคำขอที่มีผลข้างเคียง |
| P0 | Go Import เขียนทีละแถว การหยุดหรือ timeout ฝั่ง browser หลังส่ง Commit อาจเกิดหลังเขียนบางแถวแล้ว และ Preview โหมด update เพิ่มการอัปโหลด/อ่านไฟล์ทั้งชุดอีกรอบ | `create` ใช้ Preview บังคับตามสัญญา `update` Commit โดยตรงและให้ Preview เป็นเครื่องมือตรวจไฟล์ตามต้องการ แยกผลสรุปจริงจากผลที่ยังยืนยันไม่ได้ |
| P0 | สเปก Public v2 มี nullable fields และการปกปิดที่สัมพันธ์กัน แต่ DTO ภายในใช้ตัวเลขและชื่อจริง การใช้ component หรือ fallback แบบ legacy ทำข้อมูลปะปนได้ | Public/ Internal มี parser, query และหน้าของตัวเอง แชร์เฉพาะกราฟที่รับข้อมูลที่ render ได้แล้ว ทดสอบ privacy ที่ JSON จาก publisher และที่หน้าเว็บ |
| P1 | Browser ต้องรออ่าน Blob ทั้งไฟล์แม้ Go stream ส่วน Go ตอบ HTTP 200 ตอนเริ่มส่งไฟล์และเขียน Audit Log ทีหลัง | ทดสอบหน่วยความจำและเวลาเริ่มส่งไฟล์ผ่าน proxy ด้วยชุดข้อมูลตามขนาดงาน ยืนยันการอ่าน body จบและตรวจ audit จาก DB แยกกัน |
| P1 | Go Dashboard ดึง Sample ที่ตรงเงื่อนไขทั้งหมดเข้า memory แล้วจัดกลุ่มและนับคู่สาร ความซับซ้อนต่อแถวเพิ่มตามจำนวนสารบวก การยิงตามทุก input change จะขยายต้นทุนนี้ | ส่ง query จากตัวกรองที่ยืนยันแล้วเท่านั้น ทำ lazy loading กราฟ/แผนที่ และวัดเวลา/หน่วยความจำ Go ตามขนาดข้อมูลกับจำนวนสาร ก่อนเลือกแก้ SQL หรือ aggregator |

[Samples API](../../backend/internal/samples/handler.go) · [Refresh handler](../../backend/internal/auth/handler.go) · [Import commit](../../backend/internal/ingestion/service.go) · [Export service](../../backend/internal/export/service.go) · [Dashboard store](../../backend/internal/dashboard/store.go) · [Dashboard aggregator](../../backend/internal/dashboard/aggregator.go)

การตรวจแผนรอบนี้ยืนยันด้วย `URL` และ `net/http.ServeMux` แบบแยกว่าลำดับ match เลือก Export สำหรับ `/api/v1/samples/export` และ query string คืน Sample ID เดิมครบทั้ง 9 กรณีพิเศษที่อยู่ในแผน การตรวจผ่านแอปจริงยังอยู่ในกรณีตรวจรับด้านล่าง

## ขอบเขตของแต่ละชั้น

- `app/` เป็นเจ้าของ routes, Shell, action guards และการเลือก Public/Internal ก่อนโหลดข้อมูล feature ให้ AuthProvider เป็นเจ้าของ session ส่วน Query Client เป็นเจ้าของ cache ฝั่ง server state ใช้ app composition สำหรับงานข้าม feature เช่น invalidate หลัง Import เก็บ private cache ใน memory และกำหนดอายุผลตามความถี่ที่ข้อมูลเปลี่ยนเพื่อให้กลับไปตัวกรองเดิมได้โดยไม่ดึงซ้ำทันที
- `features/samples/` ใช้ `sampleCriteria.ts` เก็บตัวกรองที่ทั้ง List และ Export ใช้ร่วมกัน ส่วน Import เป็น form และสถานะของงานนำเข้า แยก component จาก page เมื่อมีขอบเขต UI/พฤติกรรมที่ทดสอบแยกได้ เช่น หน้ายืนยันรหัสซ้ำหรือรายงานผล ใช้หน้าเดียวควบคุมการเปลี่ยนสถานะและคำขอของงานนั้น
- `features/dashboard/` ให้หน้า Internal เป็นเจ้าของตัวกรองและ analytics/weather queries ให้หน้า Public เป็นเจ้าของ snapshot reader กราฟและตารางรับ props ที่พร้อม render และใช้ native HTML สำหรับตัวกรอง/รายละเอียด ย้ายของเข้า `shared/` เมื่อมีผู้เรียกข้าม feature จริง
- เก็บ URL เป็นแหล่งของตัวกรองที่ใช้จริงและแชร์ได้ เก็บ draft เฉพาะช่องที่ต้องรอ submit ใช้ค่า API สำหรับ server state และ derive ส่วนที่ใช้แสดงตอน render เก็บ code ที่เรียกอยู่จุดเดียวใกล้เจ้าของและวางเทสข้างไฟล์ตามกติกา frontend

[Frontend AGENTS.md](../../frontend/AGENTS.md)

## 1. เส้นทาง สิทธิ์ และ API transport

| URL | พฤติกรรมและสิทธิ์ |
|---|---|
| `/` | หน้าแรกสาธารณะ มี Dashboard และ Sign in ทางลัดงานแล็บแสดงเมื่อมี Action ของงานนั้น |
| `/dashboard` | Guest อ่าน v2 ผู้ใช้ที่มี `dashboard:view_internal` เห็นภายใน ผู้ใช้ที่มีเพียง `dashboard:view_public` เห็นสาธารณะ เปิด Guest view ได้แม้การ refresh session ล้มเหลวแบบ network/503 |
| `/samples` และ `/samples/detail?sample_id=...` | ใช้ `sample:view_list_detail` แสดงเข้าสู่ระบบเมื่อเป็น Guest, ปฏิเสธสิทธิ์เมื่อขาด Action หรือ scope และแยกไม่พบ Sample จากปฏิเสธสิทธิ์ |
| `/samples/import` | เปิดได้เมื่อมี `sample:import_create` หรือ `sample:import_results` แสดงเฉพาะโหมดที่ทำได้ |
| `/samples/export` | เปิดได้เมื่อมี `sample:export_records` ใช้ตัวกรองชุดเดียวกับ Samples และรองรับรับตัวกรองต่อจากหน้ารายการ ผู้ถือ export อย่างเดียวเข้าถึงเครื่องมือได้โดยไม่โหลดรายการ |
| URL อื่น | หน้า 404 ที่มีทางกลับและสอดคล้องกับภาษา/ธีม โดยเฉพาะลิงก์ legacy ที่เคย redirect เงียบ |

- [ ] เพิ่ม `frontend/src/app/AppRoutes.tsx` กับ `AppRoutes.test.tsx` แล้วประกอบ Router, Query Client และ feature pages ใน `App.tsx` ใช้ Shell เดียว ให้ Homepage โหลดเฉพาะโค้ดของหน้าและ Shell ส่ง callback การซ่อน Header ให้ Homepage พร้อม cleanup ให้ Header เปิดเมื่อเข้า deep link และให้ Hero/route guard เปิด Sign in ผ่าน Shell ทดสอบ Back/Forward, reload, 404, focus, skip link และ `/#...` จากหน้าภายใน
- [ ] ขยาย `frontend/src/features/auth/{auth.ts,AuthProvider.tsx,SignInDialog.tsx}` และเทสคู่กัน โหลด `/api/v1/auth/me` ครั้งเดียวเมื่อยืนยัน session จาก boot/login/refresh ใช้ `permissions[]` จากผลยืนยัน ให้ AuthProvider แชร์ in-flight refresh และเก็บตัวระบุรอบ session ใน memory เพื่อทิ้งผล refresh/`me` เก่าหลัง logout หรือเปลี่ยนบัญชี จัดลำดับ login/logout กับ refresh ที่แก้ cookie เพราะการทิ้งผล React อย่างเดียวกัน `Set-Cookie` ที่ตอบช้าไม่ได้ เมื่อ user หรือ scope เปลี่ยนให้ abort และล้าง private queries และปิด UI ที่ค้าง Query key ระบุ session, scope และตัวกรองที่ normalize แล้ว ใช้ access token ผ่านตัวเรียก API และเก็บเฉพาะใน memory ทดสอบ 401 พร้อมกันหลายคำขอ, logout ระหว่าง refresh, StrictMode, user A → B, cookie หลัง reload และ OAuth กลับ `pathname + search`
- [ ] แยก invalid/revoked/missing token จากความล้มเหลวของ store ใน `backend/internal/auth/{service,handler}.go` กับเทสคู่กัน ตรวจสัญญาทั้ง Refresh และ Bearer middleware ให้ store error ที่เกิดชั่วคราวคืน `503` และคง refresh cookie ไว้สำหรับลองใหม่ ส่วน user ที่หาไม่พบ ถูกปิด หรือ token เสีย/เพิกถอนให้คืน `401` ตรวจ headers/cookie และอัปเดต `doc/APIContract/README.md` ในรอบ implementation UI แสดงสถานะ auth ขัดข้องพร้อมปุ่มลองใหม่ที่หน้า private ส่วน Public Dashboard ยังใช้งานได้
- [ ] ขยาย `frontend/src/shared/api/client.ts` และเทสคู่กัน ให้รองรับ JSON/`FormData` และคืน `Response` สำหรับ download ผ่านการจัดการ HTTP error ชุดเดียว ให้ browser ตั้ง multipart boundary รวม signal ยกเลิกจาก Query/route กับ deadline ตามประเภทงานตลอดการอ่าน body เก็บ RFC 9457 และ `Retry-After` ปิด auto-retry ของ `4xx` ที่ Query layer ให้ auth replay หลัง refresh ได้ครั้งเดียวเฉพาะ read query ที่กำหนด Template/Preview/Commit/Export เริ่มจาก action ผู้ใช้และใช้ policy ของแต่ละงาน ตรวจ HTML fallback ที่คืน `200` และ response ขาดกลางทาง

## 2. Homepage และ navigation

- [ ] ปรับ `frontend/src/features/homepage/{HomePage,HeroBanner}.tsx`, `copy.ts` และเทสคู่กัน ให้ปุ่มหลักไป `/dashboard` และเปิด Sign in ได้ทันทีแม้ Header ซ่อนอยู่ เพิ่มทางลัด Samples, Import, Export และ Dashboard ภายในจากข้อมูลที่ `app/` ส่งลงมา หน้าแรกใช้เนื้อหา/ภาพของ rewrite ที่มีอยู่ ให้ highlights และ partner section เป็นข้อมูลแนะนำในหน้าเดียว ลิงก์ให้ตรงกับ section ที่แสดงจริง ยืนยัน TH/EN ครบป้าย ปุ่ม error และ aria label
- [ ] ใช้ภาพ [rewrite desktop](frontend-reference/rewrite-home-desktop.jpg) และ [rewrite mobile](frontend-reference/rewrite-home-mobile.jpg) เป็นฐานสำหรับ Hero ตรวจว่า Dashboard และ Sign in ใช้ได้จากจอแรกโดยอ้างอิงตำแหน่งที่จับภาพได้บน [legacy mobile](frontend-reference/legacy-home-mobile.jpg)
- [ ] ปรับ `frontend/src/app/{AppHeader,AppFooter,AppLayout}.tsx`, `frontend/src/shared/i18n/locale.ts` และเทสคู่กันให้เมนูใช้ URL จริงบน desktop/mobile, แสดง active route/section ถูกต้อง และปิดเมนูหลังเลือกหน้า ทดสอบที่หน้ากว้างมือถือ/เดสก์ท็อปทั้งสองธีม พร้อม Tab/Escape, การคืน focus หลังปิด Sign in, การสลับภาษา และการรักษา route หลังล็อกอิน เทส Guest กับบัญชี dashboard-only เพิ่มเติมจาก Researcher/Admin

[Homepage stories](../UserStory/Homepage.md) · [Homepage ปัจจุบัน](../../frontend/src/features/homepage/HomePage.tsx)

## 3. Samples List และ Detail

ผู้ใช้ที่มี `sample:view_list_detail` เปิดรายการ ค้นหา กรอง และเปิดรายละเอียดแบบอ่านอย่างเดียวได้จาก URL โดยนักวิจัยเห็นตัวอย่างของตนเองและผู้ดูแลเห็นทั้งแล็บ ใช้ภาพ legacy เป็นอ้างอิงตำแหน่งตัวกรองและตาราง ส่วนการนำเข้า ส่งออก และ Dashboard มีเกณฑ์รับงานของเฟสถัดไป ทางลัดของงานเหล่านั้นเริ่มแสดงเมื่อ route พร้อมและผู้ใช้มี Action ตรงงาน [ภาพตาราง legacy](frontend-reference/legacy-samples-desktop.jpg) · [Permission Matrix](../PermissionMatrix/README.md)

สถานะก่อนเริ่มงานที่ตรวจจาก repo คือ `App.tsx` ประกอบเพียง Homepage และ Shell เดิม `package.json` ยังไม่มี React Router และ TanStack Query ส่วน Go มี `GET /api/v1/samples` และ Detail แบบ path แล้ว งานด้านล่างใช้ router, auth และ JSON transport ส่วนที่จำเป็นจากข้อ 1 เพื่อเปิด List/Detail ได้ก่อนงานอื่น [App.tsx](../../frontend/src/App.tsx) · [Samples handler](../../backend/internal/samples/handler.go) · [Samples store](../../backend/internal/samples/store.go)

ผลของเฟสแรก หน้า `/samples` และ `/samples/detail` ใช้งานกับ Go API แล้ว เมนูตรวจสิทธิ์จาก session และหน้า Samples ยืนยันขอบเขตกับ `/api/v1/auth/me` ก่อนโหลดข้อมูล กรณี access token ถูกปฏิเสธจากหน้า Samples ใช้ปุ่มเข้าสู่ระบบใหม่บน URL เดิม งาน refresh/replay ที่ใช้ร่วมกับทุกหน้าติดตามต่อในข้อ 1

### 3.1 เพิ่มสัญญา Detail และตรวจขอบเขต pagination ฝั่ง Go

- [x] เพิ่ม `GET /api/v1/sample-details?sample_id=...` ใน `backend/internal/samples/handler.go` ใช้ `rbac.Require`, `platform.NoStore`, `Service.GetBySampleID` และการแปลง domain error ร่วมกับ path เดิม รับ `sample_id` หนึ่งค่าที่ไม่ว่างและใช้ค่า decoded จาก query เพียงครั้งเดียว เก็บ `/api/v1/samples/{sample_id}` สำหรับ caller เดิม และปรับตารางใน `doc/APIContract/README.md` ใน commit ที่เพิ่ม endpoint
- [x] เพิ่มเทสใน `handler_test.go` สำหรับ `400` เมื่อ query ขาด/ว่าง/ซ้ำ, `401` สำหรับ Guest, `403` เมื่อขาด Action หรืออยู่นอก scope, `404` เมื่อไม่มีรหัส และ `503` เมื่อ service ขัดข้อง ตรวจ `Cache-Control: no-store` และ round-trip ของ `import`, `export`, `.`, `..`, `A/B`, `A+B`, `A%B`, `A,B` และรหัสภาษาไทย
- [x] เพิ่ม regression ใน `service_test.go` ว่า `page` ที่ใหญ่มากจน `(page-1)*page_size` เกินช่วงตัวเลขถูกปฏิเสธก่อนส่งให้ Store ตอนตรวจใช้ `page_size` หลังปรับเป็น default 25/max 100 รักษา `page` ที่อยู่ในช่วงได้ตามสัญญา โดยหน้าเกินจำนวนผลปกติคืน `data: []` พร้อม `total` เดิม ตรวจทั้งค่าปกติและขอบเขตที่ยังคูณได้

### 3.2 เชื่อมหน้าเข้ากับ Shell และสิทธิ์

- [x] เพิ่ม `/samples` และ `/samples/detail` ใน `frontend/src/app/AppRoutes.tsx` โหลด feature หลังตรวจ session และ `can('sample:view_list_detail')` ให้ Shell เดิมถือ Sign in dialog และส่ง callback ให้หน้า Samples ทดสอบกลับมาที่ `pathname + search` หลังเข้าสู่ระบบผ่านอีเมล แสดง header ตั้งแต่เข้า deep link และเปลี่ยนลิงก์ section ของ Home เป็น `/#...` เมื่อเปิดจาก Samples
- [ ] ตรวจ Google OAuth กับบัญชีทดสอบจริงว่ากลับมาที่ `pathname + search` จาก Samples ได้
- [x] เพิ่มลิงก์ Samples ในเมนู desktop/mobile เฉพาะบัญชีที่มี Action ดังกล่าว ทดสอบใน `AppRoutes.test.tsx` และ `AppHeader.test.tsx` ว่ารอ auth, Guest เปิด dialog ได้, บัญชี dashboard-only เห็นข้อความปฏิเสธสิทธิ์ และผู้มีสิทธิ์กลับมา URL เดิมได้ คงหน้าแจ้งสถานะที่ URL เดิมและยิง Samples API หลัง guard อนุญาตเท่านั้น

### 3.3 ทำ URL criteria และ API adapter

- [x] เพิ่ม `frontend/src/features/samples/sampleCriteria.ts` และ `sampleCriteria.test.ts` แยกเกณฑ์ค้นหา/กรองออกจาก pagination ใช้ `URLSearchParams` กับ `search`, `region`, `province`, `sub_type`, `food_feed_type`, `status`, `from`, `to`, `sort` และใช้ `page`/`page_size` เฉพาะ List ตัดช่องว่างและละพารามิเตอร์ว่าง ตรวจค่า single-value, positive safe integer, วันจริงแบบ `YYYY-MM-DD`, `from <= to`, สถานะ `pending`, `in_progress`, `completed`, `flagged` และประเภท `food`/`feed` ใช้ sort `received_at_asc`/`received_at_desc`, `collection_date_asc`/`collection_date_desc` และ `sample_id_asc`/`sample_id_desc` โดยค่าเริ่มต้นคือ `received_at_desc` ปรับ `page_size` ที่เกิน 100 ให้ตรงกับ Go และทดสอบ URL เสีย, query ซ้ำ, วันอธิกสุรทิน และการ encode ภาษาไทย, `%`, `+`, `&`
- [x] ใช้ URL เป็นค่าที่ apply แล้ว ให้ form เก็บ draft จนกดค้นหา/กรอง กด Apply หรือเปลี่ยน sort/page size ให้เริ่มหน้า 1 กด pagination ให้คงตัวกรองเดิม ทั้ง Back/Forward และ reload ต้องกู้ค่าจาก URL ใน Detail ใส่ `sample_id` พร้อม list criteria ที่อนุญาตให้ย้อนกลับด้วยปุ่มกลับรายการแม้เปิด deep link ส่วนคำขอ Detail และ query key ใช้ `sample_id` อย่างเดียวจาก URL ของฟีเจอร์
- [x] เพิ่ม `frontend/src/features/samples/samplesApi.ts` และ `samplesApi.test.ts` ใช้ `shared/api/client.ts` กับ `GET /api/v1/samples` และ `GET /api/v1/sample-details` ตรวจ payload จาก `unknown` ที่ขอบเขต API ให้ตรง `SampleSummary`, `SampleDetail`, pagination และ `mycotoxin_results[]` ที่ใช้จริง รับ `null` ตาม Go และ `[]` เมื่อไม่มีผล รวม `AbortSignal` ที่ยกเลิกจาก Query Client และแยก cache ด้วย session/scope ตามข้อ 1 ทดสอบ success, เอกสาร JSON ผิดรูป/HTML, abort และ RFC 9457 `401/403/404/503` โดยเก็บ `request_id` สำหรับข้อความช่วยตรวจปัญหา

ตัวอย่าง ผู้ใช้เปิด `/samples?province=Bangkok&page=2` แล้วเลือกรหัส `A+B` หน้าเว็บไป `/samples/detail?sample_id=A%2BB&province=Bangkok&page=2` ขณะที่คำขอจริงคือ `GET /api/v1/sample-details?sample_id=A%2BB` ปุ่มกลับรายการคืน `/samples?province=Bangkok&page=2`

### 3.4 ทำหน้ารายการและรายละเอียด

- [x] เพิ่ม `SamplesPage.tsx` และ `SampleFilters.tsx` กับเทสคู่กัน วางหัวข้อเหนือแถบกรองและแสดงจำนวนจาก server เหนือตาราง แสดงช่องค้นหา (รหัส ชนิดสินค้า จังหวัด) พร้อมช่องค่าตรงสำหรับภูมิภาค จังหวัด และชนิดสินค้า ใช้ enum select สำหรับประเภท/สถานะ, input วันที่ และตัวเลือก sort ใช้ค่าที่ Go รับได้โดยตรงเพื่อเปิดใช้ได้ด้วย Samples API เพียงชุดเดียว ป้าย TH/EN อยู่ใน `features/samples/copy.ts` กับเทสคู่กัน
- [x] แสดงตาราง HTML ที่มี caption/column headers และลิงก์รหัส Sample สำหรับคีย์บอร์ด แสดงรหัส ชนิดสินค้า จังหวัด วันที่เก็บ สถานะ และจำนวนสารที่ตรวจ/พบจาก List DTO ใช้พื้นที่เลื่อนแนวนอนเฉพาะตารางเมื่อจำเป็น คุมก่อนหน้า/ถัดไปด้วย `total` และ `page_size` หาก `total > 0` และ URL เกินหน้าสุดท้ายให้แทนที่ URL ด้วยหน้าสุดท้ายแล้ว revalidate ครั้งเดียว เมื่อได้ `total = 0` ให้แยกข้อความไม่มีข้อมูลกับกรองไม่พบ คงปุ่มล้างและ form ไว้ทั้งสองกรณี
- [x] เพิ่ม `SampleDetailPage.tsx` และเทสคู่กัน แสดงรหัส, metadata, ผลคัดกรอง และตารางผลรายสารตาม `label`, `toxin_code`, `unit`, `updated_at` แสดง `<LOD` ตาม `is_below_lod` และแสดง `value` เป็น string ตรงจาก API ยืนยันว่า `"0"` ไม่ปะปนกับ `<LOD>` และ `"0.00001"` ยังครบทุกหลัก วันที่เก็บ `null` แสดงว่าไม่ระบุ ใช้วันที่แบบ date-only สำหรับการเก็บตัวอย่าง แยกจาก timestamp เวลารับ/อัปเดต แสดงรายละเอียดตัวอย่างได้แม้ไม่มีผลตรวจ พร้อมปุ่มกลับรายการแบบระบุ URL

### 3.5 ตรวจรับก่อนเปิดลิงก์ Samples

| กรณี | ผลที่ต้องเห็น |
|---|---|
| Guest → Sign in → List หรือ Detail ที่ขอ | อยู่ URL เดิมพร้อม filter และ `sample_id` เริ่มโหลดข้อมูลหลังยืนยันสิทธิ์ บัญชี dashboard-only ไม่มีลิงก์ Samples และเมื่อเปิดตรงแสดงปฏิเสธสิทธิ์ |
| นักวิจัย A/B และ Administrator | รายการและ `total` มีเฉพาะ scope ของแต่ละบัญชี A เปิดรหัสของ B ได้ `403`, รหัสที่ไม่มีได้ `404`, Admin เปิดได้ทั้งสองชุด คำขอที่ตอบช้าจาก A ไม่แสดงหลังเปลี่ยนเป็น B |
| กรองแล้วแบ่งหน้า | ใช้ fixture ที่มีมากกว่า 25 รายการใน scope ค้นหา → ไปหน้า 2 → เปิด Detail → กลับ List แล้วยังเห็นตัวกรอง/หน้าเดิม ล้างตัวกรองแล้วกลับหน้าแรก ช่วง `from`/`to` รวมวันขอบเขตและคงวันที่ว่างใน All Time |
| ข้อมูลว่างและ API ขัดข้อง | มีข้อความและ action ที่ตรงกับ empty, filter zero, invalid URL, expired session, `403`, `404` และ `503` พร้อม Retry สำหรับเหตุชั่วคราว ผลที่ตอบช้าจากตัวกรองเก่าไม่ทับผลปัจจุบัน |
| การโหลดและการแสดงผล | Chromium ผ่าน deep link และ reload ใน preview ผ่าน Caddy เดสก์ท็อป 1440 × 1000/มือถือ 390 × 844 ทั้ง TH/EN และธีมสว่าง/มืด หนึ่ง List request ต่อชุดเกณฑ์ใหม่ ไม่มี Detail request จนเปิดรหัส และ Home ไม่โหลด Samples chunk |

รัน Go `go test -race ./internal/samples ./cmd/agriscan` จาก `backend/` กับ PostgreSQL 16 สำหรับทดสอบ แล้วรัน coverage/lint เต็มตามข้อ 8 ฝั่ง frontend ใช้ `bunx vitest run src/features/samples src/app` ระหว่างพัฒนา ตามด้วย typecheck, lint, build, coverage และ mutation ทั้งโปรเจกต์ตามข้อ 8 จับภาพและทดสอบ Playwright ด้วยบัญชีทดสอบ A/B/Admin ผ่าน Go และ PostgreSQL จริงก่อนเปิดลิงก์

ตรวจแล้วด้วย Chromium ผ่าน Caddy, Go และ PostgreSQL ใช้บัญชี Guest, Researcher A/B และ Administrator ทดสอบการเข้าสู่ระบบด้วยอีเมล การแบ่งหน้า ประวัติ Back/Forward และ reload ตัวกรองที่ไม่พบผล `403`/`404` ค่า `0.00001`, `0`, `<LOD` และคีย์บอร์ดใน Sign in ตัว build มี JS entry `109.12 kB gzip`, List `2.16 kB gzip` และ Detail `1.30 kB gzip` หน้า Home ไม่เรียกโหลด chunk ของ List หรือ Detail

Docker build, lint และ typecheck ผ่าน Go race tests ได้ statement coverage 100% และ Vitest ผ่าน 182 เคสด้วย coverage 100% ทั้งสี่เกณฑ์ Stryker รอบเต็มได้ 96.13% โดย Samples ได้ 97.24% รอบตรวจ AuthProvider หลังเพิ่มเทส StrictMode ได้ 94.12%

[API Contract](../APIContract/README.md) · [Go query grammar](../../backend/internal/samples/query.go) · [กติกา Frontend](../../frontend/AGENTS.md)

## 4. Import CSV/XLSX

- [ ] เพิ่ม `frontend/src/features/samples/{importApi.ts,ImportPage.tsx}` และเทสคู่กัน ดาวน์โหลดแม่แบบ `GET /api/v1/import-templates?mode=create|update&format=csv|xlsx` ใช้ชื่อจาก `Content-Disposition` มี pending/error และ file input รับ `.csv`, `.xlsx` ตรวจไฟล์ว่างและขนาดสูงสุด 20 MiB จากสเปก ส่ง `mode`, `file` เดิมไป `POST /api/v1/imports/preview` ให้ Go ตรวจหัวตารางแถวเดียวและหัว LC-MS/MS สองแถว (`Final Conc.`), aliases, `TEST-`, ค่าติดลบและกติกา `<LOD` โดยใช้ catalog ที่ backend มีอยู่
- [ ] ใช้ discriminated union ใน Import สำหรับ `ready`, `previewing`, `review`, `committing`, `result`, `error` และผล Commit ที่ยังยืนยันไม่ได้ เริ่มเก็บ transition ไว้ใกล้ `ImportPage.tsx` แยกเป็น `importFlow.ts` เมื่อทดสอบ transition โดยตรงแล้วอ่านง่ายขึ้น ให้ `ImportConfirmation.tsx` รับเฉพาะข้อมูลและ callback สำหรับตัดสินรหัสซ้ำ `create` ต้อง Preview และแสดงรหัสซ้ำทั้งหมด ให้เลือก Skip หรือ Overwrite ตาม `sample:import_results` โดย Go ตรวจ scope ต่อรหัส `update` ส่ง Commit ได้จากไฟล์ที่เลือกทันทีและมี Preview เป็นตัวเลือก แสดง `total_rows`, `valid_rows`, รหัสซ้ำ รหัสไม่พบ และแถวผิดเมื่อใช้ Preview การเปลี่ยนไฟล์ โหมด หรือ session ยกเลิก Preview และทิ้งผลเก่า ระหว่าง Commit ให้ guard คำขอใน event handler ควบคู่กับ disable ปุ่ม
- [ ] ส่ง `POST /api/v1/imports` ในโหมด `create` โดยใช้ไฟล์เดิมและ `preview_token`, `confirmed_duplicate_ids` เป็น JSON string array และ `duplicate_policy=skip|overwrite` หากไม่พบรหัสซ้ำส่ง `[]` และ `skip` ใน `update` ส่งเฉพาะ `mode` และ `file` แสดงผลนับจาก server พร้อมเลขแถว รหัส และสาเหตุ `422 PREVIEW_INVALID` ให้เริ่ม Preview ใหม่ ส่วน `DUPLICATE_REQUIRES_CONFIRMATION` หลัง partial success ให้เห็นผลเดิมและระบุแถวที่ต้องแก้ก่อนนำเข้าใหม่ หาก deadline, network หรือ JSON stream ขาดหลัง dispatch Commit ให้แสดงผลที่ยังยืนยันไม่ได้และให้ตรวจรายการล่าสุดก่อนลองใหม่ ทดสอบว่าหน้าไม่ยิง Commit ซ้ำจาก retry หรือ response เก่า
- [ ] เมื่อ Commit เขียนสำเร็จ ให้ `app/` invalidate private list และ dashboard ตาม session ปัจจุบัน ส่วน Detail ที่เปิดให้ revalidate จาก cache ที่ stale และ weather invalidate เมื่อ create/overwrite อาจเปลี่ยนจังหวัดหรือวันที่ที่ใช้ resolve พื้นที่ ทดสอบ update ผลอย่างเดียวไม่เรียก weather เพิ่ม รวมทั้งทดสอบ invalidation หลัง Commit ที่ยืนยันผลไม่ได้เพื่อให้ผู้ใช้ตรวจข้อมูลล่าสุด จำกัด DOM รายงานแถวผิดด้วย pagination และเก็บ response ชุดเดียว ใช้ fixture ผิดหลายแถวใกล้เพดาน Go เพื่อวัด JS heap และเวลา parse ก่อนตัดสินว่าต้องแบ่ง diagnostics ที่ API หรือไม่
- [ ] ข้อเสนอที่ยังรอยืนยันใน `US-IMP-03` คือดาวน์โหลด CSV ของแถวผิด หลังยืนยันให้เพิ่ม `failedRowsCsv.ts` กับเทสคู่กัน ใช้ `failed_rows[].raw_row` เฉพาะรอบนั้นพร้อม `row_number`/`import_error` เก็บคอลัมน์ต้นฉบับ escape quotes, comma และ newline ใช้ UTF-8 BOM ทดสอบภาษาไทยและค่าที่ Excel อ่านเป็นสูตรตามรูปแบบรายงานที่กำหนด ตัว API ปัจจุบันให้เพียง `skipped_count` และรหัสไม่พบแยกต่างหาก หากต้องรวม raw row ของแถวที่ข้าม/ไม่พบ ต้องปรับสัญญา backend ก่อน

[Import stories](../UserStory/Import.md) · [Ingestion handlers](../../backend/internal/ingestion/handler.go)

## 5. Bulk และ Filter Export

- [ ] เพิ่ม `frontend/src/features/samples/{exportApi.ts,ExportPage.tsx}` และเทสคู่กัน ให้เลือก Bulk หรือ Filter และ CSV หรือ XLSX ส่ง `GET /api/v1/samples/export?format=...` โดย Bulk ส่งเฉพาะ format ส่วน Filter ส่ง filters/sort ชุดเดียวกับตารางและครอบคลุมผลทุกหน้า แสดง filter ที่กำลังใช้และแจ้งเมื่อผลเป็นศูนย์ ถ้าไม่มีสิทธิ์ดู list หรือข้อมูล `total` ยังไม่พร้อม ให้ backend ตอบ `404 NO_RECORDS_TO_EXPORT` เมื่อไม่มีแถว ทดสอบสิทธิ์ export แยกจาก dashboard และ list และตรวจว่าการส่งออกแบบ Filter ที่มีหลายหน้าดึงครบตาม `total`
- [ ] รับไฟล์ที่ตอบสมบูรณ์ตามชนิดที่ขอ ตั้งชื่อจาก `Content-Disposition` หรือชื่อสำรอง ใช้ Blob URL เฉพาะเมื่อผลวัดสอดคล้องกับขนาดไฟล์ที่ผู้ใช้ต้องส่งออก คืน URL หลังดาวน์โหลดและเมื่อออกจากหน้า ถือว่าดาวน์โหลดสำเร็จเมื่ออ่าน body ครบเท่านั้น ทดสอบ response ขาดกลางทาง, timeout, 401/403/404/429/503 และ `400` จาก XLSX เกินค่าเริ่มต้น 10,000 แถว ให้ลอง CSV หรือกรองเพิ่มเมื่อได้ error จาก backend ขอบเขตนี้ยืนยันจากผล export จริง เพราะ `total` จากหน้ารายการอาจเปลี่ยนได้ระหว่างสองคำขอ
- [ ] ทดสอบไฟล์ CSV ขนาดสูงสุดตามข้อมูลที่แล็บคาดว่าจะใช้ผ่าน proxy และ browser เป้าหมาย วัด TTFB, เวลารวม, peak memory และอาการ tab ค้าง เทียบกับ Go WriteTimeout 60 วินาทีและ CloudFront origin timeout วัด XLSX ใกล้เพดานแยกเพราะ backend เริ่มเขียน response ตอน `WriteTo` หาก Blob ใช้หน่วยความจำเกินขนาดงานที่ต้องรองรับ ให้ปรับสัญญาเป็น native download ที่ยังตรวจสิทธิ์ฝั่งเซิร์ฟเวอร์และใช้ credential ตามอายุ/ขอบเขตที่กำหนด แล้วทดสอบใหม่ เก็บ Bearer token ใน header เท่านั้น ตรวจ audit ผ่าน PostgreSQL แยกจากผลดาวน์โหลด เพราะ API ปัจจุบัน log ข้อผิดพลาด audit หลังเริ่มตอบ `200` แล้ว
- [ ] `sample_ids` เป็น API สำหรับระบุรหัส ทดสอบกรณีเจาะรหัสนอก scope แล้วได้ 403 ตาม `US-EXP-02` รุ่นแรกใช้ Bulk/Filter ใน UI หากจะเพิ่มการเลือกแถว ให้แก้สัญญา `sample_ids` ให้รองรับ ID ที่มี comma แบบไม่กำกวมก่อน ปัจจุบัน export handler แยก comma หลัง decode แต่ parser ยอมรับ ID ที่มี comma

[Export stories](../UserStory/Export.md) · [Export handler](../../backend/internal/export/handler.go) · [Export service](../../backend/internal/export/service.go)

## 6. Internal Dashboard

- [ ] เพิ่ม `frontend/src/features/dashboard/{dashboardApi.ts,InternalDashboard.tsx,DashboardFilters.tsx}` และเทสคู่กัน อ่าน schema v2 จาก `GET /api/v1/dashboard` ตรวจ `data_scope`, `sections` และ shape ของแต่ละกราฟ ใช้ filter `region`, `province`, `sub_type`, `from`, `to` ค่าเดียวต่อฟิลด์ เก็บ draft สำหรับช่วงวันที่แล้วใช้ Apply เปลี่ยน URL ครั้งเดียว ส่วน click ที่แผนที่/อันดับเปลี่ยนจังหวัดบน URL โดยตรงและเคลียร์ region ที่ขัดกับจังหวัด ใช้ `filter_options` scoped จาก API แสดงแถบกรองเมื่อได้ศูนย์หรือโหลดใหม่ล้มเหลว All Time ลบ `from`/`to` เพื่อรวม `collection_date=null` และ error ของ query ใหม่ต้องแสดงตามเงื่อนไขที่ใช้อยู่ ทดสอบ Back/Forward และคำขอครั้งเดียวต่อ Apply
- [ ] เพิ่ม `DashboardSummary.tsx`, `RegionalOverview.tsx` และเทสคู่กัน แสดง KPI จาก `sections.kpis` และแผนที่ SVG ไทยจาก GeoJSON แบบ local ตรวจแหล่งที่มา/สิทธิ์ใช้และจับคู่ชื่อจังหวัดกับ backend มีตารางอันดับที่ใช้งานด้วยคีย์บอร์ดและรองรับจังหวัดที่จับคู่ polygon ไม่ได้ ทดสอบเลขตัวอย่าง 1 รหัสหลายสาร, ผลคัดกรองอย่างเดียว, `<LOD` ทั้งชุด, ค่าจริง 0 และ `0.00001` รวมทั้ง Researcher ที่มีข้อมูลน้อยกว่า 5 รายการต้องยังเห็นยอดจริง
- [ ] ใช้ [แผนที่กับอันดับของ legacy](frontend-reference/legacy-dashboard-map.jpg) อ้างอิงการจัดวางคู่บน desktop และเรียงลงบนมือถือ วาง KPI ต่อจาก filter ให้เข้าถึงได้ก่อนกราฟย่อย ภาพ [Dashboard ผลลัพธ์ว่าง](frontend-reference/legacy-dashboard-empty.jpg) ใช้เทียบกรณีที่ rewrite ต้องคงตัวกรองและปุ่มล้างไว้
- [ ] เพิ่ม `ToxinAnalytics.tsx`, `CoContamination.tsx` และเทสคู่กัน แสดง commodity/toxin distribution, region × commodity heatmap, summary/histogram, intersections แบบ UpSet และ network จาก v2 พร้อมตาราง/ข้อความที่เข้าถึงได้ ใช้ label/code และลำดับของ API ถือค่า `positive_pct=50` เป็น `50%` ก่อน format ตาม locale ใช้ query key เดิมเมื่อสลับภาษา ให้โหลด chart และ GeoJSON แบบ lazy แยกจาก KPI และ filter คง EU cards, simulation, LLM และ external map tiles ไว้นอกขอบเขตตาม Q5/Q7 และ Tech Stack
- [ ] เพิ่ม `weatherApi.ts`, `WeatherPanel.tsx` และเทสคู่กัน ดึง `GET /api/v1/dashboard/weather` ขนานกับข้อมูลหลัก ใช้ region/province/commodity/date ที่ apply แล้ว ปัจจุบัน Go handler รับ `sub_type` และ resolve พื้นที่/วันจาก scope ที่กรองได้ ทำ contract test ว่าเปลี่ยน commodity แล้ว weather context ตรงกับผล backend แสดง location และช่วงวันที่ของ weather จริง เพราะ Go จำกัดช่วงปริยาย 30 วัน ให้มีป้ายข้อมูลสภาพอากาศประกอบแม้ filter ได้ 0 Sample แสดงสี่พารามิเตอร์ `T2M`, `RH2M`, `PRECTOTCORR`, `TS` พร้อมหน่วยและค่า null แยก `fresh`, `stale`, `unavailable` จาก Dashboard และทดสอบ late response หลังเปลี่ยนจังหวัด

[Dashboard stories](../UserStory/Dashboard.md) · [Dashboard aggregator](../../backend/internal/dashboard/aggregator.go) · [Weather service](../../backend/internal/weather/service.go)

## 7. Public Dashboard และการสลับไป v2

- [ ] เพิ่ม `frontend/src/features/dashboard/{snapshotApi.ts,PublicDashboard.tsx}` และเทสคู่กัน ใช้ `VITE_DASHBOARD_SNAPSHOT_URL` ที่ชี้ prefix v2 ตรวจ Zod ทั้ง `manifest.json` และ `versions/<id>.json` ให้ schema version, snapshot ID และช่วงเวลา metadata สอดคล้องกัน ตรวจ URL ของไฟล์ให้อยู่ใน origin และ versions path ที่กำหนด ปฏิเสธ redirect ตรวจ SHA-256 จากไบต์ก่อน parse ใช้ `credentials: 'omit'` เก็บ last-known-good เพียงชุดเดียวต่อ base URL/รุ่นโดยเก็บ manifest พร้อมไบต์ที่ตรวจได้ซ้ำ ใช้ Cache Storage เมื่อมีและ memory เมื่อพื้นที่ใช้ไม่ได้ ให้ cache ที่ตรวจผ่านรองรับ network/5xx และแสดงเวลาข้อมูลจริงหรือ stale เมื่อหมดอายุ ทดสอบ checksum ไม่ตรง cache คงชุดเก่า, storage quota, API ใช้งานไม่ได้ และ Guest ไม่เรียก Internal Dashboard, weather, Samples หรือ Export
- [ ] แสดง `null` เป็นข้อมูลถูกปกปิดหรือไม่มีข้อมูลตามบริบทโดยคงเลข `0` ที่เผยแพร่ได้จริง สร้างแกนกราฟ, legend, tooltip และ accessible label จากหมวดที่เผยแพร่ใน snapshot รวมถึง weather เมื่อมี ส่วนฐานแผนที่แสดงขอบเขตทางภูมิศาสตร์ได้และการระบายสีหรือ label ค่าข้อมูลอิงเฉพาะชุดที่เผยแพร่ ยืนยัน nullable fields และ shape ของ public `weather` ร่วมกับ publisher ก่อนล็อก Zod schema
- [ ] ทำ publisher และ release pipeline เป็นงาน backend/infra ที่ต้องเสร็จก่อนเปิด Public Dashboard จริง ใช้ `backend/internal/snapshot/` และ entrypoint `backend/cmd/agriscan/` สร้าง DTO สาธารณะจากชุดที่ผ่าน suppression `<5` และ complementary suppression สำหรับยอดรวม, จำนวนบวกและกลุ่มส่วนเติมเต็ม, ป้ายชื่อ, จุดตัด/ลิงก์, `data_through` และ weather ใช้ weather ที่ผ่านกติกาเผยแพร่และมาจาก cache จัดอันดับ public จากชุดที่เผยแพร่ ตรวจ JSON จาก publisher ก่อนผ่านตัวอ่าน frontend เพื่อจับชื่อ/ฟิลด์ที่หลุด แม้ UI จะไม่แสดง ทดสอบ 4 Bangkok, กลุ่มขนาด 5, กลุ่มถูกซ่อนเพียงกลุ่มเดียว, 8 รายการที่เป็นบวก 2 และ heatmap/network ที่ถูกซ่อนทั้งหมด ตรวจ CORS, CSP `connect-src` เฉพาะ Snapshot CDN ถ้าแยก origin, MIME และ caching ที่ CloudFront
- [ ] เผยแพร่ `v2/versions/<id>.json` ก่อน `v2/manifest.json` ให้ workflow ตรวจ schema, checksum, ID, expiry และผล suppression ผ่าน CloudFront ก่อนตั้ง URL ของหน้าใหม่ ทดสอบ Guest จาก `/` ถึง `/dashboard` ขณะ Go API ใช้งานไม่ได้ คง v1 และ workflow เดิมช่วง cutover ย้อนกลับด้วย frontend build เดิมพร้อม URL v1 ตาม Infra doc โดยไม่ชี้ตัวอ่าน v2 ไปที่ไฟล์ v1 และห้ามใช้ข้อมูลจาก API ภายในชดเชยช่วง snapshot ขัดข้อง

[Public privacy contract](../APIContract/README.md#public-privacy) · [Snapshot cutover](../TechStack/Infrastructure.md#snapshot-cutover)

## 8. ตรวจรับและปล่อยงาน

1. ล็อกสัญญา Sample Detail, auth errors และไฟล์ตอบกลับด้วย contract tests จาก Go จริงก่อนทำ route ที่พึ่งสัญญาเหล่านี้ วาง Shell/transport ในข้อ 1 และเพิ่ม fixture ตรงกับ payload จาก handlers
2. เดินข้อ 3 → 4 → 5 ให้จบ Template → Import → Detail → Export ด้วยบัญชี A/B และ Admin เริ่มจาก CSV แล้วตรวจ XLSX และ LC-MS/MS ในเส้นทางเดียวกัน วัด import diagnostics และ bulk export ก่อนยืนยันว่าขนาดงานที่ต้องรองรับทำได้จริง
3. ทำข้อ 6 ให้ใช้ชุด Sample เดียวกัน เชื่อม Homepage ในข้อ 2 เข้ากับ routes ที่พร้อมตรวจรับ วัดว่าหน้าแรกยังโหลดเฉพาะทรัพยากรของตัวเองและกราฟล้มเหลวได้โดย filter/KPI ยังใช้งานได้
4. เริ่ม Public UI ในข้อ 7 ด้วย fixture v2 หลังพร้อมเรื่อง Shell และ runtime schema เปิดใช้งานเมื่อ publisher และไฟล์จริงผ่าน privacy/CSP/CDN checks จึงเปลี่ยน link ปลายทาง production ตามแผน cutover

### ตรวจ performance ตามเส้นทางที่ผู้ใช้เปิดจริง

| จุดวัด | หลักฐานที่ต้องเก็บ |
|---|---|
| Homepage และ route chunks | JS entry ปัจจุบัน `80.75 kB gzip` จาก Vite เก็บตัวเลขก่อน/หลังและแยกขนาดที่เพิ่มจาก Router/providers เปิด Network แบบ cold cache ยืนยันว่า `/` ไม่โหลด Recharts, GeoJSON, Snapshot JSON หรือ chunk ของ Samples วัดซ้ำบนมือถือ/เครือข่ายช้าด้วยเงื่อนไขเดียวกัน |
| Query และ cache | เปิด List ครั้งแรกหนึ่งคำขอ Detail เริ่มเมื่อเปิดจริง Internal Dashboard หนึ่งคำขอ analytics กับหนึ่ง weather ต่อชุดตัวกรองที่ apply แล้ว เปิด Guest ได้ manifest + version ล่าสุดและไม่มี Go analytics/weather calls ตรวจ abort เวลาปรับ filter เร็วและ dedupe เมื่อกลับ URL เดิมขณะที่ข้อมูลยังสด ไม่ request เพิ่มเมื่อเปลี่ยนภาษา/ธีม |
| Go Dashboard | ใช้ PostgreSQL 16 กับ fixture สังเคราะห์ที่ครอบคลุมช่วงขนาดข้อมูลที่แล็บใช้และหลายระดับจำนวนสารบวก วัด p50/p95, peak RSS, ขนาด JSON, concurrency และ HTTP status ทั้ง All Time กับกรณีกรอง เก็บ `EXPLAIN (ANALYZE, BUFFERS)` บนฐานทดสอบและ Go profile เมื่อช้า แยก SQL, aggregation และ serialization แล้วแก้เฉพาะส่วนที่วัดพบ ทดสอบผลนับเท่าเดิมก่อนและหลังปรับ |
| Import และ Export | วัด upload/parse/commit, TTFB, เวลา download, ขนาดไฟล์และหน่วยความจำ client/server ผ่าน proxy จริง ใช้ไฟล์ขอบ 20 MiB, รายงานแถวผิดขนาดใหญ่, XLSX ใกล้ 10,000 แถว และ Bulk CSV ตามปริมาณงานจริง บันทึกเวลาสูงสุดที่ระบบรองรับและเทียบกับ timeout ที่ตั้งจริง |

เมื่อพบ regression ให้เก็บตัวเลขและกรณีทำซ้ำพร้อมงานแก้ ขนาดข้อมูล release ให้ยึดปริมาณงานของแล็บและ browser เป้าหมาย ใช้ชุดสังเคราะห์ไล่ช่วงเมื่อยังไม่มีตัวเลขจริงและระบุขนาดที่วัดได้ไว้ในผลตรวจรับ

### กรณีตรวจรับ

| กรณีตรวจรับ | ผลที่ต้องเห็น |
|---|---|
| ข้ามขั้นผ่าน URL และเปลี่ยนบัญชี | Guest, Researcher A/B, Administrator และบัญชีจำลองที่ได้เพียงบาง Action เห็นเมนูตรงสิทธิ์ เปิด URL ตรงได้ตามสิทธิ์ ทดสอบ login และ Google OAuth กลับมาที่เส้นทาง/ตัวกรองเดิม บังคับ refresh ของบัญชี A ให้ตอบช้ากว่า logout/login แล้ว reload เพื่อยืนยัน cookie, สิทธิ์ และข้อมูลที่แสดงเป็นของ B |
| Sample ID และ path | Import IDs `export`, `import`, `.`, `..`, ตัวคั่นและภาษาไทย แล้วเปิด Detail จาก List ผ่าน proxy เดียวกับ deployment เทสดูรายละเอียดของ ID `export` กับดาวน์โหลด Export แยกกัน และตรวจ caller ที่ใช้ Go path เดิม |
| Template → Import → Detail → Dashboard → Export | A สร้าง `LAB-2026-001` ด้วย `AFB1=7.5`, `DON=500`, `OTA` ว่าง และ Update `AFB1=8` เท่านั้น `DON` คงเดิมและ `OTA` แสดง `<LOD` ไฟล์ทั้งสองชนิดมีค่าล่าสุด เจ้าของและเวลารับเดิม ทดสอบอีกแถวด้วย `0.00001`, ศูนย์จริง, วันที่ว่าง, ภาษาไทย, comma/quotes และ Sample ที่ไม่มีผลตรวจ |
| Import ผสมสำเร็จและล้มเหลว | ทดสอบทั้ง CSV/XLSX, หัวตารางปกติ/สองแถว, ผิดหนึ่งแถวแถวอื่นยังบันทึก, duplicate ในไฟล์, duplicate ที่อยู่ในฐาน, Skip/Overwrite, นักวิจัย A เขียนทับของ B ไม่ได้, รหัสไม่พบ, เปลี่ยนไฟล์/โหมด, preview หมดอายุ และ duplicate ที่เพิ่งเกิดหลัง Preview ตรวจข้อมูลใน PostgreSQL หลังตอบกลับ |
| Filter และ Export ข้ามหน้า | มีข้อมูลมากกว่า 25 แถว Bulk และ Filter ส่งออกได้ครบตาม scope, ไม่ติดหน้าแรก, ครอบคลุม null collection date ใน All Time และคืนค่าว่างเมื่อมีช่วงวันที่ที่ไม่ตรง ตัวกรอง Dashboard คงอยู่เมื่อได้ 0 และ weather ล้มเหลวโดย KPI ยังอยู่ Audit ระบุ actor, filters และจำนวนแถว |
| Public privacy/availability | ตรวจ manifest, JSON และหน้าจอจริงสำหรับกลุ่มเล็กและกลุ่มที่ถูกปกปิดเพิ่ม ทดสอบ v1, ID ไม่ตรง, checksum ผิด, URL นอก path, cache หมดอายุ และ API ภายในหยุด กราฟไม่อนุมานยอดย่อยที่ publisher ปกปิด |
| Browser และ deployment | ทดสอบ TH/EN, มือถือ/เดสก์ท็อป, light/dark, keyboard/focus, แผนที่และตาราง, Home → Dashboard → Samples → Import/Export และ hard reload บน deep link ตรวจ SPA fallback ของ Caddy/CloudFront ว่า `/api/*`, `/health`, assets และ snapshot JSON ยังคงไปปลายทางถูกต้อง รวมถึงการดาวน์โหลด CSV/XLSX จริง |
| Visual baseline | เปรียบเทียบผล render ด้วย Playwright ที่ 1440 × 1000 และ 390 × 844 กับเป้าหมายใน [ชุดภาพอ้างอิง](frontend-reference/README.md) เก็บภาพใหม่ของ rewrite สำหรับหน้าที่พร้อม รวมกรณี Dashboard ผลกรองศูนย์, Snapshot v2 ที่ปกปิด, Import ระหว่างตรวจและหลังบันทึก และ Export ตามตัวกรอง |

คำสั่งตรวจ frontend จาก `frontend/` Baseline ผ่าน `typecheck`, `lint`, `build` และ Vitest 99 เคส coverage 100% ทั้งสี่ตัวชี้วัด Stryker ผ่านเกณฑ์รวมที่ 95.71% มี 24 mutants ที่รอดและ 1 timeout โดย `AppLayout.tsx` ได้ 88.89% ให้ตรวจ mutant ที่เกี่ยวข้องกับพฤติกรรม Shell ตอนเพิ่ม routes และทดสอบ guard ใหม่ PostgreSQL integration, production browser flow และการวัดประสิทธิภาพของหน้าที่จะย้ายอยู่ในขั้น implementation

```bash
bun run typecheck
bun run lint
bun run build
bun run test
bun run test:mutation
```

เกณฑ์ frontend คือ 0 errors, 0 warnings, 100% ต่อไฟล์สำหรับ statements/branches/functions/lines และ mutation score ≥90% ตามกติกา repo เมื่อทำงาน backend ให้รันใน `backend/` กับ PostgreSQL 16 สำหรับทดสอบที่ลง migrations แล้ว ตรวจว่า integration tests ทำงานจริงและ coverage ไม่ต่ำเพราะข้ามการเชื่อมต่อ

```bash
go test -race -count=1 -coverprofile=coverage.out ./...
go tool cover -func=coverage.out
golangci-lint run ./...
```

เกณฑ์ backend คือ statement coverage 100% และ lint 0 issues ใช้ local stack ของโครงการที่ `5436/8082/5173` สำหรับ browser smoke ตรวจชุดไฟล์ตัวอย่างผ่าน Go จริง, origin routing, `Content-Disposition`, timeout, rate limit และ import ใกล้ 20 MiB ก่อนปล่อยหน้าใช้งานจริง

### งานที่ยังต้องตัดสินใจหรือส่งมอบก่อนปล่อย

- Public Dashboard เป็นเกณฑ์รับงาน MVP การเชื่อม portal ภายในเดินคู่กันได้ แต่ release เต็มต้องมี publisher v2 และตรวจ privacy ที่ปลายทางจริง
- Backup หลัง Import ยังไม่มีการ wire ใน `cmd/agriscan` ตรวจสถานะงาน Phase 5 แยกจากผล Commit ของหน้า Import และยืนยันการตั้งสำรองหลังเขียนสำเร็จตาม API Contract ก่อนรับ MVP เต็ม
- ยืนยันรายงาน CSV แถวผิดตาม `US-IMP-03` และว่าจะรวมแถวข้าม/ไม่พบด้วยหรือไม่ ส่วนการแสดงผลรายแถวและรหัสไม่พบในหน้า Import อยู่ในแผนหลัก
- การนำข้อมูลเก่าจริงและจัดเจ้าของ Sample เป็นงานข้อมูลแยกจากการย้าย UI การตรวจรับแผนนี้ใช้ fixture สังเคราะห์และบัญชี rewrite โดยรหัสผ่าน Django อยู่นอกขอบเขตตามกติกา greenfield
