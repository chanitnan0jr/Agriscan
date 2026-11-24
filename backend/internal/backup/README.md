# `internal/backup` — สำรองและกู้คืนฐานข้อมูล

**สถานะ MVP — รอพัฒนา** โมดูลตามแผนสร้าง logical dump ของ PostgreSQL 16 และเก็บใน S3 ส่วนตัว พร้อมขั้นตอนตรวจสอบการกู้คืน [แผน Backup และ Recovery](../../../doc/TechStack/Infrastructure.md#backup-recovery-point)

## พฤติกรรมตามแผน

- ตั้งงานสำรองหลัง Import มีแถวที่บันทึกสำเร็จ ใช้ debounce `5` นาทีและรอสะสมได้สูงสุด `15` นาที รองรับงานรายวันและก่อน migration [Backend Tech Stack](../../../doc/TechStack/Backend.md) · [Import](../ingestion/README.md)
- ใช้ `pg_dump` สร้างไฟล์สำรอง ตรวจสารบัญด้วย `pg_restore --list` และยืนยันจุดกู้คืนด้วยการซ้อม restore กับ PostgreSQL 16 [แผน Backup และ Recovery](../../../doc/TechStack/Infrastructure.md#backup-recovery-point)
