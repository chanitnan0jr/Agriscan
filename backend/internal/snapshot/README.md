# `internal/snapshot` — Public Snapshot v2

**สถานะ MVP — รอพัฒนา** โมดูลตามแผนสร้างข้อมูลสรุปสำหรับ Public Dashboard และเผยแพร่ผ่าน S3/CloudFront [Public Dashboard User Story](../../../doc/UserStory/Dashboard.md#us-dash-04) · [API Contract](../../../doc/APIContract/README.md#public-privacy)

## พฤติกรรมตามสัญญา

- ปกปิดกลุ่มที่มี Sample น้อยกว่า `5` และปกปิดกลุ่มเพิ่มเมื่อจำเป็นเพื่อป้องกันการคำนวณย้อนจากยอดรวม ใช้กติกาเดียวกันกับ KPI, filter, กราฟ และพื้นที่ในข้อมูลสภาพอากาศ [Public Privacy](../../../doc/APIContract/README.md#public-privacy)
- ใช้ `schema_version: 2` ใน manifest และ payload เผยแพร่ `versions/<id>.json` ก่อนอัปเดต `manifest.json` พร้อม SHA‑256 และวันหมดอายุ [Snapshot Cutover](../../../doc/TechStack/Infrastructure.md#snapshot-cutover)
