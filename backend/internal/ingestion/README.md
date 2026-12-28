# `internal/ingestion` — Templates, Streaming Import & Background Per-Row Saving

โมดูลสร้างแม่แบบไฟล์ (CSV UTF-8 BOM / XLSX), ตรวจ Preview แบบ Stateless พร้อม Signed Token ยืนยันรหัสซ้ำ และบันทึกลง PostgreSQL 16 ในตัวทำงานเบื้องหลังครั้งละชุด (แถวที่ไม่ผ่านถูกรายงานเป็นรายแถว) โดยคงความละเอียดทศนิยมฐาน 10 และกติกา `<LOD` ตามสเปก

> **เอกสารอ้างอิง:** [API Contract](../../../doc/APIContract/README.md#import-confirmation) · [งานนำเข้าเบื้องหลัง](../../../doc/APIContract/README.md#import-jobs) · [Import User Story](../../../doc/UserStory/Import.md) · [`toxins.go`](../samples/toxins.go)

---

## 1. โครงสร้างไฟล์ (1:1 Test Pairing)

| Layer / Role | ไฟล์ | ไฟล์เทสคู่กัน | หน้าที่หลัก |
|---|---|---|---|
| Transport | [`handler.go`](./handler.go) | [`handler_test.go`](./handler_test.go) | ตรวจตัวตนและจำนวนอัปโหลดพร้อมกันก่อนอ่าน multipart จำกัดขนาดคำขอ รอคิวอ่านไฟล์ และส่ง JSON ของแถวผิดทีละรายการ |
| Business Logic | [`service.go`](./service.go) | [`service_test.go`](./service_test.go) | ตรวจสิทธิ์ตามโหมด (`requireModeScope`) แม่แบบ และ Preview ที่ค้นรหัสซ้ำเป็นชุด |
| Import Jobs | [`job.go`](./job.go) | [`job_test.go`](./job_test.go) | `Start` ตรวจการยืนยัน (`create`) หรือทั้งไฟล์ (`update`) แล้วเข้าคิว, `Jobs`/`Job` อ่านประวัติและผลตามขอบเขต, นิยาม `JobStore` |
| Worker | [`runner.go`](./runner.go) | [`runner_test.go`](./runner_test.go) | `RunJobs` ทำงานทีละงาน บันทึกครั้งละชุด ทำต่อหลังหยุด ตรวจสิทธิ์ปัจจุบัน และสั่งสำรองข้อมูล |
| Report | [`report.go`](./report.go) | [`report_test.go`](./report_test.go) | เก็บแถวที่ไม่ได้บันทึกเป็น gzip JSON และส่งออกแบบสตรีม |
| Persistence | [`store.go`](./store.go) | [`store_test.go`](./store_test.go) | `SaveRows` เขียนหลายแถวพร้อม `audit_logs` ใน transaction เดียว ผ่าน `InsertSamples` และ `SaveChanges` ของ [`internal/samples`](../samples/README.md) |
| Persistence (งาน) | [`job_store.go`](./job_store.go) | [`job_store_test.go`](./job_store_test.go) | ตาราง `import_jobs`, advisory lock ของตัวทำงาน และแถวที่บันทึกแล้วจาก `audit_logs` |
| Parser & Template | [`parser.go`](./parser.go) | [`parser_test.go`](./parser_test.go) | สร้างแม่แบบ, แยก `forEachCSVRecord`/`forEachXLSXRecord`, ตรวจหัวตาราง LC-MS/MS (`resolveTwoRowColumnDef`), `applyColumnCell`, UTF-8 และจำนวนช่อง CSV |
| XLSX Date Reader | [`xlsx.go`](./xlsx.go) | [`xlsx_test.go`](./xlsx_test.go) | อ่านชนิดและรูปแบบเซลล์วันที่จาก XML ชีตแรกแบบสตรีม (`resolveCellStyle` สแกน attribute รอบเดียว, `parseTypedXLSXDate`/`parseExcelSerialDate` และ hoisted `xlsxDateLayouts`) |
| Exact Decimal | [`samples/decimal.go`](../samples/decimal.go) | [`samples/decimal_test.go`](../samples/decimal_test.go) | แปลงค่าสารพิษเป็น fixed-point decimal string โดยไม่ผ่าน `float64` + sentinel `<LOD` |
| Preview Proof | [`token.go`](./token.go) | [`token_test.go`](./token_test.go) | `issuePreviewToken`/`verifyPreviewToken` ใช้ `*platform.HMACSigner` ร่วมกับระบบกลาง (อายุตาม `Config.PreviewTTL`, default `15m`) |

---

## 2. Endpoints & Rate Limits

| Endpoint | สิทธิ์ | Rate Limit (`main.go`) | หน้าที่ |
|---|---|---|---|
| `GET /api/v1/import-templates?mode=create\|update&format=csv\|xlsx` | `sample:import_create` หรือ `sample:import_results` | — | ดาวน์โหลดไฟล์แม่แบบ `13` คอลัมน์ (`create`: เฉพาะรายละเอียดตัวอย่าง เพิ่มคอลัมน์สารพิษด้วยรหัสเองเมื่อมีผลตรวจ) หรือ `42` คอลัมน์ (`update`: `sample_id`, `screening_result` + `40` toxins) |
| `GET /api/v1/import-templates?mode=update&format=columns` | `sample:import_results` | — | คืนชื่อคอลัมน์ผลตรวจสำหรับตัวเลือกของแม่แบบ XLSX |
| `POST /api/v1/import-templates` | `sample:view_list_detail` และ `sample:import_results` รายรหัส | `2 req/s, burst 5` | สร้างแม่แบบ Update XLSX จาก `sample_ids` สูงสุด 100 รายการและ `columns` ที่เลือก |
| `POST /api/v1/imports/preview` | `sample:import_create` หรือ `sample:import_results` ตามโหมด | `2 req/s, burst 5` | รับ multipart `mode` และ `file` คืน `total_rows`, `valid_rows`, `blank_toxin_cells`, `duplicate_sample_ids`, `unmatched_sample_ids`, `ignored_columns`, `failed_rows` และ `preview_token` สำหรับ `create` |
| `POST /api/v1/imports` | ตามโหมด และ `sample:import_results` ตามขอบเขตเมื่อ `overwrite` | `2 req/s, burst 5` | ตรวจการยืนยัน (`create`) หรือทั้งไฟล์ (`update`) เข้าคิว แล้วตอบ `202` พร้อมเลขงานก่อนบันทึกแถวแรก |
| `GET /api/v1/imports` | `sample:import_results` (`own`/`lab`) | — | ประวัติการนำเข้า ใหม่ไปเก่า (`before`, `limit`) |
| `GET /api/v1/imports/{id}` | `sample:import_results` (`own`/`lab`) | — | ความคืบหน้า และเมื่อจบแล้วมี `unmatched_sample_ids` กับ `failed_rows` |

ผู้ช่วยวิจัยเห็นเฉพาะประวัติและไฟล์ของตน ผู้ดูแลระบบ หัวหน้านักวิจัย และนักวิจัยเห็นทั้งแล็บ

คำขอ `POST` ใช้ rate limiter ต่อ IP ร่วมกัน ทุกเส้นทางต้องมี Bearer token และตั้ง `Cache-Control: no-store` สำหรับผลตอบกลับ [จุดลงทะเบียน routes](../../cmd/agriscan/main.go)

### ตัวอย่างสร้าง Sample จาก CSV

บันทึกไฟล์ `samples.csv` เป็น UTF-8 แล้วใช้ access token ของบัญชีที่มีสิทธิ์ `sample:import_create` [การเข้าสู่ระบบ](../auth/README.md)

```csv
sample_id,sub_type,region,province,collection_date,AFB1
LAB-2026-001,Rice,Central,Bangkok,2026-11-23,0.00001
```

```bash
API_URL=${API_URL:-http://127.0.0.1:8082}

curl --fail-with-body --silent --show-error "$API_URL/api/v1/imports/preview" \
  -H "Authorization: Bearer $ACCESS_TOKEN" \
  -F 'mode=create' \
  -F 'file=@samples.csv'
```

ตั้งค่า `PREVIEW_TOKEN` จากผล Preview แล้วส่งไฟล์เดิมกลับไป ตัวอย่างนี้ใช้ `skip` และส่ง `[]` เมื่อ Preview ไม่พบรหัสซ้ำ หากพบให้ตั้งค่า `CONFIRMED_DUPLICATE_IDS` เป็น JSON array ของรหัสทั้งหมดใน `duplicate_sample_ids`

```bash
curl --fail-with-body --silent --show-error "$API_URL/api/v1/imports" \
  -H "Authorization: Bearer $ACCESS_TOKEN" \
  -F 'mode=create' \
  -F 'file=@samples.csv' \
  --form-string "preview_token=$PREVIEW_TOKEN" \
  --form-string "confirmed_duplicate_ids=${CONFIRMED_DUPLICATE_IDS:-[]}" \
  --form-string 'duplicate_policy=skip'
```

คำตอบคือ `202` พร้อม `id` ของงาน ดูความคืบหน้าและผลได้ที่

```bash
curl --fail-with-body --silent --show-error "$API_URL/api/v1/imports/$IMPORT_ID" -H "Authorization: Bearer $ACCESS_TOKEN"
```

โหมด `update` ส่ง `mode=update` และ `file` ได้โดยตรง ใช้หัวตาราง `sample_id` กับ `screening_result` หรือคอลัมน์สารพิษอย่างน้อยหนึ่งคอลัมน์ หาก API เปิดใช้ `ORIGIN_VERIFY_SECRET` ให้ส่ง `X-Origin-Verify` ตามการตั้งค่าของเซิร์ฟเวอร์ [การตั้งค่า API](../../cmd/agriscan/README.md)

---

## 3. Flow การนำเข้าข้อมูล (Stateless Preview → งานเบื้องหลัง)

```mermaid
flowchart TD
    A["POST /api/v1/imports/preview"] --> B["ตรวจไฟล์และอ่าน CSV/XLSX ทีละแถว (ไฟล์ <= 20 MiB)"]
    B --> C["ค้น Sample ID ชุดละไม่เกิน 512 รหัส"]
    C -->|"mode = create"| D["Return duplicate_sample_ids + failed_rows + preview_token"]
    C -->|"mode = update"| E["Return unmatched_sample_ids + scope-checked failed_rows"]
    D --> F["POST /api/v1/imports (file + preview_token + confirmed_duplicate_ids + duplicate_policy)"]
    F --> G{"ยืนยัน Preview สำเร็จหรือไม่"}
    G -->|"Mismatch / Expired"| H["422 PREVIEW_INVALID"]
    G -->|"Valid"| JOB["CreateJob ใน import_jobs แล้วตอบ 202"]
    JOB --> I["RunJobs: อ่านไฟล์จากงาน ข้ามแถวที่บันทึกแล้ว รวมแถวที่เหลือเป็นชุดให้ SaveRows"]
    I -->|"New row"| J["InsertSamples: samples + mycotoxin_results + sample_process_logs"]
    I -->|"Confirmed & policy = overwrite"| K["Lock FOR UPDATE + Check Scope -> เขียนทับ (keep recorded_by_id & received_at)"]
    I -->|"Confirmed & policy = skip"| L["ตรวจว่ารหัสยังอยู่ก่อนนับ skipped_count"]
    M["POST /api/v1/imports (mode = update + file)"] --> Q["ตรวจไฟล์และประมาณขนาดรายงานทั้งชุด"]
    Q --> JOB
    I -->|"mode = update"| N["Lock FOR UPDATE + Check Scope -> เขียนผล (keep flagged, COALESCE screening_result)"]
    J --> W["audit_logs ของทุกแถวในชุด แล้ว commit"]
    K --> W
    N --> W
```

`create` นับแถวที่ผ่านการตรวจไฟล์ใน `valid_rows` รวมรหัสซ้ำ ส่วน `update` นับเฉพาะรหัสที่มีอยู่และอยู่ในขอบเขตของผู้ใช้ ผู้ช่วยวิจัยอัปเดตผลหรือเขียนทับได้เฉพาะตัวอย่างที่ตนบันทึก แถวของบัญชีอื่นได้รับ `SCOPE_FORBIDDEN` ผู้ดูแลระบบ หัวหน้านักวิจัย และนักวิจัยอัปเดตผลหรือเขียนทับได้ทั้งแล็บ เมื่อรหัสซ้ำเปลี่ยนไประหว่าง Preview และตอนบันทึก รหัสที่ยืนยันแล้วหายไป (`skip`) หรือ Sample ที่สร้างหลังงานเข้าคิว (`overwrite`) แถวที่เกี่ยวข้องได้ `DUPLICATE_REQUIRES_CONFIRMATION` และแถวอื่นทำต่อได้ [ตารางสิทธิ์](../rbac/README.md) · [กติกาการยืนยัน](../../../doc/APIContract/README.md#import-confirmation)

ระบบบันทึก audit log ของทุกแถวใน transaction เดียวกับข้อมูลของแถวนั้น พร้อม `import_id` และ `row_number` การเขียนทับและการอัปเดตผลใช้ `samples.SaveChanges` จึงเก็บค่าก่อนและหลังของทุกฟิลด์และสารพิษที่เปลี่ยน

### ตัวทำงานเบื้องหลัง ([`runner.go`](./runner.go))

- `runServe` เริ่ม `RunJobs` ในหนึ่ง goroutine ของ API งานใหม่ปลุกตัวทำงานทันที และตัวทำงานมองหางานเองทุก `Config.PollEvery` (`10s`) advisory lock ของตาราง `import_jobs` กันสอง process ทำพร้อมกัน
- ข้อผิดพลาดระดับไฟล์ตอบเป็น `4xx` ก่อนรับงานเสมอ: โหมด `update` ตรวจทั้งไฟล์ใน `Start` ส่วนโหมด `create` ตรวจไปแล้วใน Preview `Start` จึงตรวจ preview token และค้นรหัสที่ยืนยันหนึ่งครั้งก่อนเข้าคิว ถ้ารหัสนั้นเป็นของ Sample อื่นแล้วหรือ Sample หายไป ตอบ `422 PREVIEW_INVALID` ถ้าตัวทำงานรุ่นใหม่กว่าอ่านไฟล์ที่รับไว้ไม่ได้ งานจบเป็น `failed` พร้อม `INVALID_FILE_FORMAT`
- ตัวทำงานบันทึกครั้งละ `Config.ChunkRows` (`50`) แถวใน transaction เดียว แถวที่รหัสชนกัน ไม่พบ หรือนอกขอบเขตถูกปฏิเสธเฉพาะแถวนั้น ถ้าฐานข้อมูลไม่รับค่าของแถวใด ทั้งชุดจะย้อนกลับและถูกบันทึกใหม่ทีละแถว แถวเสียจึงถูกรายงานแถวเดียวและแถวอื่นยังถูกบันทึก ส่วน error ที่มาจากตัวฐานข้อมูลหรือการเชื่อมต่อ (`isOutage`) ไม่นับเป็นแถวเสีย งานหยุดไว้และทำต่อตามข้อถัดไป
- ตัวทำงานบันทึกความคืบหน้าทุก `Config.ProgressEvery` (`1s`) และอ่านบทบาทปัจจุบันก่อนบันทึกแต่ละชุด บัญชีที่ถูกปิดหรือหมดสิทธิ์ทำให้งานจบเป็น `failed` โดยแถวที่บันทึกแล้วยังอยู่
- เมื่อ process หยุดหรือฐานข้อมูลขัดข้อง งานคงสถานะ `processing` และถูกหยิบมาทำต่อ `WrittenRows` อ่าน `row_number` ที่บันทึกแล้วจาก `audit_logs` แถวเหล่านั้นถูกนับแต่ไม่เขียนซ้ำ
- panic ทำให้งานนั้นจบเป็น `INTERNAL_ERROR` และทำงานถัดไปต่อ
- วัดเมื่อ 25 ธันวาคม 2026 บนเครื่องพัฒนา (`GOMAXPROCS=2`, `GOMEMLIMIT=400MiB`, ทุกแถวมีผล 40 สาร): ตัวอย่างใหม่ 5,000 แถวใช้ 6.8 วินาที ผลตรวจของตัวอย่างเดิม 5,000 แถวใช้ 11.6 วินาที (ก่อนบันทึกเป็นชุด ตัวอย่างใหม่ 5,000 แถวใช้ 45 วินาที)
- เมื่อมีแถวที่เขียนในรอบนั้น ตัวทำงานสั่งสำรองข้อมูล แม้รอบนั้นจบด้วย error [Backup](../backup/README.md)

---

## 4. กติกา Domain, Security และ Parser Limits

- **ความละเอียดทศนิยมและ `<LOD`** ([`samples/decimal.go`](../samples/decimal.go))
  - ช่องว่าง, `"LOD"`, `"<LOD"`, `"ND"`, `"BDL"` และ `<` ตามด้วยตัวเลขที่รองรับ เช่น `"<0.5"` → `{Value: "0", IsBelowLOD: true}`
  - ตัวเลข `"0"`, `"0.0"`, `"+0"`, `"0e5"` → `{Value: "0", IsBelowLOD: false}`
  - รองรับตัวคั่นหลักพันและเลขวิทยาศาสตร์ (`e`/`E`) โดยจำกัดเลขชี้กำลังตั้งแต่ `-200` ถึง `200` และความยาวที่แปลงเป็นทศนิยมได้ไม่เกิน `100` หลัก สำหรับ CSV ให้ครอบค่าที่มี comma ด้วยเครื่องหมายคำพูด เช่น `"1,234.5"` ค่าที่กลุ่มแรกขึ้นต้นด้วย `0` (เช่น `"0,005"`) ถูกปฏิเสธ เพราะเป็นการใช้ comma แทนจุดทศนิยม ยกเว้นเมื่ออยู่หลัง `<` (เช่น `"<0,005"`) ซึ่งอ่านเป็น below LOD เพราะตัวเลขหลัง `<` ไม่ถูกเก็บ
  - ปฏิเสธค่าติดลบ (`-0`, `-1`), `NaN`, `Inf` และข้อความที่ขึ้นต้นด้วย `<` แต่ตามด้วยค่าที่อ่านไม่ได้ ทั้งหมดรายงานเป็น `INVALID_TOXIN_VALUE`
- **ขีดจำกัดการอ่านไฟล์** ([`parser.go`](./parser.go) · [`service.go`](./service.go))
  - `MaxFileBytes` มีค่าเริ่มต้น `20 MiB` และ handler เผื่ออีก `2 MiB` สำหรับ multipart ทั้งคำขอ เมื่อเสร็จงาน handler ปิดไฟล์และลบไฟล์ multipart ชั่วคราว
  - `MaxReportCost` เริ่มต้น `208 MiB` เป็นเพดานประมาณการต้นทุนรายงานรายแถว หากเกินเพดาน Preview และ `Start` ของโหมด `update` คืน `413 FILE_TOO_LARGE` ก่อนเริ่มเขียนฐานข้อมูล ไฟล์ขนาดต่ำกว่า `20 MiB` ก็อาจถึงเพดานนี้ได้
  - `MaxConcurrentUploads` เริ่มต้น `2` คือจำนวนไฟล์ที่รับจากเครือข่ายพร้อมกันได้ต่อ instance บัญชีละหนึ่งไฟล์ รวม Preview และ `POST /imports` คนที่เน็ตช้าจึงไม่ขวางคนอื่น หากเต็ม handler คืน `429` พร้อม `Retry-After` ก่อนอ่าน multipart และคืนที่หลังส่งผลตอบกลับ ไฟล์ที่รอพักใน `/tmp` ซึ่งนับรวมในหน่วยความจำของ container จึงไม่ควรเพิ่มค่านี้โดยไม่ดู `mem_limit`
  - `ReadWait` เริ่มต้น `10s` ไฟล์ที่รับครบแล้วอ่านเข้าหน่วยความจำทีละไฟล์ เพราะไฟล์กับรายงานของไฟล์เดียวใช้ได้เกือบเต็ม ไฟล์ถัดไปรอคิวได้ไม่เกินเวลานี้ แล้วจึงได้ `429` พร้อม `Retry-After`
  - `UploadReadTimeout` เริ่มต้น `75s` และ `UploadWriteTimeout` เริ่มต้น `90s` นับจากตอนที่บัญชีได้ที่อัปโหลดแล้ว ไฟล์ที่มาช้ากว่า `ReadTimeout 30s` ของเซิร์ฟเวอร์ยังรับได้ ผู้ที่ยังไม่เข้าสู่ระบบ ไม่มีสิทธิ์นำเข้า หรือไม่ได้ที่อัปโหลดยังติดเพดานของเซิร์ฟเวอร์ ถ้าไฟล์มาไม่ทันได้ `408 UPLOAD_TIMEOUT` และคืนที่ทันที
  - CSV อ่านทีละ record และจำกัด `16,384` คอลัมน์ต่อ record ส่วน XLSX อ่านค่าดิบจากชีตแรก โดยจำกัดขนาดรวมหลังคลาย ZIP ที่ `50 MiB` และใช้ไฟล์ชั่วคราวเมื่อ XML ของ worksheet หรือ shared strings เกินเกณฑ์ `32 MiB`
- **หัวตารางแถวเดียวและสองแถวของ LC-MS/MS**
  - ตรวจแถวที่ 2 จากรูปแบบของช่องใต้หัวกลุ่มสารพิษ โดยใช้ตัวอ่านค่าความเข้มข้นตัวเดียวกับแถวข้อมูล ถ้ามีตัวเลขใต้หัวสารพิษแม้ช่องเดียว แถวนั้นเป็นข้อมูล "ป้าย" คือข้อความใต้หัวสารพิษที่ไม่ใช่ตัวเลข ไม่ใช่เครื่องหมายต่ำกว่า LOD ไม่ใช่ชื่อหัวเดิมที่เขียนซ้ำ และไม่ใช่เครื่องหมายว่าไม่มีค่า (ข้อความที่ไม่มีตัวอักษรเลย เช่น `-` หรือ `?` และ `N/A`, `NA`, `N.A.`, `NaN`, `null`, `none`, `undefined` หรือข้อผิดพลาดของ Excel ที่ขึ้นต้นด้วย `#`) แถวเป็นหัวแถวที่ 2 เมื่อมีป้ายใต้หัวสารพิษ และใต้หัวกลุ่มตัวอย่างเป็น `Name` หรือ `sample_id` หรือใต้หัวรหัสตัวอย่างไม่มีอักษร a-z และตัวเลขเลย หรือเมื่อกลุ่มสารพิษที่มีป้ายนั้นมีข้อความอย่างน้อยสองช่อง โดยช่องแรกใต้ชื่อสารเป็นข้อความ ดังนั้นแถวข้อมูลแรกที่รหัสว่างและค่าเป็น `N/A` เป็นแถวที่ไม่ผ่านเพียงแถวเดียว ส่วน `Name,abc` ใต้ `sample_id,AFB1` อาจเป็นป้ายของเครื่อง จึงถูกปฏิเสธทั้งไฟล์
  - หัวที่ว่างหลังตัดช่องว่างหรือเขียนชื่อเดิมซ้ำติดกันถือเป็นส่วนต่อของกลุ่ม รองรับหัวกลุ่มที่ Merge ใน XLSX หัวที่ไม่ว่างแต่ไม่มีอักษร a-z หรือตัวเลขเป็นหัวไม่รู้จักและถูกรายงานใน `ignored_columns` ตามที่เขียน
  - คอลัมน์ความเข้มข้นใช้หัว `Final Conc.` หรือ `Final Concentration` ตามด้วยหน่วย `ug/kg`, `µg/kg` (ใช้ได้ทั้ง µ และ μ), `ng/g` หรือ `ppb` จะเขียนหน่วยในวงเล็บหรือข้างชื่อโดยตรงก็ได้ และละหน่วยได้ หัวแถวเดียว เช่น `AFB1 (µg/kg)` ใช้หน่วยชุดเดียวกัน ค่าที่อ่านจะถูกเก็บตามเดิมโดยไม่มีการแปลงหน่วย
  - สำหรับไฟล์เครื่องที่มีหัวกลุ่มสารพิษ หากไม่มีคอลัมน์ความเข้มข้นที่รองรับ ระบบปฏิเสธทั้งไฟล์ในทั้งสองโหมดด้วย `422 INVALID_FILE_FORMAT` และ `missing_columns: ["Final Conc."]` เมื่อมีคอลัมน์ความเข้มข้นที่รองรับ หัวย่อยที่ว่างใต้ชื่อสารพิษยังใช้ได้ตามรูปแบบเดิม ระบบข้าม `RT`, `Area` และ `Acq. Date-Time` และรายงานกลุ่มสารพิษที่ไม่ได้ใช้ใน `ignored_columns`
- **ช่องสารพิษว่างและคอลัมน์ที่ถูกละเว้น** ([`parser.go`](./parser.go) · [`service.go`](./service.go))
  - `blank_toxin_cells` นับช่องสารพิษที่ว่างหรือมีแต่ช่องว่างในแถวที่อยู่ใน `valid_rows` ทั้งโหมด `create` และ `update` ไม่นับแถวที่ผิด รหัสไม่พบ หรืออยู่นอกขอบเขต เครื่องหมาย `LOD`/`<LOD`/`ND`/`BDL`/`<x` และ `0` ไม่ถือว่าว่าง ถ้ามีหลายคอลัมน์ของสารพิษเดียวกันนับเฉพาะคอลัมน์ที่ใช้ค่า
  - `ignored_columns` คือหัวคอลัมน์ที่มีค่าไม่ถูกนำเข้า ตามที่เขียนและเรียงตามไฟล์: ชื่อที่สะกดผิดหรือไม่รู้จัก (รวมหัวภาษาไทยที่ไม่มีอักษร a-z หรือตัวเลข) คอลัมน์รายละเอียดเมื่ออยู่ในโหมด `update` และคอลัมน์ที่ซ้ำกันของรายละเอียดเดียวกัน (ใช้คอลัมน์แรก ไม่ตรวจค่าในคอลัมน์หลัง เช่น `screening_result` กับ `result`) ของสารพิษ (ใช้คอลัมน์แรก แต่ค่าที่อ่านไม่ได้ในคอลัมน์หลังยังทำให้แถวไม่ผ่าน) หรือของรหัสตัวอย่าง (ใช้คอลัมน์สุดท้าย) ต่อท้ายด้วยคอลัมน์ไร้หัวที่มีค่าหลังตัดช่องว่างในแถวข้อมูลอย่างน้อยหนึ่งแถว รวมถึงแถวที่ไม่ผ่าน เรียงตามตำแหน่งและแสดงครั้งเดียวต่อคอลัมน์ ใช้ชื่อ `col_N` เดียวกับ `raw_row` (นับ `N` จาก 1 และเติมตัวต่อท้ายเมื่อชื่อชนกัน) โดยไม่นับช่องหัวว่างที่เป็นส่วนต่อของกลุ่ม ไฟล์ LC-MS/MS หัวสองแถวนับทั้งกลุ่ม ยกเว้นคอลัมน์รายละเอียดที่ซ้ำซึ่งแจ้งด้วยชื่อของคอลัมน์นั้นเอง: ถ้า `Final Conc.` ถูกนำเข้า `RT` ข้างกันไม่ถูกรายงาน และไม่รายงานข้อมูลการรันเครื่องใต้ `Sample`
  - ช่องใต้คอลัมน์ที่โหมด `update` ไม่นำเข้าไม่ตรวจค่าและไม่ทำให้แถวไม่ผ่าน แต่ค่าเดิมยังอยู่ใน `raw_row`; ช่องที่เป็นข้อความไม่ถูกต้อง (`INVALID_TEXT`), จำนวนช่องผิด และค่าที่อ่านไม่ได้ในคอลัมน์สารพิษซ้ำยังทำให้แถวไม่ผ่านเหมือนเดิม
- **การตรวจข้อมูลและการบันทึก**
  - CSV ต้องเป็น UTF-8 และมีจำนวนช่องเท่าหัวตาราง แถวเสียระบุเลขบรรทัดที่ record เริ่มจริง รวมบรรทัดว่างและ record ที่มีหลายบรรทัด
  - โหมด `create` ตรวจ `region`/`province` ด้วย `locations.Validate` ชุดเดียวกับฟอร์ม (`canonicalizeLocation` ใน [`parser.go`](./parser.go)): `region` เว้นว่างได้ ระบบใช้ภูมิภาคของจังหวัด, จังหวัดไม่รู้จัก → `INVALID_ENUM`, ภูมิภาคไม่ตรงจังหวัด → `REGION_MISMATCH` รับชื่อไทยและชื่อเรียกอื่น และบันทึกชื่อ canonical ภาษาอังกฤษ โหมด `update` ไม่แตะตำแหน่ง
  - `sample_id` ยาวได้ไม่เกิน `64` ตัวอักษร และรหัสที่ขึ้นต้นด้วย `TEST-` ทุกแบบตัวพิมพ์ได้ `RESERVED_SAMPLE_ID`
  - `collection_date` รับข้อความ `YYYY-MM-DD` หรือเซลล์วันที่จริงของ Excel ทั้งระบบวันที่ 1900 และ 1904 ช่องว่างบันทึกเป็น `NULL` สำหรับแถวที่สร้างหรือเขียนทับ [ตัวอ่านวันที่ XLSX](./xlsx.go)
  - `overwrite` และ `update` คง `recorded_by_id`, `received_at` และสถานะ `flagged` ผลของสารที่มีคอลัมน์ในไฟล์จะถูกเขียนเมื่อเป็นผลใหม่หรือข้อความของค่าต่างจากที่เก็บไว้ (`1.5` กับ `1.50` ถือว่าต่างกัน) ผลที่เหมือนเดิมและผลของสารที่ไม่มีคอลัมน์จะคงแถวเดิมรวมทั้ง `updated_at`
- **Preview token** ([`token.go`](./token.go))
  - Token อายุ 15 นาทีผูกกับผู้ใช้ โหมด SHA-256 ของไบต์ไฟล์ นามสกุลของไฟล์ จำนวนแถวที่ Preview นับได้ และ SHA-256 ของชุดรหัสซ้ำพร้อม `samples.id` ของแต่ละ Sample รายการที่ส่งมาต้องไม่ยาวกว่าจำนวนแถวที่ Preview นับได้ จากนั้นระบบตัดช่องว่างรอบรหัส ทิ้งรหัสว่าง และรวมรหัสซ้ำก่อนตรวจชุดโดยไม่ขึ้นกับลำดับ

---

## 5. Error Mapping

| เงื่อนไขระดับคำขอ | HTTP / Problem Code |
|---|---|
| Invalid mode/format, invalid multipart, bad JSON array | `400 VALIDATION_ERROR` |
| ไฟล์อัปโหลดมาไม่ทัน `UploadReadTimeout` | `408 UPLOAD_TIMEOUT` |
| ขาดฟิลด์ `file` | `400 VALIDATION_ERROR` |
| ขาด Bearer token หรือ token ใช้ไม่ได้ | `401 MISSING_TOKEN` / `401 INVALID_TOKEN` |
| Missing permission (`ErrInsufficientPermission`) | `403 INSUFFICIENT_PERMISSION` |
| Body, file, or estimated failure report over configured limit | `413 FILE_TOO_LARGE` |
| Corrupt/unsupported file, missing required headers (`ErrInvalidFileFormat`) | `422 INVALID_FILE_FORMAT` |
| Invalid/expired/mismatched preview proof (`ErrPreviewInvalid`) | `422 PREVIEW_INVALID` |
| งานก่อนหน้าของบัญชีเดียวกันยังไม่จบ (`ErrImportInProgress`) | `409 IMPORT_IN_PROGRESS` |
| ไม่มีงานนั้นหรืออยู่นอกขอบเขต (`ErrJobNotFound`) | `404 RESOURCE_NOT_FOUND` |
| Request rate or concurrent upload limit reached | `429 RATE_LIMIT_EXCEEDED` พร้อม `Retry-After` |
| คำขอดำเนินต่อไม่ได้ เช่น Preview ค้นข้อมูลจากฐานข้อมูลไม่สำเร็จ | `503 SERVICE_UNAVAILABLE` |

Preview และผลของงานที่จบแล้วมี `failed_rows` รายการหนึ่งมี `row_number`, `sample_id`, `code`, `import_error` และ `raw_row` และเมื่อรู้ต้นเหตุมี `field`, `value` และ `expected` ตัวอย่าง `code` ได้แก่ `INVALID_COLUMN_COUNT`, `INVALID_TEXT`, `INVALID_DATE`, `INVALID_TOXIN_VALUE`, `DUPLICATE_IN_FILE`, `DUPLICATE_REQUIRES_CONFIRMATION`, `SCOPE_FORBIDDEN` และ `INTERNAL_ERROR` รหัสที่ค้นไม่พบในโหมด `update` อยู่ใน `unmatched_sample_ids` ไฟล์ที่ขาดคอลัมน์ที่จำเป็นตอบ `422 INVALID_FILE_FORMAT` พร้อม `missing_columns` เฉพาะชื่อที่ขาด

---

## 6. การทดสอบและการตรวจสอบ

รันจาก `backend/` ด้วย Go ตามเวอร์ชันใน `go.mod` เทส `store_test.go` ใช้ PostgreSQL 16 ผ่าน `DATABASE_URL` และจะแสดง `SKIP` เมื่อเชื่อมต่อไม่ได้ ใช้ `-v` เพื่อดูผล integration ในคำสั่งด้านล่าง [Go module](../../go.mod) · [แนวทางทดสอบ Backend](../../AGENTS.md)

```bash
set -a && source ../.env && set +a
go test -race -count=1 -v -coverprofile=coverage.out ./internal/ingestion
go tool cover -func=coverage.out
go test -run='^$' -fuzz='^FuzzParseToxinCell$' -fuzztime=10s ./internal/samples
go test -run='^$' -fuzz='^FuzzCSVImportParser$' -fuzztime=10s ./internal/ingestion
go test -run='^$' -bench='^BenchmarkPreviewCSV20MB$' -benchmem ./internal/ingestion
```

Benchmark สร้าง CSV ประมาณ `19 MiB` และวัด Preview ผ่าน store สำหรับเทส [Benchmark](./service_test.go)

