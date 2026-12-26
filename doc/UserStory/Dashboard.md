# User Stories: Dashboard (`US-DASH-*`)

> **เอกสารหลัก**: [USER_STORIES.md](./USER_STORIES.md)  
> **สถานะเอกสาร**: ฉบับปรับปรุงตามข้อสรุป Q1–Q7 (22 พฤศจิกายน 2026) และมติเจ้าของระบบเรื่องขอบเขตข้อมูล (26 ธันวาคม 2026) กับ Snapshot สาธารณะ (27 ธันวาคม 2026) อ้างอิงหลักฐานจากการอ่านโค้ดและไฟล์เทสต์ใน repository  
> **สถานะการพัฒนา (ตามโค้ด)**: `US-DASH-01` `IMPLEMENTED` · `US-DASH-02` `IMPLEMENTED` · `US-DASH-03` `DEFERRED` · `US-DASH-04` `IMPLEMENTED` (โค้ดฝั่งอ่านใน frontend และ publisher ใน backend พร้อม ยังไม่ยืนยันการ deploy) · หลักฐานและ Traceability ใน [USER_STORIES.md §3.1–3.2](./USER_STORIES.md#implementation-status)

---

## สรุป Actor และ Action ที่เกี่ยวข้อง

| Actor | Action ที่เกี่ยวข้อง | ขอบเขตข้อมูลใน MVP (ปัจจุบัน) | หมายเหตุ |
|---|---|---|---|
| `Guest` | `dashboard:view_public` | ยอดสรุปสาธารณะ (`public_aggregate`) | **เปิดใช้ในรุ่นแรก (Q7)** ดูยอดรวมทุกขนาดกลุ่มโดยไม่ปกปิดกลุ่มเล็ก (มติ 27 ธันวาคม 2026) และไม่มีข้อมูลรายตัวอย่าง โดยไม่ต้องเข้าสู่ระบบ |
| `Administrator` | `dashboard:view_internal` | `lab_all_samples` | ดูยอดสรุปและกราฟ NASA POWER ได้ทั้งแล็บ |
| `Head researcher` | `dashboard:view_internal` | `lab_all_samples` | ดูยอดสรุปและกราฟ NASA POWER ได้ทั้งแล็บ (มติเจ้าของระบบ 26 ธันวาคม 2026) |
| `Researcher` | `dashboard:view_internal` | `lab_all_samples` | ดูยอดสรุปและกราฟ NASA POWER ได้ทั้งแล็บ (Q3 เคยกำหนดขอบเขตของตน ถูกแทนที่เมื่อ 26 ธันวาคม 2026) |
| `Research assistant` | `dashboard:view_internal` | `lab_all_samples` | ดูยอดสรุปและกราฟ NASA POWER ได้ทั้งแล็บ เหมือนบทบาทงานแล็บอื่น แม้สิทธิ์แก้ไขและนำเข้าผลของบทบาทนี้จะจำกัดที่ `own_samples` (มติ 26 ธันวาคม 2026) |
| `General user` (`user`) | `dashboard:view_public` | `public_aggregate` | เข้าสู่ระบบแล้วแต่ไม่มี `dashboard:view_internal` จึงเห็น Public Dashboard ที่ `/dashboard` (เรียก API ภายในได้ `403 INSUFFICIENT_PERMISSION`) |
| `Custom Role (Future)` | `dashboard:view_internal` *(หลัง MVP)* | ตามที่กำหนดเมื่อเปิดใช้ | เช่น *Lab Viewer* ที่ดูเฉพาะยอดสรุปแต่ไม่มีสิทธิ์ส่งออกรายตัวอย่าง |

`dashboard:view_internal` เป็น Action ที่แยกจากสิทธิ์ส่งออกรายตัวอย่าง `sample:export_records` (`[ทีมยืนยัน]`) ขอบเขต `lab_all_samples` ใช้กับทั้ง `GET /api/v1/dashboard` และ `GET /api/v1/dashboard/weather` โค้ดยังกรองด้วย `recorded_by_id` เมื่อ policy ให้ `own_samples` เท่านั้น ซึ่งปัจจุบันไม่มีบทบาทใดได้ `own_samples` สำหรับ Action นี้

> **หมายเหตุ Q5 และ Q7**: รุ่นแรกรวม **Public Dashboard (`US-DASH-04`)** และ **กราฟสภาพอากาศ NASA POWER**, นับ `Positive Samples` จากค่าสารพิษ `> 0` โดย **ตัดการ์ดและตัวชี้วัดที่อิงเกณฑ์ EU Safety Threshold (`Above Safety Threshold`, `Risk Level`) ออกจาก Dashboard รุ่นแรกทั้งหมด** และ **เลื่อน Threshold Simulation (`US-DASH-03` / `dashboard:simulate_threshold`) ไปหลังรุ่นแรก** ส่วนการปกปิดกลุ่มเล็กที่เคยรวมอยู่ใน Q7 ถูกแทนที่ด้วยมติเจ้าของระบบ 27 ธันวาคม 2026 ให้ไฟล์สาธารณะแสดงยอดสรุปทุกขนาดกลุ่ม

---

## รายละเอียด User Stories

<a id="us-dash-01"></a>

### `US-DASH-01`: ดูยอดสรุปภาพรวมของ Sample และกราฟสภาพอากาศ NASA POWER บน Dashboard ภายใน
- **ที่มาของกติกา** `[ทีมยืนยัน]` (Q3, Q4, Q5, Q7 และมติเจ้าของระบบ 26 ธันวาคม 2026) และ `[พบในระบบเดิม]` เกณฑ์รับงานด้านล่างใช้หนึ่งรหัสต่อหนึ่ง Sample ตามสูตรของรุ่น Rewrite
- **User Story**:  
  **ในฐานะ** `Administrator`, `Head researcher`, `Researcher` หรือ `Research assistant`  
  **ฉันต้องการ** ดูข้อมูลสรุปของ Sample ทั้งแล็บที่นำเข้าบน Dashboard ภายใน (KPI หลัก, แผนที่และอันดับการตรวจพบรายจังหวัด, กราฟการกระจายสารพิษและชนิดสินค้า, สถิติการปนเปื้อนร่วม และกราฟสภาพอากาศ NASA POWER)  
  **เพื่อ** ติดตามสถานการณ์การปนเปื้อนและบริบทสภาพอากาศทั้งแล็บโดยไม่ต้องไล่ดูทีละแถว โดยสิทธิ์ดู Dashboard ยังเป็น Action แยกจากสิทธิ์ส่งออกรายตัวอย่าง
- **สิทธิ์และขอบเขตข้อมูลที่เกี่ยวข้อง**:
  - Action: `dashboard:view_internal` (แยกจาก `sample:export_records`)
  - ขอบเขตข้อมูลใน MVP: ทั้ง 4 บทบาทงานแล็บ (`Administrator`, `Head researcher`, `Researcher`, `Research assistant`) = `lab_all_samples` (มติเจ้าของระบบ 26 ธันวาคม 2026 แทนขอบเขตของตนเดิมของนักวิจัยใน Q3)
- **Acceptance Criteria (Given / When / Then)**:
  1. **นับหนึ่งรหัสต่อหนึ่ง Sample** ตามเกณฑ์ตรวจรับของ Q5
     **Given** ผู้ใช้มีสิทธิ์เห็นชุดข้อมูลที่ประกอบด้วย Sample หนึ่งรหัส (เช่น `LAB-2026-001`) และผลตรวจหลายรายการ (`AFB1 = 7.5`, `DON = 500` และสารอื่นที่บันทึกเป็น `<LOD`)  
     **When** ดูจำนวน Sample ของชุดนั้นบน Dashboard ภายใน  
     **Then** ยอดตัวอย่าง (`Total Samples`) เท่ากับ `1`
  2. **รวม Sample ที่ไม่มี `collection_date` ในมุมมองเริ่มต้น (`All Time`)** `[พบในระบบเดิม]`:  
     **Given** ชุดข้อมูลมี Sample ที่นำเข้าโดยไม่มี `collection_date` (`null`)  
     **When** เปิด Dashboard ภายในในมุมมองเริ่มต้น `All Time`  
     **Then** Sample ดังกล่าวถูกนับรวมอยู่ใน KPI และกราฟสรุปครบถ้วน (ไม่ถูกตัดออกด้วยตัวกรองวันที่ซ่อนอยู่)
  3. **นับ `Positive Samples` จากค่าสารพิษ `> 0` โดยไม่มีตัวชี้วัดเกณฑ์ EU ในรุ่นแรก** `[ทีมยืนยัน]` (Q4, Q5):  
     **Given** ชุดข้อมูลมี 2 Sample โดย Sample ที่ 1 มี `AFB1 = 2.0 ug/kg` (`> 0`) และ Sample ที่ 2 มีผลทุกสารเป็น `<LOD` (`0.0`)  
     **When** ดู KPI และกราฟสรุปบน Dashboard ภายใน  
     **Then** `total_samples = 2`, `positive_samples = 1`, `positive_pct = 50` หากตัวแรกมีผลบวกเพิ่มอีกหนึ่งสาร ยอดทั้งสามยังเท่าเดิม หากเพิ่ม Sample ที่ยังไม่มีผลตรวจ ยอดรวมเป็น 3 และยอด Positive ยังเป็น 1 ตัวอย่างที่มีผลบวกเพียง `0.00001` ต้องนับเป็น Positive ด้วย สูตรนี้ใช้กับชุด Sample หลังตรวจสิทธิ์และกรองข้อมูล [สัญญา Dashboard](../APIContract/README.md#dashboard-counts)
  4. **แสดงกราฟสภาพอากาศ NASA POWER ควบคู่ข้อมูลสรุป** `[ทีมยืนยัน]` (Q7) + `[พบในระบบเดิม]`:  
     **Given** ผู้ใช้เปิด Dashboard ภายใน (ภาพรวมเริ่มต้นหรือพื้นที่ที่เลือก)  
     **When** ระบบโหลดส่วน Environmental Analysis (`NASA POWER`)  
     **Then** แสดงค่าสรุปและกราฟรายวัน 4 พารามิเตอร์ ได้แก่ อุณหภูมิอากาศ (`T2M`, °C), ความชื้นสัมพัทธ์ (`RH2M`, %), ปริมาณฝน (`PRECTOTCORR`, mm/hour), และอุณหภูมิผิวดิน (`TS`, °C) พร้อมใช้แคชฝั่งเซิร์ฟเวอร์เพื่อลดการเรียก API ซ้ำ หาก NASA POWER API ขัดข้องให้ใช้ข้อมูลแคชเดิม (stale fallback) หรือแสดงข้อความ `"Weather data is unavailable."` โดยไม่กระทบการแสดงผลส่วนอื่นของ Dashboard
  5. **ไม่ปกปิดตัวเลขของกลุ่มย่อยบน Dashboard ภายใน และใช้ป้าย n<5 เป็นเพียงการลดน้ำหนักการแสดงผล** `[พบในระบบเดิม]`:  
     **Given** ชุดข้อมูลทั้งแล็บมีจังหวัดหรือกลุ่มสินค้าที่มีจำนวนเพียง 2 Sample  
     **When** เปิด Dashboard ภายในหลังเข้าสู่ระบบด้วยบทบาทงานแล็บ  
     **Then** Dashboard แสดงยอดสรุปจริง (`Total Samples = 2`) และแสดงจังหวัด/กลุ่มสินค้าพร้อมตัวเลขจริงไม่เป็น `null` กลุ่มที่มีน้อยกว่า 5 Sample จะมีป้าย `n<5` แสดงจาง และไม่นับใน hotspot ยอดนิยม ประโยคสินค้าที่มีอัตราการตรวจพบสูงสุด หรือ KPI Highest-risk commodity เท่านั้น ซึ่งเป็นพฤติกรรมบนจอภายในคนละเรื่องกับไฟล์ Snapshot สาธารณะที่ไม่ปกปิดกลุ่มเล็ก
  6. **บังคับขอบเขตข้อมูลตาม Role และจัดการกรณีไม่มีข้อมูล/ไม่มีสิทธิ์** `[ทีมยืนยัน]` (Q3 แยก Action; ขอบเขตตามมติเจ้าของระบบ 26 ธันวาคม 2026):  
     **Given** นักวิจัย A (`Researcher`) และผู้ช่วยวิจัย B (`Research assistant`) นำเข้า Sample คนละหนึ่งรหัสในแล็บเดียวกัน หรือผู้ใช้ไม่มีสิทธิ์ `dashboard:view_internal`  
     **When** เปิด `/dashboard` หรือเรียก API Dashboard ภายใน  
     **Then** ทั้งนักวิจัย A, ผู้ช่วยวิจัย B และ `Administrator` เห็นยอดทั้งแล็บเท่ากัน (`2 Samples`), หากขอบเขตทั้งแล็บยังไม่มีข้อมูลระบบแสดงสถานะว่างชัดเจน, ส่วนผู้ที่ไม่มี `dashboard:view_internal` เมื่อเปิด `/dashboard` ระบบแสดง Public Dashboard แทน และเมื่อเรียก API ภายในโดยตรงระบบปฏิเสธด้วย `401 Unauthorized` (`MISSING_TOKEN` สำหรับ `Guest`) หรือ `403 Forbidden` (`INSUFFICIENT_PERMISSION` สำหรับ `General user` หรือบัญชีที่ขาดสิทธิ์)
- **หลักฐานจากระบบเดิม**:
  - `frontend/src/components/surveillance/SurveillanceDashboard.tsx` (`SurveillanceDashboard`, `KPICards`, `PublicHealthSummary`, `RegionalRiskMap`, `RegionalRiskRanking`, `MycotoxinAnalysis`, `CoContaminationAnalysis`, `EnvironmentalKinetics`)
  - `frontend/src/components/surveillance/EnvironmentalKinetics.tsx` (`EnvironmentalKinetics` — กราฟ 4 พารามิเตอร์ `T2M`, `RH2M`, `PRECTOTCORR`, `TS` และสถานะ fallback)
  - `backend/samples/services/nasa_power_service.py` (`NasaPowerService`, `NASA_POWER_PARAMETERS`, `get_environmental_correlation`, `get_cached_environmental_correlation`, stale cache fallback)
  - `backend/samples/views.py` (`SampleViewSet.analytics_dashboard`, `analytics_environmental_correlation`, `statistics`)
  - `backend/samples/services/dashboard_payload_service.py` (`DashboardPayloadService.build` บรรทัด 51 ใช้ `enforce_privacy=False` สำหรับผู้ใช้ที่เข้าสู่ระบบ, `_environmental`)
  - `backend/samples/services/analytics_service.py` (`AnalyticsService.get_overview`, `get_co_contamination`)
  - `backend/samples/tests/test_dashboard_snapshot.py` (`test_canonical_dashboard_endpoints_require_authentication`, `test_authenticated_dashboard_does_not_apply_public_small_group_suppression`, `test_new_and_removed_toxins_and_empty_results_remain_renderable`)
  - `backend/samples/tests/test_analytics.py` (`test_overview_kpis`, `test_co_contamination`, `test_environmental_correlation`, `test_environmental_correlation_falls_back_to_stale_cache_when_api_fails`), `backend/samples/tests/test_statistics.py`
  - **ช่องว่างระบบเดิมที่พบ**:
    1. `AnalyticsService.get_overview` (`analytics_service.py` บรรทัด 160-171) คำนวณ `positive_pct` ด้วย `above_threshold_samples / total_samples` ทำให้แสดงตัวเลขเดียวกับ `above_threshold_pct` — รุ่น Rewrite แก้ให้นับ `Positive Samples` จาก `value > 0` และตัดตัวชี้วัดเกณฑ์ EU ออกตาม Q5
    2. ตัวอย่างที่นำเข้าเฉพาะ `screening_result = 'positive'` โดยไม่มีแถว `MycotoxinResult` ไม่ถูกนับในยอดตรวจพบ/positive บน Dashboard *(ดู [ประเด็นย่อย](./USER_STORIES.md#follow-ups))*
    3. `SurveillanceDashboard.tsx` ส่ง `delta: 0` คงที่ให้ `KPICards` ทุกใบ (บรรทัด 423-428), แสดงคำว่า `"Real-time"` (บรรทัด 408) แม้กำลังแสดงข้อมูล Snapshot, และการ์ด `High Risk Regions` แสดงคำอธิบาย `"Province count"` ทั้งที่ค่าจริงนับจำนวนภูมิภาค
    4. `analytics_dashboard` แสดงข้อมูลทั้งแล็บให้ `research_assistant` (ไม่กรองเจ้าของ) ขณะที่ `statistics` (`views.py` บรรทัด 213-218) กรองเฉพาะของตนเอง — รุ่น Rewrite บังคับขอบเขตของ `dashboard:view_internal` ที่ฝั่งเซิร์ฟเวอร์ และตามมติเจ้าของระบบ 26 ธันวาคม 2026 ทั้ง 4 บทบาทงานแล็บใช้ขอบเขต `lab_all_samples` เท่ากัน (Q3 เดิมเคยกำหนดให้นักวิจัยเห็นเฉพาะของตนและถูกแทนที่แล้ว)

---

<a id="us-dash-02"></a>

### `US-DASH-02`: กรองและเจาะดูข้อมูลสรุปบน Dashboard ตามช่วงเวลา พื้นที่ และชนิดสินค้า
- **ที่มาของกติกา**: `[ทีมยืนยัน]` (Q3, Q5, Q7) + `[พบในระบบเดิม]`
- **User Story**:  
  **ในฐานะ** `Administrator`, `Head researcher`, `Researcher` หรือ `Research assistant`  
  **ฉันต้องการ** กรองข้อมูลบน Dashboard ภายในตามช่วงวันที่ ภูมิภาค จังหวัด (รวมถึงคลิกเลือกจากแผนที่/อันดับจังหวัด) และชนิดสินค้า  
  **เพื่อ** เจาะลึกดูสถานการณ์การตรวจพบสารพิษและสภาพอากาศ NASA POWER ในพื้นที่ ช่วงเวลา หรือชนิดสินค้าที่สนใจได้ทันที
- **สิทธิ์และขอบเขตข้อมูลที่เกี่ยวข้อง**:
  - Action: `dashboard:view_internal`
  - ขอบเขตข้อมูลใน MVP: กรองเฉพาะภายในชุดข้อมูลที่ผู้ใช้มีสิทธิ์เห็น ซึ่งปัจจุบันคือทั้งแล็บ (`lab_all_samples`) สำหรับทั้ง 4 บทบาทงานแล็บ (มติเจ้าของระบบ 26 ธันวาคม 2026)
- **Acceptance Criteria (Given / When / Then)**:
  1. **กรองตามจังหวัดหรือชนิดสินค้าพร้อมอัปเดตกราฟ NASA POWER** `[ทีมยืนยัน]` + `[พบในระบบเดิม]`:  
     **Given** มีข้อมูลในขอบเขตสิทธิ์ของผู้ใช้อยู่ 2 จังหวัด (Bangkok 1 ตัวอย่าง, Chiang Mai 1 ตัวอย่าง)  
     **When** ผู้ใช้เลือกตัวกรอง `Province = Bangkok` (หรือคลิก Bangkok บนแผนที่/ตารางอันดับ)  
     **Then** KPI, แผนที่, กราฟสารพิษ, Co-contamination และกราฟสภาพอากาศ NASA POWER อัปเดตแสดงข้อมูลของ Bangkok (`Total Samples = 1`, พิกัดสภาพอากาศของ Bangkok) และสามารถล้างตัวกรองกลับสู่ภาพรวมในขอบเขตสิทธิ์เดิมได้
  2. **กรองตามช่วงวันที่เทียบกับ `All Time`** `[พบในระบบเดิม]`:  
     **Given** ชุดข้อมูลมี Sample ที่ `collection_date = 2026-05-12` และ Sample ที่ `collection_date = null`  
     **When** ผู้ใช้กำหนดช่วงวันที่ `2026-05-01` ถึง `2026-05-31` แล้วเปลี่ยนกลับเป็น `All Time`  
     **Then** ระหว่างเลือกช่วงวันที่ยอดสรุปนับเฉพาะ Sample ที่มี `collection_date` ในช่วงนั้น และเมื่อกลับเป็น `All Time` Sample ที่ไม่มีวันที่จะกลับมารวมตามเดิม
  3. **กรองแล้วได้ 0 รายการต้องยังปรับ/ล้างตัวกรองได้** `[ทีมยืนยัน]`:  
     **Given** ผู้ใช้เลือกเงื่อนไขตัวกรองที่ไม่มี Sample ตรงกัน (`total_samples = 0`)  
     **When** Dashboard แสดงผลลัพธ์  
     **Then** ระบบแสดงข้อความว่าไม่พบข้อมูลตามเงื่อนไข โดย **ยังคงแสดงแถบตัวกรอง (`DashboardFilterBar`)** เพื่อให้ผู้ใช้แก้ไขหรือล้างตัวกรองได้
  4. **แจ้งเตือนเมื่อโหลดข้อมูลตามตัวกรองล้มเหลว** `[พบในระบบเดิม]`:  
     **Given** API ขัดข้องขณะผู้ใช้เปลี่ยนตัวกรอง  
     **When** คำขอข้อมูลล้มเหลว  
     **Then** ระบบแสดงแถบแจ้งเตือนชัดเจนว่าข้อมูลที่เลือกยังไม่สามารถอัปเดตได้
- **หลักฐานจากระบบเดิม**:
  - `frontend/src/components/surveillance/SurveillanceDashboard.tsx` (`apiFilters`, `handleFilterChange`, `handleProvinceFilterSelect`)
  - `frontend/src/components/surveillance/DashboardFilterBar.tsx` (`DashboardFilterBar`)
  - `backend/samples/services/analytics_service.py` (`AnalyticsService._apply_filters`)
  - `backend/samples/tests/test_analytics.py` (`test_overview_filters_by_province`, `test_environmental_correlation_uses_requested_province_without_samples`), `frontend/src/lib/collectionDate.test.tsx`
  - **ช่องว่างระบบเดิมที่พบ**: ใน `SurveillanceDashboard.tsx` บรรทัด 308-318 มีเงื่อนไข `if (!activeSections || activeSections.overview.kpis.total_samples === 0)` ก่อนส่วนที่ render `<DashboardFilterBar />` (บรรทัด 325) ทำให้เมื่อผู้ใช้กรองแล้วได้ 0 ตัวอย่าง แถบตัวกรองหายไปทั้งหน้าและไม่มีปุ่มล้างตัวกรอง (ทำให้โค้ดข้อความ `"No sample data matched the selected filters."` ในบรรทัด 358-361 ไม่เคยทำงานจริงเมื่อกรองแล้วเหลือ 0)

---

<a id="us-dash-03"></a>

### `US-DASH-03`: จำลองเกณฑ์ความปลอดภัยสารพิษบน Dashboard (What-If Threshold Simulation) `[เลื่อนไปหลังรุ่นแรก]`
- **สถานะและที่มาของกติกา**: **`[เลื่อนไปหลังรุ่นแรก]` (ทีมยืนยันใน Q7 และ Q5 ว่าไม่นำ Threshold Simulation และเกณฑ์ EU เข้ารุ่นแรก)** + `[พบในระบบเดิม]` *(คงรายละเอียดไว้ใช้อ้างอิงเมื่อนำกลับมาพัฒนาในรุ่นถัดไป)*
- **User Story**:  
  **ในฐานะ** `Administrator` หรือผู้ใช้แล็บที่ได้รับสิทธิ์ `dashboard:simulate_threshold` (เช่น `Researcher` ที่ได้รับมอบเพิ่ม)  
  **ฉันต้องการ** ปรับค่าเกณฑ์ความเสี่ยงของสารพิษชั่วคราวบน Dashboard เพื่อดูผลกระทบต่อสัดส่วนตัวอย่างเกินเกณฑ์และระดับความเสี่ยงของพื้นที่  
  **เพื่อ** วิเคราะห์สถานการณ์เชิงนโยบาย (What-If Analysis) โดยไม่เปลี่ยนแปลงค่าเกณฑ์มาตรฐานหรือผลตรวจจริงในฐานข้อมูล
- **สิทธิ์และขอบเขตข้อมูลที่เกี่ยวข้อง (เมื่อเปิดใช้หลังรุ่นแรก)**:
  - Action: `dashboard:simulate_threshold` (ต้องถือร่วมกับ `dashboard:view_internal`)
  - ขอบเขตข้อมูล: คำนวณจำลองในระดับสรุปรวมตามขอบเขตสิทธิ์โดยไม่เขียนทับข้อมูลในฐานข้อมูล
- **Acceptance Criteria (เก็บไว้สำหรับรุ่นถัดไป)**:
  1. **จำลองเกณฑ์ใหม่โดยไม่กระทบฐานข้อมูล**:  
     **Given** Sample ข้าว (`rice`) มีผล `AFB1 = 2.0 ug/kg` (ปกติไม่เกินเกณฑ์มาตรฐาน = 5) และผู้ใช้มีสิทธิ์ `dashboard:simulate_threshold`  
     **When** ปรับเกณฑ์จำลองของ `AFB1` สำหรับ `rice` เป็น `1.0`  
     **Then** Dashboard คำนวณ KPI (`Simulated High Risk`) และระดับความเสี่ยงพื้นที่ใหม่โดยนับ Sample นี้อยู่ในกลุ่มเกินเกณฑ์ แต่ค่าในฐานข้อมูลยังคงเดิม
  2. **รีเซ็ตกลับสู่เกณฑ์มาตรฐาน**:  
     **Given** ระบบอยู่ในโหมดจำลอง  
     **When** กด `Reset All`  
     **Then** ตัวเลขทั้งหมดกลับไปคำนวณด้วยเกณฑ์มาตรฐาน
  3. **ปฏิเสธค่าที่ไม่ถูกต้องและผู้ใช้ไม่มีสิทธิ์**:  
     **Given** ส่งค่าเกณฑ์ติดลบ/ไม่ใช่ตัวเลข หรือบัญชีที่ไม่มีสิทธิ์ `dashboard:simulate_threshold` ส่งคำขอจำลอง  
     **When** เรียก API จำลอง  
     **Then** ค่าผิดรูปแบบถูกปฏิเสธด้วย `400 Bad Request` และผู้ใช้ที่ไม่มีสิทธิ์ไม่เห็นแผงจำลองพร้อมถูกปฏิเสธด้วย `403 Forbidden`
- **หลักฐานจากระบบเดิม**:
  - `frontend/src/components/surveillance/DynamicThresholdControl.tsx` (`DynamicThresholdControl`)
  - `frontend/src/components/surveillance/SurveillanceDashboard.tsx` (`canSimulateThresholds`)
  - `backend/samples/views.py` (`SampleViewSet.analytics_dashboard_simulate`, `analytics_threshold_simulation`, `get_permissions` ใช้ `IsAdminOrResearchRole`)
  - `backend/samples/services/analytics_service.py` (`AnalyticsService.validate_threshold_overrides`, `simulate_threshold`)
  - `backend/samples/tests/test_analytics.py` (`test_threshold_simulation`, `test_threshold_simulation_requires_researcher_role`, `test_threshold_simulation_returns_400_for_invalid_overrides`)
  - **ช่องว่างระบบเดิมที่พบ**: `DynamicThresholdControl.tsx` (บรรทัด 36) ล็อก `targetCommodity` ไว้เฉพาะ `commodityOptions[0]` ทำให้ผู้ใช้ไม่สามารถเลือกจำลองเกณฑ์ตามชนิดสินค้าอื่นได้ และ `AnalyticsService.simulate_threshold` (บรรทัด 293, 347) นับผลตรวจ `value = 0` ว่าตรวจพบ (`is_isnull=False`) ไม่เหมือน `get_overview` ที่ใช้ `value > 0`

---

<a id="us-dash-04"></a>

### `US-DASH-04`: ดูข้อมูลสรุปบน Public Dashboard โดยปกป้องข้อมูลส่วนบุคคลและรายตัวอย่าง
- **ที่มาของกติกา**: `[ทีมยืนยัน]` (Q3, Q5, Q7 — เปิดใช้ในรุ่นแรกสำหรับ `Guest`) + `[พบในระบบเดิม]` และมติเจ้าของระบบ 27 ธันวาคม 2026 ที่ให้เผยแพร่ทุกขนาดกลุ่มแทนการปกปิดกลุ่มเล็กของ Q7 (กติกาไม่เปิดเผยข้อมูลรายตัวอย่างและข้อมูลบัญชียังคงเดิม)
- **User Story**:  
  **ในฐานะ** `Guest` (ผู้เยี่ยมชมที่ไม่ได้เข้าสู่ระบบ รวมถึง `General user` ที่เข้าสู่ระบบแต่ไม่มี `dashboard:view_internal`)  
  **ฉันต้องการ** ดูข้อมูลสรุปภาพรวมสถานการณ์สารพิษระดับสาธารณะและข้อมูลสภาพอากาศบน Dashboard ได้โดยไม่ต้องเข้าสู่ระบบ  
  **เพื่อ** รับทราบแนวโน้มความปลอดภัยอาหารระดับประเทศ/ภูมิภาค โดยมั่นใจว่าข้อมูลรายตัวอย่างและข้อมูลระบุตัวบุคคลได้รับการปกป้อง
- **สิทธิ์และขอบเขตข้อมูลที่เกี่ยวข้อง**:
  - Action: `dashboard:view_public` (ขอบเขต `public_aggregate` ทั้งในตาราง policy และในไฟล์สรุปที่อ่านโดยไม่ต้องยืนยันตัวตน)
  - ขอบเขตข้อมูล: เฉพาะข้อมูลสรุปรวม (`public_aggregate`) ของทั้งแล็บทุกขนาดกลุ่ม ไม่ปกปิดกลุ่มเล็กและไม่ซ่อนกลุ่มเสริม ไม่มีข้อมูลรายตัวอย่าง ตัวกรองขั้นสูง หรือปุ่มส่งออกรายตัวอย่าง
- **Acceptance Criteria (Given / When / Then)**:
  1. **แสดงยอดสรุปสาธารณะโดยไม่มีฟิลด์ต้องห้ามและไม่มีตัวชี้วัดเกณฑ์ EU** `[ทีมยืนยัน]` (Q5, Q7) + `[พบในระบบเดิม]`:  
     **Given** มี Public Snapshot ที่เผยแพร่แล้วและผ่านการตรวจ schema และ checksum  
     **When** `Guest` เปิด `/dashboard`  
     **Then** ระบบแสดง KPI (นับ `Positive Samples` จาก `> 0` โดยไม่มีตัวชี้วัดเกณฑ์ EU), ตารางสรุปพร้อมแถบสัดส่วน, และค่าสรุปกับตารางรายวันของสภาพอากาศ NASA POWER จากฟิลด์ `weather` ของ Snapshot ที่เผยแพร่ไว้ (หากมีข้อมูลและไม่เป็น `unavailable`) โดยไม่มีฟิลด์ต้องห้าม (`sample_id`, `username`, `email`, `collected_by`, `updated_by`, `notes`, `raw_samples`, `raw_results`) ไม่มีตัวกรองเจาะลึกภายใน และไม่มีปุ่ม Export รายตัวอย่าง
  2. **แสดงยอดสรุปของทุกกลุ่มไม่ว่าจะมีจำนวนตัวอย่างน้อยเพียงใด** มติเจ้าของระบบ 27 ธันวาคม 2026 แทนการปกปิดกลุ่มเล็กของ Q7:  
     **Given** จังหวัดมี Sample น้อยกว่า 5 รายการ เช่น Bangkok มี 4 Sample และ Phuket มี 1 Sample  
     **When** สร้าง Public Snapshot v2 ด้วย `agriscan snapshot publish` และตรวจไฟล์ JSON หรือเปิด Public Dashboard  
     **Then** ไฟล์มีทั้ง Bangkok และ Phuket พร้อม `sample_count`, `positive_count` และ `positive_pct` จริง ชื่อจังหวัดอยู่ใน `filter_options.provinces` และแกนกราฟ/ตารางตามปกติ ค่า `suppressed_count` ใน `regional` และ `commodities` เท่ากับ `0`, KPI และ `co_contamination.summary` ไม่เป็น `null`, ตัวเลขไม่เป็น `null` เพราะกลุ่มเล็ก ไม่มีการซ่อนกลุ่มเสริมเพื่อกันการคำนวณย้อน และ heatmap แต่ละ cell มี `positive_count` เหมือน Dashboard ภายใน ทั้งนี้ในไฟล์ที่ Go สร้างค่าสตริง `dominant_toxin` เมื่อจังหวัดไม่มีสารพิษที่ตรวจพบเป็นบวก, `dominant_commodity` เมื่อไม่มีจำนวน Sample ของสินค้า และ `most_common_pair` เมื่อไม่มีคู่สารที่ปนเปื้อนร่วม จะเป็นข้อความ `"None"` ไม่ใช่ `null` ส่วน `null` ในไฟล์ไม่เกิดจากขนาดกลุ่ม ได้แก่ `filter_options.date_range` และ `data_through` ที่เป็น `null` เมื่อไม่มีวันเก็บตัวอย่างในชุดข้อมูล, `weather` ที่เป็น `null` เมื่อไม่มีจังหวัดหรือปิดแหล่งข้อมูลสภาพอากาศ และค่าอากาศ `{"status":"unavailable","data":null}` เมื่อไม่มีวันเก็บตัวอย่างหรือดึงข้อมูลอากาศไม่ได้ [ตัวอย่าง Public Snapshot](../APIContract/README.md#public-privacy) · [Snapshot v2](../../backend/internal/snapshot/README.md)
  3. **แจ้งสถานะเมื่อ Snapshot ล้าสมัยหรือโหลดไม่ได้** `[พบในระบบเดิม]`:  
     **Given** Snapshot เกินเวลา `expires_at` หรือยังไม่พร้อมใช้งาน/โหลดไม่สำเร็จ  
     **When** `Guest` เปิด `/dashboard`  
     **Then** หากโหลดไฟล์ที่ล้าสมัยได้ ระบบแสดงป้ายและข้อความเตือนว่าข้อมูลล้าสมัยพร้อมตัวเลขเดิม หากเครือข่ายหรือปลายทางขัดข้อง (เช่นเครือข่ายล้มเหลวหรือ HTTP 429/5xx) และมีสำเนาแคชที่ผ่านการตรวจ checksum แล้ว ระบบแสดงสำเนานั้นพร้อมข้อความแจ้งว่ามาจากแคช ถ้าไม่มีสำเนาให้แสดงข้อความแจ้งโหลดไม่สำเร็จพร้อมปุ่มลองใหม่ และถ้ายังไม่ได้ตั้งค่า `VITE_SNAPSHOT_URL` ให้แจ้งว่าระบบยังไม่ได้ตั้งค่าข้อมูลสาธารณะ
- **หลักฐานจากระบบเดิม**:
  - `frontend/src/components/surveillance/SurveillanceDashboard.tsx` (`staticEnabled`, `loadDashboardSnapshot`, `getSnapshotFreshness`)
  - `frontend/src/lib/dashboardSnapshot.ts` (`loadDashboardSnapshot`, `dashboardManifestSchema`, `dashboardSnapshotSchema`)
  - `backend/samples/services/dashboard_payload_service.py` (`DashboardPayloadService.build` เมื่อ `enforce_privacy=True`, `_visible_keys`, `_visible_stat_keys`, `_co_contamination`, `_environmental`)
  - `backend/samples/services/dashboard_snapshot_publisher.py` (`DashboardSnapshotPublisher`, `FORBIDDEN_FIELDS`, `validate_sections`, `publish`)
  - `backend/samples/management/commands/generate_dashboard_snapshot.py` (`Command`)
  - `backend/samples/tests/test_dashboard_snapshot.py` (`DashboardPayloadTests`, `test_snapshot_uses_only_cached_environmental_data`), `frontend/src/lib/dashboardSnapshot.test.ts`
  - **ช่องว่างระบบเดิมที่พบ**: ค่าเริ่มต้นของ `VITE_STATIC_DASHBOARD_ENABLED` ในระบบเดิมคือ `false` ทำให้ผู้เยี่ยมชมที่ไม่ได้เข้าสู่ระบบเมื่อเปิด `/dashboard` จะพบหน้า `"Unable to load dashboard data"` ทันที — รุ่น Rewrite เปิด Public Dashboard ให้ผู้ที่ไม่มี `dashboard:view_internal` ที่ `/dashboard` โดยไม่มีสวิตช์ปิดฟีเจอร์แล้วตาม Q7 (โค้ดปัจจุบันอ่านตำแหน่งไฟล์จาก `VITE_SNAPSHOT_URL` และไม่มีตัวแปร `VITE_STATIC_DASHBOARD_ENABLED` แล้ว)

---

## ช่องว่างระบบเดิมและข้อสรุปที่เกี่ยวข้อง

### ช่องว่างเฉพาะกลุ่ม Dashboard ที่ต้องแก้ไขในรุ่น Rewrite
- ปรับสูตร `Positive Samples` ให้นับจาก `value > 0` และตัดตัวชี้วัดเกณฑ์ EU ออกจาก Dashboard รุ่นแรก (Q5), ไม่ส่ง `delta: 0` คงที่และแก้ป้าย `"Real-time"` ให้ตรงกับแหล่งข้อมูล
- คงแถบ `DashboardFilterBar` ไว้เมื่อกรองแล้วได้ 0 ตัวอย่าง (`SurveillanceDashboard.tsx` L308-318)
- เปิดใช้งาน Public Dashboard สำหรับผู้ที่ไม่มี `dashboard:view_internal` ที่ `/dashboard` โดยไม่ต้องเข้าสู่ระบบ (Q7) และเผยแพร่ยอดสรุปทุกขนาดกลุ่มใน Snapshot v2 โดยไม่ปกปิดกลุ่มเล็กตามมติเจ้าของระบบ 27 ธันวาคม 2026

### ข้อสรุปที่มีผลต่อกลุ่ม Dashboard (ดูรายละเอียดใน [USER_STORIES.md](./USER_STORIES.md#open-decisions))
- **Q3 (ยืนยันแล้ว; ขอบเขตถูกแทนที่เมื่อ 26 ธันวาคม 2026)**: เดิม Q3 กำหนดให้นักวิจัยเห็น Dashboard ภายในของตนและ Administrator เห็นทั้งแล็บ ปัจจุบันทั้ง 4 บทบาทงานแล็บ (`Administrator`, `Head researcher`, `Researcher`, `Research assistant`) ใช้ `dashboard:view_internal` ขอบเขต `lab_all_samples` และ `General user` ไม่มี Action นี้ (เห็น Public Dashboard ที่ `/dashboard`)
- **Q4 (ยืนยันแล้ว)**: ช่องว่างและ `<LOD` บันทึกเป็น `0.0` (`is_below_lod=True`) จึงไม่ถูกนับเป็น `Positive (> 0)`
- **Q5 (ยืนยันแล้ว)**: `Positive Samples` นับจากค่าสารพิษ `> 0` และตัดการ์ด/ตัวชี้วัดที่อิงเกณฑ์ EU ออกจาก Dashboard รุ่นแรกทั้งหมด
- **Q7 (ยืนยันแล้ว; การปกปิดกลุ่มเล็กถูกแทนที่เมื่อ 27 ธันวาคม 2026)**: เปิด Public Dashboard (`US-DASH-04`) สำหรับ `Guest`, รวมกราฟสภาพอากาศ NASA POWER ในรุ่นแรก, และเลื่อน Threshold Simulation (`US-DASH-03`) ไปหลังรุ่นแรก ส่วนการปกปิดกลุ่มเล็กเดิมถูกแทนที่ด้วยมติเจ้าของระบบ 27 ธันวาคม 2026 ให้ Snapshot สาธารณะแสดงยอดสรุปทุกขนาดกลุ่ม (`suppressed_count = 0`, heatmap มี `positive_count`)
