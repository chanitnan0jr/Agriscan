# `internal/locations` — Canonical Province Catalog

แหล่งข้อมูลกลางของ 77 จังหวัดไทย: ชื่อ canonical ภาษาอังกฤษ ชื่อไทย ภูมิภาค (6 ภูมิภาค) พิกัด และอำเภอแนะนำ ใช้ร่วมกันโดยฟอร์ม Sample, Import, Weather และ `sample-filter-options` เพื่อให้ชื่อจังหวัดเขียนผิดไม่ถูกบันทึกและไม่หลุดจากแผนที่หรือการค้นหาสภาพอากาศ

> **เอกสารอ้างอิง:** [API Contract §2.2](../../../doc/APIContract/README.md#sample-writes) · [`internal/samples`](../samples/README.md) · [`internal/ingestion`](../ingestion/README.md) · [`internal/weather`](../weather/README.md)

---

## 1. โครงสร้างไฟล์ (1:1 Test Pairing)

| ไฟล์ | ไฟล์เทสคู่กัน | หน้าที่หลัก |
|---|---|---|
| [`provinces.go`](./provinces.go) | [`provinces_test.go`](./provinces_test.go) | ตารางข้อมูล 77 จังหวัด (`Name`, `NameTH`, `Region`, พิกัด) เรียงตามชื่ออังกฤษ |
| [`districts.go`](./districts.go) | [`districts_test.go`](./districts_test.go) | อำเภอแนะนำ 530 รายการของ 38 จังหวัดจาก `thailandLocations.ts` ของระบบเดิม อีก 39 จังหวัดไม่มี |
| [`locations.go`](./locations.go) | [`locations_test.go`](./locations_test.go) | `All`, `Regions`, `Lookup`, `LookupRegion`, `Validate` และตาราง alias ที่สร้าง map ครั้งเดียวตอนโหลดแพ็กเกจ |

---

## 2. กติกา

- **`Lookup(raw)`**: เทียบแบบไม่แยกตัวพิมพ์ และตัดทุกอย่างที่ไม่ใช่ตัวอักษร (ช่องว่าง จุด ขีด ตัวเลข) รวมสระที่พิมพ์แยกตัวแล้วหน้าตาเหมือนกัน (`ํ`+`า` = `ำ`, `เเ` = `แ`) รับชื่ออังกฤษ ชื่อไทย (มีหรือไม่มี `จังหวัด` นำหน้า) และชื่อเรียกอื่นที่ปรับรูปแล้วยังไม่ตรง (`Bangkok Metropolis`, `Krung Thep`, `กรุงเทพฯ`, `กทม`, `Phra Nakhon Si Ayutthaya`, `อยุธยา`) สะกดอย่าง `Chon Buri`, `Lop Buri`, `Si Sa Ket`, `Phangnga` ตรงกับชื่อ canonical หลังปรับรูปจึงไม่ต้องมี alias เทสยืนยันว่าไม่มีคำสะกดใดชี้ไปสองจังหวัด
- **`LookupRegion(raw)`**: รับหกภูมิภาค (`Northern`, `Northeastern`, `Central`, `Eastern`, `Western`, `Southern`) ชื่อไทยทั้งแบบมีและไม่มี `ภาค` และคำย่อ `North`/`South`/`East`/`West`/`Northeast`/`Isan`/`อีสาน`
- **`Validate(region, province)`**: ฟังก์ชันเดียวที่ validator ของ `samples` และ parser ของ `ingestion` เรียก คืนจังหวัด canonical หรือ `Issue{Field, Code, Message}`: จังหวัดไม่รู้จัก → `INVALID_ENUM` ที่ `province`, ภูมิภาคไม่ใช่ภูมิภาคของจังหวัด → `REGION_MISMATCH` ที่ `region` ข้อความบอกภูมิภาคที่ถูก `region` ว่างหมายถึงข้ามการเทียบ ใช้ตอน `PATCH` ที่ส่งเฉพาะ `province` และตอนนำเข้าโหมด `create` ที่ไม่กรอก `region` ผู้เรียกต้องตรวจค่าว่างก่อน
- **อำเภอ**: เป็นข้อเสนอแนะเท่านั้น ไม่ถูกตรวจ `All()` และ `Districts` เป็นข้อมูลที่ใช้ร่วมกัน ห้ามแก้ค่า
- **ไม่มี data migration**: แถวใน DB ที่บันทึกก่อนมี catalog อาจมีจังหวัดนอก catalog ยังอ่านได้ และแก้ฟิลด์อื่นได้
