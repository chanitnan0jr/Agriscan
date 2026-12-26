# เอกสาร AgriScan Pro (Rewrite MVP)

สารบัญเอกสารทั้งหมดใน `doc/` แยกตามหมวด เอกสารเหล่านี้ตรวจเทียบกับโค้ดที่ commit `8929e77` (19 ธันวาคม 2026) ส่วนบทบาทผู้ใช้และ Public Snapshot ตรวจอีกครั้งเมื่อ 27 ธันวาคม 2026

| หมวด | เอกสาร | ใช้เมื่อ |
|---|---|---|
| ภาพรวมและการส่งต่องาน | [บันทึกส่งต่อ](./agent.md) · [README หลัก](../README.md) | เริ่มรับงานต่อ ดูขอบเขต MVP และมติ Q1–Q7 |
| ความต้องการ | [User Stories และ RTM](./UserStory/USER_STORIES.md) · [Use Case](./UseCaseDiagram/README.md) | ตรวจเกณฑ์รับงาน สถานะการพัฒนา และการโยงจาก Story ไปถึงโค้ดและเทสต์ |
| กระบวนการธุรกิจ | [Business Workflows](./BusinessWorkflow/README.md) | ดูลำดับขั้นของ sign-in, import, export, dashboard filter และ weather cache |
| สถาปัตยกรรม | [Architecture และ ADR](./ArchitectureDiagram/README.md) · [Sequence Diagrams](./SequenceDiagram/README.md) | ดูโมดูล, dependency, middleware และลำดับการเรียกจริง |
| API | [API Contract และ File Spec](./APIContract/README.md) | ดูรายการ route, DTO, error catalog, rate limit และคอลัมน์ CSV/XLSX |
| ฐานข้อมูล | [Database ERD](./DatabaseERD/README.md) · [Data Dictionary](./DatabaseERD/DataDictionary.md) · [schema.sql](./DatabaseERD/schema.sql) | ดูตาราง คอลัมน์ constraint และจุดที่บังคับกติกาโดเมน |
| สิทธิ์และความปลอดภัย | [Permission Matrix](./PermissionMatrix/README.md) · [Security และ Threat Model](./Security/README.md) | ตรวจ Role × Action × DataScope และ STRIDE gap |
| การทดสอบ | [Testing และ Quality Gates](./Testing/README.md) · [Benchmark](../BENCHMARK.md) | รัน `scripts/verify.sh` และดูผลการตรวจย้อนหลัง |
| Tech Stack | [Backend](./TechStack/Backend.md) · [Frontend](./TechStack/Frontend.md) · [Database](./TechStack/Database.md) · [Infrastructure](./TechStack/Infrastructure.md) | ดูเหตุผลการเลือกเทคโนโลยีและเวอร์ชัน |
| Infrastructure บน AWS | [คู่มือ AWS](../infra/aws/README.md) · [Infrastructure](./TechStack/Infrastructure.md#สถานะการนำขึ้น-aws) | เตรียม stack CloudFormation (ยังไม่ได้สร้างในบัญชี AWS) |
| แผนงานเดิม | [`plans/`](./plans/) | อ่านประวัติการตัดสินใจ แผนเหล่านี้ไม่ได้ปรับตามโค้ดปัจจุบัน |

เอกสารรายโมดูลอยู่คู่กับโค้ด ดูตารางใน [README หลัก](../README.md#เอกสารรายโมดูลในโค้ด-backend) สำหรับ `backend/` และ `frontend/`

ไฟล์ `.drawio` และ `.svg` ในแต่ละโฟลเดอร์เป็นภาพวาดมือที่อาจล้าสมัย เมื่อขัดกับ Mermaid ใน README ของโฟลเดอร์เดียวกัน ให้ยึด Mermaid เพราะตรวจเทียบกับโค้ดแล้ว
