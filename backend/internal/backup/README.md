# `internal/backup` — คำขอสำรองฐานข้อมูลหลัง Import

**สถานะ: IMPLEMENTED** แพ็กเกจนี้ทำเฉพาะส่วนใน API process คือ debounce คำขอสำรองหลัง Import เขียนแถวสำเร็จ แล้วเขียนไฟล์ marker ให้ host ส่วน `pg_dump` และการอัปโหลดขึ้น S3 ทำโดยสคริปต์บน host เพราะ container เข้าถึง instance metadata ไม่ได้ (`HttpPutResponseHopLimit: 1`) และไม่ต้องเพิ่ม AWS SDK ใน backend [แผน Backup และ Recovery](../../../doc/TechStack/Infrastructure.md#backup-recovery-point)

| ไฟล์ | ไฟล์เทสคู่กัน | หน้าที่ |
|---|---|---|
| [`debouncer.go`](./debouncer.go) | [`debouncer_test.go`](./debouncer_test.go) | `Debouncer.Request()` นับ `Delay` (ค่าเริ่มต้น `5m`) จาก commit ล่าสุด และไม่เกิน `MaxWait` (`15m`) จาก commit แรกของชุด `Close()` ส่งคำขอที่ค้างทันทีตอน shutdown |
| [`marker.go`](./marker.go) | [`marker_test.go`](./marker_test.go) | `MarkerTrigger` เขียนเวลา RFC 3339 ลงไฟล์ marker (`0600`) host ตรวจเฉพาะว่าไฟล์มีอยู่ ไม่อ่านเนื้อหา |

## การเชื่อมต่อ

- [`ingestion`](../ingestion/README.md) นิยาม interface `BackupRequester` ของตัวเอง (`Request()`) และตัวทำงานเบื้องหลังเรียกเมื่อรอบนั้นเขียนแถวใหม่อย่างน้อยหนึ่งแถว แม้จบด้วย error กลางไฟล์ เพราะแถวก่อนหน้าถูกบันทึกแล้ว ไม่ import แพ็กเกจนี้
- [`cmd/agriscan/backup.go`](../../cmd/agriscan/backup.go) ต่อ `Debouncer` เมื่อตั้ง `BACKUP_REQUEST_FILE` (ว่าง = ปิด) และอ่าน `BACKUP_DEBOUNCE` / `BACKUP_MAX_WAIT` เป็น Go duration ตอน shutdown `defer` เรียก `Close()` หลัง HTTP server ปิดและตัวทำงานนำเข้าหยุดแล้ว
- Compose ผูก `/opt/agriscan/backup-requests` (เจ้าของ UID 10001) เข้า API ที่ `/backup-requests` และตั้ง `BACKUP_REQUEST_FILE=/backup-requests/request`
- ถ้าเขียน marker ไม่สำเร็จ API บันทึก `backup request failed` ใน log และไม่ retry รอบ Daily/Weekly และจุดกู้คืนก่อนหน้ายังใช้ได้ ถ้า process ถูกฆ่ากะทันหัน คำขอที่ค้างในหน่วยความจำสูญหายได้ตามแผน

## ฝั่ง host

| ไฟล์ | หน้าที่ |
|---|---|
| [`infra/aws/backup-db`](../../../infra/aws/backup-db) | `backup-db <on-demand\|daily\|weekly>` ถือ `/run/agriscan-release.lock` (รอสูงสุด 600 วินาที) แล้วจึงลบ marker (หมดเวลารอล็อก marker ยังอยู่ให้ path unit ลองใหม่), รัน `pg_dump -Fc --no-owner` ใต้ `pg_advisory_lock(26116001)`, ตรวจ `pg_restore --list`, อัปโหลดไป `s3://$BACKUP_BUCKET/<kind>/<UTC timestamp>.dump` |
| [`infra/aws/backup-lib.sh`](../../../infra/aws/backup-lib.sh) | ขั้นตอน dump/verify/upload ที่ใช้ร่วมกับ [`deploy`](../../../infra/aws/deploy) (`pre-migration/`) |
| [`infra/aws/systemd/`](../../../infra/aws/systemd) | `agriscan-backup@.service`, timer รายวัน `19:00 UTC` (02:00 Asia/Bangkok), timer รายสัปดาห์ เสาร์ `19:30 UTC` (อาทิตย์ 02:30 Bangkok) และ `agriscan-backup-on-demand.path` ที่รัน `on-demand` เมื่อมี marker |

อายุไฟล์ตาม lifecycle ใน [`production.yml`](../../../infra/aws/production.yml): `on-demand/` 7 วัน, `daily/` และ `pre-migration/` 30 วัน, `weekly/` 84 วัน ขั้นตอนติดตั้งอยู่ใน [คู่มือ AWS](../../../infra/aws/README.md) ทดสอบด้วย [`test_backup.py`](../../../scripts/ci/test_backup.py)
