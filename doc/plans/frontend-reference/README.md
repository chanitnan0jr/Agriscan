# ภาพอ้างอิงสำหรับย้าย Frontend AgriScan Pro

Playwright Chromium จับภาพภาษาอังกฤษธีมสว่างจากซอร์ส legacy `a660f88` และ rewrite บนฐาน `ab52538` ใน Docker บนจอ desktop 1440 × 1000 และ mobile 390 × 844 ใช้ข้อมูลสังเคราะห์สำหรับ session, รายการ Sample, Dashboard v1 และ NASA POWER ภาพแผนที่ legacy แสดงขอบเขตจังหวัดจาก GeoJSON ที่ legacy ใช้ โดยปิดการโหลดแผ่นภาพแผนที่ภายนอก

ภาพ rewrite มาจากอิมเมจที่สร้างด้วย `frontend/Dockerfile` ของโครงการ ส่วน legacy ใช้ Vite production build จากซอร์สเดิมในอิมเมจ Caddy สำหรับจับภาพ ระหว่างที่ Dockerfile ของ legacy ติด bootstrap dependency ชุด build ของ legacy รายงาน entry JS 165.26 kB gzip, Dashboard chunk 152.52 kB และ ExcelJS chunk 270.75 kB ตัวเลขเหล่านี้ใช้ระบุส่วนที่สร้างต้นทุนใน legacy ส่วน entry JS ของ rewrite อยู่ที่ 80.75 kB gzip ในรอบจับภาพ หน้า Dashboard และ Samples ของ rewrite จะมีตัวเลขหลังขึ้น UI ตามแผน

| งาน | ภาพจาก Playwright | เป้าหมายสำหรับ rewrite |
|---|---|---|
| Homepage | Legacy [desktop](legacy-home-desktop.jpg) · [mobile](legacy-home-mobile.jpg) · Rewrite [desktop](rewrite-home-desktop.jpg) · [mobile](rewrite-home-mobile.jpg) | ใช้ Hero ภาพแล็บภาคสนามและโทน maroon/gold ของ rewrite คงความชัดของทางเข้า Dashboard และ Sign in แบบที่ legacy วางไว้ในจอแรก ให้ทั้งสอง action ใช้งานได้เมื่อ Header ยังซ่อนอยู่ |
| Internal Dashboard | [หน้าทั้งหมด](legacy-dashboard-internal.jpg) · [แผนที่และอันดับ](legacy-dashboard-map.jpg) · [mobile](legacy-dashboard-mobile.jpg) · [ผลลัพธ์ว่าง](legacy-dashboard-empty.jpg) | วางตัวกรองและ KPI ก่อนกราฟย่อย ให้แผนที่กับอันดับอยู่คู่กันบน desktop และเรียงลงบน mobile เลือกจังหวัดได้จากทั้งสองส่วน ใช้ KPI และหน่วย v2 ภาพผลลัพธ์ว่างยืนยันว่า legacy ซ่อน filter ให้ rewrite คง filter และปุ่มล้างไว้ |
| Public Dashboard | [Guest desktop](legacy-dashboard-public.jpg) | ใช้ลำดับภาพรวมแล้วลงรายละเอียดที่เผยแพร่ได้จาก Snapshot v2 เปลี่ยนป้าย `Real-time` เป็นเวลาข้อมูลจริงหรือสถานะล่าช้า ป้ายเกณฑ์ EU และการชวนใช้ threshold simulation ในภาพเป็นพฤติกรรม legacy ที่อยู่นอก MVP |
| Samples | [รายการและตัวกรอง](legacy-samples-desktop.jpg) | ให้แถบค้นหาและตัวกรองอยู่ก่อนตาราง แสดงยอดจาก server พร้อม pagination และจัดทางลัด Import/Export ตามสิทธิ์ ใช้ป้ายสถานะของ rewrite และหน้า Detail สำหรับผลรายสาร |
| Import | [ลงทะเบียน](legacy-import-create.jpg) · [อัปเดตผล](legacy-import-update.jpg) · [mobile](legacy-import-mobile.jpg) | คงการแยกโหมดและวางแม่แบบใกล้ตัวเลือกไฟล์ ย้ายไปหน้า Import เพื่อให้ review, ยืนยันรหัสซ้ำ และสรุปแถวผิดใช้งานง่ายบนมือถือ ให้ข้อความตรงกับสัญญา CSV/XLSX สูงสุด 20 MiB และต่างกันตามขั้นตอนของแต่ละโหมด |
| Export | [เมนู CSV/XLSX](legacy-export-menu.jpg) | คงชื่อรูปแบบไฟล์ที่อ่านง่าย ให้หน้า Export แสดงขอบเขต `ทั้งหมด` หรือ `ตามตัวกรอง` อย่างชัดเจน และให้ Go ส่งไฟล์ที่ตรงกับตัวกรองทั้งชุด |

## ต้นแบบ Workspace ของ Rewrite (2026-12-16)

หน้า Samples ของ Rewrite เป็นต้นแบบหน้าตาของทุกหน้า: [desktop](rewrite-workspace-samples-desktop.jpg) · [dark](rewrite-workspace-samples-dark.jpg) · [mobile TH](rewrite-workspace-samples-mobile-th.jpg) · [Home ใน workspace shell](rewrite-workspace-home-desktop.jpg) · [Editorial shell (ทางเลือก)](rewrite-editorial-samples-desktop.jpg) ภาพ legacy ด้านบนใช้กำหนดข้อมูลและลำดับเท่านั้น ส่วนกติกาหน้าตาอยู่ใน [Frontend Design System](../../../.agents/rules/frontend-design-system.md)

## วิธีใช้ภาพตอนตรวจรับ

- จับภาพ rewrite ที่ขนาดเดียวกันด้วย Playwright เมื่อแต่ละหน้าพร้อม ตรวจลำดับข้อมูล, ปุ่มหลัก, การอ่านตาราง/กราฟ และ desktop/mobile โดยใช้ไฟล์ legacy เป็นหลักฐานประกอบการตัดสินดีไซน์และสร้าง baseline ของ rewrite หลังแก้พฤติกรรมตามสเปกแล้ว
- ตรวจทั้งหน้าข้อมูลปกติ, Dashboard ผลกรองศูนย์รายการ, Public v2 ที่ถูกปกปิด, Import ระหว่าง Preview/ยืนยัน/สรุป และ Export ที่มีหรือไม่มีข้อมูล เพิ่ม TH/EN, light/dark และ keyboard focus ในการตรวจรับ implementation
- ชุดจับภาพรอบนี้ใช้ fixture เพื่อยืนยันว่าแต่ละหน้าวาดได้และปุ่มเปิดหน้าหรือเมนูที่คาดไว้ การตรวจ Go API, RBAC, การดาวน์โหลดไฟล์จริง, Snapshot privacy และประสิทธิภาพผ่าน proxy อยู่ในแผนตรวจรับแยกต่างหาก

[แผนย้าย Frontend และกรณีตรวจรับ](../2026-11-25-legacy-frontend-migration.md)
