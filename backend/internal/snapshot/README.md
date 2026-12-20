# `internal/snapshot` — Public Snapshot v2

**สถานะ: PLANNED (ยังไม่มีโค้ด)** แพ็กเกจนี้มีเพียง README ไม่มีไฟล์ `.go` และ **ไม่ได้ถูก wire ใน** [`cmd/agriscan/main.go`](../../cmd/agriscan/main.go) (ไม่มี route สาธารณะ ไม่มี publisher) โมดูลตามแผนสร้างข้อมูลสรุปสำหรับ Public Dashboard และเผยแพร่ผ่าน S3/CloudFront [Public Dashboard User Story](../../../doc/UserStory/Dashboard.md#us-dash-04) · [API Contract](../../../doc/APIContract/README.md#public-privacy)

> ฝั่ง Frontend มีคอมโพเนนต์ Public Dashboard และ [`snapshotApi.ts`](../../../frontend/src/features/dashboard/snapshotApi.ts) ที่ตรวจ schema v2 แล้ว แต่ยังไม่มี route ใน `AppRoutes` และยังไม่มี backend ผลิต snapshot (สถานะ UNVERIFIED ว่าใช้ข้อมูลจำลองหรือไม่)

## พฤติกรรมตามสัญญา (PLANNED)

- ปกปิดกลุ่มที่มี Sample น้อยกว่า `5` และปกปิดกลุ่มเพิ่มเมื่อจำเป็นเพื่อป้องกันการคำนวณย้อนจากยอดรวม ใช้กติกาเดียวกันกับ KPI, filter, กราฟ และพื้นที่ในข้อมูลสภาพอากาศ [Public Privacy](../../../doc/APIContract/README.md#public-privacy)
- ใช้ `schema_version: 2` ใน manifest และ payload เผยแพร่ `versions/<id>.json` ก่อนอัปเดต `manifest.json` พร้อม SHA‑256 และวันหมดอายุ [Snapshot Cutover](../../../doc/TechStack/Infrastructure.md#snapshot-cutover)
