# Public Snapshot v2

ตามการตัดสินใจของเจ้าของระบบวันที่ 2026-12-27 ไฟล์สาธารณะเผยแพร่ข้อมูลสรุปทั้ง 7 ส่วนจาก `dashboard.BuildSections` ครอบคลุมทั้งห้องปฏิบัติการและทุกขนาดกลุ่ม ค่า `suppressed_count` เป็น 0 และ heatmap มี `positive_count` เท่ากับแดชบอร์ดภายใน ข้อมูลในไฟล์เป็นยอดรวม ไม่มีรหัสตัวอย่าง ข้อมูลผู้ใช้ หรือผลตรวจรายตัวอย่าง

`date_range` ใช้ช่วงวันเก็บตัวอย่างจากแดชบอร์ด ส่วน `data_through` ใช้เที่ยงคืน UTC ของวันสิ้นเดือนล่าสุดโดยจำกัดไม่ให้เกินวันปัจจุบันในไทย Weather ใช้จังหวัดที่มี Sample มากที่สุดและสิ้นสุดที่ `data_through` หากไม่มีจังหวัด ค่า weather เป็น `null` และหากไม่มีวันสิ้นสุดหรือดึงข้อมูลไม่ได้ จะได้สถานะ `unavailable`

## การเผยแพร่

- `snapshot_id` = `YYYY-MM-DDTHH-MM-SSZ-<12 hex ของ SHA-256 ของ sections>` (ตรงกับ `[A-Za-z0-9_-]+` ที่ตัวตรวจรอบ release กำหนด)
- `expires_at = generated_at + TTL` (ค่าเริ่มต้น 2 ชั่วโมง); `snapshot_url = /<prefix>/versions/<id>.json` (prefix ค่าเริ่มต้น `v2`); `checksum_sha256` คือ SHA-256 ของไบต์ payload ที่เขียนจริง
- ลำดับเขียน `versions/<id>.json` ก่อน `manifest.json` เสมอ [การเผยแพร่ครั้งแรก](../../../doc/TechStack/Infrastructure.md#snapshot-cutover)

### คำสั่งรัน

```bash
# production: ใช้โดย infra/aws/publish-snapshot (docker compose --env-file .env.ec2 -f docker-compose.ec2.yml exec api ...) ได้ payload ทาง stdout เท่านั้น
agriscan snapshot publish --stdout

# dry-run ในเครื่อง: เขียน <dir>/versions/<id>.json แล้ว <dir>/manifest.json
set -a; . ./.env; set +a
go run ./cmd/agriscan snapshot publish --out-dir /tmp/snapshot --weather=false
```

| ตัวเลือก / ตัวแปร | ค่าเริ่มต้น | รายละเอียด |
|---|---|---|
| `DATABASE_URL` | บังคับ | PostgreSQL 16 DSN |
| `--stdout` / `--out-dir DIR` | บังคับอย่างใดอย่างหนึ่ง | ปลายทางของ `Publisher` (stdout มีแต่ JSON ของ payload ส่วน log อยู่ที่ stderr) |
| `--prefix` / `SNAPSHOT_PREFIX` | `v2` | prefix ใน `snapshot_url` |
| `--ttl` / `SNAPSHOT_TTL` | `2h` | อายุ snapshot (`time.ParseDuration`) |
| `--weather` | `true` | ใส่ weather ของจังหวัดที่มี Sample มากที่สุด (`NASA_POWER_BASE_URL` กำหนด endpoint) |

[`infra/aws/publish-snapshot`](../../../infra/aws/publish-snapshot) เรียก CLI แล้วใช้ [`snapshot.py --prepare`](../../../scripts/ci/snapshot.py) ตรวจไฟล์และสร้าง manifest ก่อนอัปโหลดผ่าน AWS CLI ตัวตรวจเดียวกันใช้ตรวจไฟล์ผ่าน CloudFront หลังเผยแพร่
