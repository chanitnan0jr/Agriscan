# Permission Matrix ของ AgriScan Pro รุ่น Rewrite

**ฉบับยืนยันสำหรับ MVP (ทีมตอบ Q3 เมื่อ 22 พฤศจิกายน 2026)** รุ่นแรกใช้ 3 Role คือ `Guest`, `Researcher` และ `Administrator` โดย Researcher ทำงานกับ Sample ของตน และ Administrator ทำงานกับ Sample ทั้งแล็บ ระบบยังตรวจสิทธิ์ด้วย Action + ขอบเขตข้อมูล เพื่อให้เพิ่ม Role ใหม่ด้วยการจัดชุดสิทธิ์ได้ภายหลัง และสิทธิ์ดูยอดสรุปยังแยกจากสิทธิ์ส่งออกผลตรวจรายตัวอย่าง [ขอบเขตและ Actor](../UserStory/USER_STORIES.md#actors) · [Use Case Diagram](../UseCaseDiagram/README.md)

<a id="matrix"></a>

## ตารางสิทธิ์รุ่นแรก

อ่านตารางทีละแถว ตัวอย่างเช่น นักวิจัยส่งออกและเห็นยอดบน Dashboard ภายในได้เฉพาะ Sample ที่ตนเป็นเจ้าของ ส่วนผู้ดูแลระบบส่งออกและเห็นยอดได้ทั้งแล็บ

| งานและรหัส Action | Guest | Researcher | Administrator |
|---|---|---|---|
| เข้าชมหน้าแรก `homepage:view_public` | สาธารณะ | สาธารณะ | สาธารณะ |
| ดู Dashboard สาธารณะ `dashboard:view_public` | ยอดรวมสาธารณะ | ยอดรวมสาธารณะ | ยอดรวมสาธารณะ |
| ใช้แม่แบบและนำเข้า Sample ใหม่ `sample:import_create` | — | สร้างในชื่อตน | สร้างในชื่อตน |
| นำเข้าผลตรวจหรือเขียนทับ Sample เดิม `sample:import_results` | — | ตน | แล็บ |
| เปิดรายการและรายละเอียดรายตัวอย่าง `sample:view_list_detail` | — | ตน | แล็บ |
| ส่งออกข้อมูลรายตัวอย่าง `sample:export_records` | — | ตน | แล็บ |
| ดู Dashboard ภายในและกรองยอดสรุป `dashboard:view_internal` | — | ตน | แล็บ |

- **Guest** คือผู้เยี่ยมชมที่ไม่ได้เข้าสู่ระบบ (เดิมเรียก `Public Visitor`) คำขอที่ไม่มีการยืนยันตัวตนได้สิทธิ์ชุดนี้ จึงไม่ต้องมีบัญชี
- **ตน** (`own_samples`) หมายถึง Sample ที่บัญชีนั้นลงทะเบียน การอัปเดตผลหรือเขียนทับคง `recorded_by_id` และ `received_at` ของเดิม ผู้ทำรายการล่าสุดอยู่ใน `updated_by_id`
- **แล็บ** (`lab_all_samples`) หมายถึง Sample ทั้งหมดของแล็บตาม Action ที่มอบให้ แบบออกแบบ MVP สมมติหนึ่งแล็บต่อหนึ่งฐานข้อมูล หากหลายแล็บจะใช้ฐานเดียวกัน ต้องกำหนดความสัมพันธ์ผู้ใช้และ Sample กับแล็บก่อนเปิดใช้ขอบเขตนี้
- **สาธารณะ** (`public`) หมายถึงเนื้อหาหน้าแรก ส่วน **ยอดรวมสาธารณะ** (`public_aggregate`) ผ่านการปกปิดกลุ่มที่มีน้อยกว่า 5 Sample และตัดข้อมูลที่ระบุตัวอย่างได้ Q7 ยืนยันให้เปิด Public Dashboard ในรุ่นแรก
- **—** หมายถึงปฏิเสธ ทุกคำขอภายในต้องผ่านการตรวจสิทธิ์และขอบเขตที่ฝั่งเซิร์ฟเวอร์ คำขอจาก Guest ไปยังงานภายในได้ `401` ผู้ที่เข้าสู่ระบบแล้วแต่ขาดสิทธิ์ได้ `403` ทางลัดบนหน้าแรกแสดงตามสิทธิ์เดียวกัน
- Dashboard ทั้งภายในและสาธารณะไม่มีตัวชี้วัดที่อิงเกณฑ์ EU ในรุ่นแรก (Q5)

## Action และ Role ที่เลื่อนไปหลังรุ่นแรก

| รายการ | เหตุผล | ข้อเสนอเมื่อเปิดใช้ |
|---|---|---|
| `homepage:edit` แก้ไข เผยแพร่ หรือคืนค่าเนื้อหาหน้าแรก | Q6 เลือกหน้าแรกแบบกระชับที่ไม่มีการจัดการเนื้อหา | มอบให้ Administrator |
| `dashboard:simulate_threshold` จำลองผลจากการปรับเกณฑ์ | Q7 ยังไม่นำ Threshold Simulation เข้ารุ่นแรก | ต้องถือร่วมกับ `dashboard:view_internal` และจำลองเฉพาะข้อมูลที่ดูได้ใน Dashboard ภายใน |
| `Custom Role (Future)` | Q3 จำกัด MVP ไว้ที่ 3 Role | Role ใหม่เริ่มโดยไม่มีสิทธิ์งานภายใน และเปิดเฉพาะ Action พร้อมขอบเขตที่มอบให้ เช่น *Lab Viewer* ที่ถือเพียง `dashboard:view_internal` ขอบเขตแล็บ |

## สิทธิ์ที่ใช้ในแต่ละกรณีใช้งาน

| Use Case และ User Story | กติกาที่ต้องตรวจได้ |
|---|---|
| [UC-HOME-01](../UseCaseDiagram/homepage.svg#UC-HOME-01) · [US-HOME-01](../UserStory/Homepage.md#us-home-01) | Guest เปิดหน้าแรกได้ ปุ่มไป Dashboard แสดงยอดรวมสาธารณะโดยไม่ต้องเข้าสู่ระบบ |
| [UC-HOME-02](../UseCaseDiagram/homepage.svg#UC-HOME-02) · [US-HOME-02](../UserStory/Homepage.md#us-home-02) | เมื่อเข้าสู่ระบบแล้ว ให้แสดงทางลัดตาม Action ของปลายทาง เช่น ทางไปตาราง Sample ตรวจ `sample:view_list_detail` Guest เห็นเฉพาะทางเข้าสาธารณะและปุ่มเข้าสู่ระบบ |
| [UC-HOME-03](../UseCaseDiagram/homepage.svg#UC-HOME-03) · [US-HOME-03](../UserStory/Homepage.md#us-home-03) | เลื่อนไปหลังรุ่นแรก (Q6) |
| [UC-IMP-01](../UseCaseDiagram/samples.svg#UC-IMP-01) · [US-IMP-01](../UserStory/Import.md#us-imp-01) | `sample:import_create` ใช้ลงทะเบียน Sample ใหม่ในชื่อผู้ส่ง รวมผลที่ส่งมาพร้อม Sample ใหม่นั้น เมื่อพบรหัสที่มีอยู่แล้ว ระบบถามผู้ใช้ก่อนว่าจะเขียนทับหรือข้าม (Q2) หากเลือกเขียนทับ ให้ตรวจ `sample:import_results` ในขอบเขตของ Sample เดิมทีละรหัสก่อนเขียน รหัสนอกขอบเขตไม่ถูกเขียนทับและแจ้งเป็นแถวผิด |
| [UC-IMP-02](../UseCaseDiagram/samples.svg#UC-IMP-02) · [US-IMP-02](../UserStory/Import.md#us-imp-02) | `sample:import_results` ตรวจขอบเขตของ Sample แต่ละรหัสในไฟล์ แถวที่ขอแก้ Sample นอกขอบเขตต้องถูกปฏิเสธ และผลเดิมของ Sample นั้นคงอยู่ |
| [UC-IMP-03](../UseCaseDiagram/samples.svg#UC-IMP-03) · [US-IMP-03](../UserStory/Import.md#us-imp-03) | หากทีมเลือกให้ดาวน์โหลดรายงานแถวผิด ให้ใช้สิทธิ์นำเข้าที่ตรงกับงานต้นทาง (`sample:import_create` หรือ `sample:import_results`) ผู้ขอรับรายงานได้เฉพาะแถวที่ตนส่งในรอบนั้น |
| [UC-EXP-01](../UseCaseDiagram/samples.svg#UC-EXP-01) · [US-EXP-01](../UserStory/Export.md#us-exp-01) | `sample:export_records` ใช้ได้ทั้งการส่งออกทั้งหมด (Bulk) และการส่งออกตามตัวกรอง ระบบคำนวณชุดที่ส่งจริงจากขอบเขตของผู้ขอร่วมกับตัวกรอง (Q1) |
| [UC-EXP-02](../UseCaseDiagram/samples.svg#UC-EXP-02) · [US-EXP-02](../UserStory/Export.md#us-exp-02) | ตรวจสิทธิ์ประกอบทุกคำขอส่งออก Guest ได้ `401` ผู้ที่เข้าสู่ระบบแล้วขาดสิทธิ์ส่งออกได้ `403` การส่งออกทั้งหมดจำกัดเฉพาะ Sample ที่ได้รับสิทธิ์ การขอเจาะจงเฉพาะรหัสนอกขอบเขตถูกปฏิเสธ |
| [UC-DASH-01](../UseCaseDiagram/dashboard.svg#UC-DASH-01) · [US-DASH-01](../UserStory/Dashboard.md#us-dash-01) | `dashboard:view_internal` คำนวณยอดรวมจาก Sample ภายในขอบเขตที่มอบให้บัญชี |
| [UC-DASH-02](../UseCaseDiagram/dashboard.svg#UC-DASH-02) · [US-DASH-02](../UserStory/Dashboard.md#us-dash-02) | การกรองและล้างตัวกรองใช้ `dashboard:view_internal` เดิม เมื่อล้างตัวกรอง ยอดรวมกลับมาครบเฉพาะขอบเขตที่บัญชีดูได้ |
| [UC-DASH-03](../UseCaseDiagram/dashboard.svg#UC-DASH-03) · [US-DASH-03](../UserStory/Dashboard.md#us-dash-03) | เลื่อนไปหลังรุ่นแรก (Q7) |
| [UC-DASH-04](../UseCaseDiagram/dashboard.svg#UC-DASH-04) · [US-DASH-04](../UserStory/Dashboard.md#us-dash-04) | ทุกคนเห็นเฉพาะยอดที่เผยแพร่ ข้อมูลรายตัวอย่างและตัวกรองภายในต้องใช้สิทธิ์ของงานนั้น |

## ตัวอย่างสำหรับตรวจรับ

สมมติให้นักวิจัย A และ B นำเข้า Sample คนละหนึ่งรหัสในแล็บเดียวกัน ตัวอย่างต่อไปนี้ใช้ตรวจผลตามตารางสิทธิ์ MVP

| สถานการณ์ | ผลที่คาด |
|---|---|
| A ขอส่งออกทั้งหมด (Bulk) | ไฟล์มีเฉพาะรหัสของ A หาก A ขอส่งออกเฉพาะรหัสของ B ระบบปฏิเสธ |
| A เปิด Dashboard ภายใน | นับได้หนึ่ง Sample คือรหัสของ A |
| Admin แก้ `AFB1` ของ Sample ที่ A ลงทะเบียน | A ยังดูและส่งออก Sample ได้ B ยังเข้าถึงแถวนี้ไม่ได้ เจ้าของและเวลารับเดิม ส่วน `updated_by_id` เป็น Admin |
| A ยืนยันเขียนทับรหัสจาก Preview แล้วพบการชนเพิ่มขณะบันทึก | เฉพาะรหัสที่ยืนยันและผ่าน `sample:import_results` เขียนทับได้ รหัสที่เพิ่งชนรายงาน `DUPLICATE_REQUIRES_CONFIRMATION` ข้อมูลเดิมคงอยู่ |
| A นำเข้าไฟล์ลงทะเบียนที่มีรหัสเดิมของ A และรหัสของ B แล้วเลือกเขียนทับ | ระบบแจ้งรหัสซ้ำทั้งสองก่อนบันทึก รหัสของ A ถูกเขียนทับ รหัสของ B ถูกแจ้งเป็นแถวผิดและข้อมูลของ B คงเดิม |
| Administrator ส่งออกตามตัวกรองจังหวัดที่ตรงกับทั้งสองรหัส | ไฟล์มีทั้งสอง Sample และ Dashboard ภายในของ Administrator นับได้สอง Sample |
| Guest เปิด `/dashboard` และเรียก API ส่งออก | เห็นเฉพาะยอดรวมสาธารณะ กลุ่มที่มีน้อยกว่า 5 Sample ถูกซ่อน คำขอส่งออกได้ `401` |

<a id="q3"></a>

## สถานะการตัดสินใจ

**Q3 ตอบแล้ว** MVP ใช้ `Administrator`, `Researcher` และ `Guest` โดย Researcher ได้ขอบเขต “ตน” ทั้งสี่งาน (ดูยอดสรุปภายใน ดูรายการและรายละเอียด อัปเดตผลตรวจ และส่งออก) และ Administrator ได้ขอบเขต “แล็บ”

**ยังต้องยืนยัน** การกำหนดเจ้าของ Sample เก่าที่ไม่มี `recorded_by` ตอนย้ายข้อมูล ข้อเสนอตั้งต้นคือให้ Administrator กำหนดเจ้าของก่อนย้าย และระหว่างนั้นให้เห็นได้เฉพาะ Administrator [รายละเอียดที่ยังต้องยืนยัน](../UserStory/USER_STORIES.md#follow-ups)

**Q1, Q2, Q6 และ Q7** ตอบแล้วและมีผลต่อแถวที่เกี่ยวข้องในตารางนี้ ได้แก่ การส่งออกแบบ Bulk หรือตามตัวกรอง การถามก่อนเขียนทับรหัสเดิม การเลื่อน `homepage:edit` และ `dashboard:simulate_threshold` และการเปิดยอดรวมสาธารณะ [คำตอบของทีม](../UserStory/USER_STORIES.md#open-decisions)
