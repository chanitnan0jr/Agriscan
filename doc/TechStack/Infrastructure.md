# Tech Stack: Infrastructure, Backup และ Error Handling (AgriScan Pro รุ่น Rewrite)

> **สถานะเอกสาร**: บันทึกโครงสร้าง Hosting, แผนสำรองข้อมูลฐานข้อมูล และการรับมือความขัดข้องฉบับกระชับสำหรับรุ่น MVP — เหลือเพียง **2 Containers บน EC2** (`api` + `db`) (22 พฤศจิกายน 2026)  
> **เอกสารที่เกี่ยวข้อง**: [บันทึกส่งต่อ](../agent.md) · [Frontend](./Frontend.md) · [Backend](./Backend.md) · [Database](./Database.md) · [Load & Resource Benchmark](../../BENCHMARK.md) · [Bench Compose](../../docker-compose.bench.yml) · เอกสารอ้างอิงเดิม: `docs/V2/ARCHITECTURE.md` (ใน repository เดิม)

---

## 1. โครงสร้าง Infrastructure รุ่น MVP (`[ทีมยืนยัน]`)

### สถานะการนำขึ้น AWS

มีเทมเพลต CloudFormation สำหรับ EC2/EBS, Route 53 สำหรับ API origin, S3, CloudFront, ECR, IAM, SSM, DLM, CloudWatch, SNS และ Budgets ใน repository แล้ว เทมเพลตผ่าน `cfn-lint` และยังไม่ได้สร้าง stack ในบัญชี AWS [เทมเพลต Production](../../infra/aws/production.yml)

เพิ่ม [GitHub Actions CI/CD และขั้นตอนตั้งค่า](CICD.md) พร้อม production Compose และสคริปต์สำรองก่อน migration แล้ว โค้ดมี snapshot publisher และ backup รายวัน รายสัปดาห์และหลัง import (ติดตั้งผ่าน `backup-db` กับ systemd units ตามคู่มือ AWS) ก่อนเปิด production ต้องติดตั้งไฟล์บน EC2 ตั้ง TLS, OIDC และ secrets ทดสอบ deploy จริง ซ้อมกู้คืน และทดสอบ publish snapshot พร้อมตรวจ v2 ผ่าน CloudFront [คู่มือ AWS](../../infra/aws/README.md)

เทมเพลตตรึง AMI ID ใช้ EBS แยกสำหรับ PostgreSQL และกำหนดให้เก็บดิสก์เมื่อเปลี่ยนหรือลบ resource หลังสร้าง stack ต้องติดตั้ง [stack policy](../../infra/aws/stack-policy.json) และ mount ดิสก์ก่อนเริ่ม Compose การแจ้งเตือน CPU ใช้ค่าเฉลี่ย 5 นาทีสองช่วงติดต่อกันตาม EC2 Basic Monitoring

### สถาปัตยกรรมที่ทีมกำหนด

คงโครงสร้างหลักแบบ **AWS V2** ที่ประหยัดงบ โดยลด container บน EC2 เหลือเพียง **2 ตัว (`api` + `db`)** และปิดช่องโหว่ด้านความปลอดภัย การกู้คืน และ Backup:

```text
Browser ── Main CloudFront (HTTPS)
   ├── default /*        ── Frontend S3 Bucket (React/Vite Static SPA + OAC)
   ├── /api/* (No Cache) ── EC2 Elastic IP (Go API: X-Origin-Verify + MaxBytes 20 MiB) ── PostgreSQL 16
   └── /health           ── EC2 Elastic IP (Go GET /health -> pgxpool.Ping)

Guest Dashboard ── Snapshot CloudFront (HTTPS) ── Private Snapshot S3 Bucket (OAC)

GitHub Actions (OIDC) ── Build Image → ECR/GHCR ── SSM Deploy (docker pull + pre-migration pg_dump + goose up)
GitHub Actions (OIDC) ── AWS SSM Fixed Document ── Go Snapshot CLI on EC2 ── Snapshot S3 Bucket

Go API (+5m Debounced On-Demand) / Daily Cron / Pre-Deploy ── pg_dump -Fc (Verified) ── Private DB Backup S3
AWS Data Lifecycle Manager (DLM) ── Daily EBS Volume Snapshot
```

| องค์ประกอบ | แนวทางในรุ่น Rewrite | สิ่งที่ปรับจาก V2 เดิม |
|---|---|---|
| **Frontend Hosting** | Private S3 + Main CloudFront (OAC) | คงเดิม แยกถัง S3 ออกจาก Snapshot ชัดเจน |
| **App & Database Host** | Single EC2 + Elastic IP + Docker Compose (**2 containers:** `api`, `db`) จัดการผ่าน AWS SSM | เปลี่ยนเป็น Go binary เดียว (ดึง image จาก ECR/GHCR แทน build บน prod), บังคับ `X-Origin-Verify` + `MaxBytesReader` ใน Go middleware (ไม่ต้องเพิ่ม Caddy/Nginx หรือ `autoheal` container), เพิ่ม `healthcheck`, `mem_limit` และ log rotation |
| **Public Snapshot Pipeline** | Dedicated Private S3 + CloudFront OAC + GitHub Actions OIDC → SSM Document | มีเฉพาะ Snapshot v2 บนถังและ CloudFront ของตัวเอง เผยแพร่ครั้งแรกตาม [ลำดับการเผยแพร่](#snapshot-cutover) |
| **Secrets & Env** | สำรอง `.env.ec2` ไว้ใน **AWS SSM Parameter Store / Secrets Manager** | ป้องกันค่าตั้งต้นหายหากต้องสร้าง EC2 ใหม่ |
| **Database Backup** | **เพิ่มใหม่** 2 ชั้น: Logical `pg_dump` (On-Demand +5m & Daily) ลง S3 + EBS Snapshot via AWS DLM | V2 เดิมยังไม่มีระบบสำรองข้อมูล PostgreSQL อัตโนมัติบน EC2 |

---

## 2. การรับมือความขัดข้องระดับ Container (Container-Level Failure)

1. **Single Health Endpoint (`GET /health`):** ตรวจ process + `pgxpool.Ping()` ไปยัง PostgreSQL (คืน `200 OK` หรือ `503 Service Unavailable`) ใช้ร่วมกันทั้ง Docker `healthcheck`, CI post-deploy check และ external uptime monitor
2. **Auto-Restart & Graceful Shutdown:**
   - ทั้ง `api` และ `db` ตั้ง `restart: unless-stopped` + `healthcheck` (ไม่ต้องมี `autoheal` sidecar แยก; หาก `/health` พังต่อเนื่องให้ external monitor แจ้งเตือน)
   - เมื่อได้รับ `SIGINT`/`SIGTERM` ให้หยุดรับ request และพยายามทำ backup ที่ค้างภายใน `stop_grace_period: 30s` ถ้าหมดเวลาหรือ process ถูกหยุดกะทันหัน ให้ใช้จุดกู้คืนล่าสุดที่ตรวจสอบได้
3. **กัน OOM Killer และดิสก์เต็ม:**
   - ตั้ง `mem_limit` ให้ `api` แยกจาก `db` เพื่อกันไฟล์ใหญ่กิน RAM จน OOM killer ฆ่า PostgreSQL
   - ตั้ง Docker log rotation ทุก container (`driver: json-file`, `max-size: 10m`, `max-file: 5`)
4. **กรณี PostgreSQL Container ล่ม:** `db` รีสตาร์ตอัตโนมัติบน EBS ที่ bind mount จาก `/srv/agriscan-db/postgres`, `pgxpool` ทำ auto-reconnect และ `GET /health` คืน `503` จนกว่า DB จะพร้อม

---

## 3. การรับมือความขัดข้องระดับ EC2 Server (Host-Level Failure)

### 3.1 การกู้คืนอัตโนมัติบน AWS (Automated Host Recovery)

| อาการที่เกิดขึ้น | ตัวตรวจจับ (CloudWatch Alarm) | การตอบสนองอัตโนมัติ |
|---|---|---|
| **Hardware / Hypervisor AWS ล่ม** | `StatusCheckFailed_System >= 1` ติดต่อกัน 2 นาที | **EC2 Auto-Recovery (`Recover`)** — ย้ายเครื่องโดยคง Instance ID, Elastic IP และ EBS Volume เดิม + แจ้งเตือน SNS |
| **OS ค้าง / Kernel Panic / OOM Freeze** | `StatusCheckFailed_Instance >= 1` ติดต่อกัน 3–5 นาที | **EC2 Auto-Reboot (`Reboot`)** + แจ้งเตือน SNS |
| **หลังเครื่อง Reboot กลับมา** | ไม่มี alarm สำหรับขั้นนี้ | UserData เปิด `docker` ด้วย `systemctl enable --now docker` ทั้ง `api` และ `db` ตั้ง `restart: unless-stopped` จึงกลับมาเมื่อ Docker ขึ้น หากยังไม่กลับ ให้ใช้คำสั่งใต้ตาราง |
| **ดิสก์หรือ RAM ใกล้เต็ม** | CloudWatch Agent: `DiskUsed > 80%`, `MemUsed > 85%`, `CPU > 85%` (10 นาที) | แจ้งเตือน SNS ก่อนเครื่องล่ม |

หากหลัง reboot แล้ว `api` หรือ `db` ยังไม่ขึ้น ให้เข้า EC2 ผ่าน SSM แล้วตรวจดิสก์ฐานข้อมูลก่อน Docker จะไม่เริ่มถ้าดิสก์นี้ไม่ได้ mount ([ติดตั้งดิสก์ PostgreSQL](../../infra/aws/README.md#ติดตั้งดิสก์-postgresql))

```bash
findmnt --mountpoint /srv/agriscan-db
systemctl status docker --no-pager
```

เมื่อเห็นดิสก์และ Docker ทำงานแล้ว ให้เปิดบริการด้วยไฟล์ `.env.ec2` จาก deploy ล่าสุดที่สำเร็จ ห้ามเขียนไฟล์นี้เอง และอย่ารันระหว่าง deploy

```bash
sudo sh -c 'cd /opt/agriscan && docker compose --env-file .env.ec2 -f docker-compose.ec2.yml up -d'
```

> **ข้อบังคับเรื่อง Elastic IP:** ห้าม release หรือถอด Elastic IP ระหว่าง stop/start เพื่อให้ CloudFront `/api/*` origin ใช้ได้ต่อเนื่องหลังรีสตาร์ต

### 3.2 ผลกระทบต่อผู้ใช้ระหว่าง EC2 ล่ม (Graceful Degradation)
- **`Guest`** ยังเปิด Homepage และ snapshot ที่เผยแพร่แล้วผ่าน S3/CloudFront เมื่อ EC2 หยุดทำงาน หน้า Dashboard แสดงสถานะล่าช้าเมื่อเลย `expires_at` หรือแจ้งว่าไม่มีข้อมูลพร้อมแสดงเมื่อโหลด snapshot ไม่ได้
- **บัญชีที่เข้าสู่ระบบ (`/api/*`):** CloudFront คืน `502`/`503`/`504` → Frontend แสดงแบนเนอร์แจ้งระบบกำลังกู้คืนพร้อมปุ่มลองใหม่โดยไม่เด้งหน้าขาว

### 3.3 กรณี EC2 หรือ EBS เสียหายถาวร (Disaster Recovery Runbook)
ลำดับนี้มาจากการอ่านสคริปต์และเทมเพลต ยังไม่เคยซ้อมบน AWS จริง อย่าเขียน `/opt/agriscan/.env.ec2` เอง [deploy](../../infra/aws/deploy) สร้างไฟล์นี้จาก SSM พร้อม `API_IMAGE` และ `SCHEMA_VERSION` หลัง API ผ่าน health check ก่อนหน้านั้นงานสำรอง การเผยแพร่ snapshot และคู่มือกู้ฐานยังใช้ไม่ได้

1. **หยุดงานเผยแพร่** ตั้ง GitHub Variable `SNAPSHOT_ENABLED=false` ก่อน ไม่เช่นนั้นงานรายชั่วโมงอาจเผยแพร่ฐานที่ยังว่างทับ Dashboard สาธารณะ
2. **สร้างเครื่องแทน** ตาม [เปลี่ยน EC2 ที่เสีย](../../infra/aws/README.md#เปลี่ยน-ec2-ที่เสีย) เพื่อให้ stack ผูก Elastic IP, ดิสก์ข้อมูล และสิทธิ์ deploy กับเครื่องใหม่ให้
3. **เลือกรุ่นที่จะ deploy** ตาม [เลือก digest](#recovery-digest) ด้านล่าง
4. **ติดตั้งเครื่อง** [AWS CLI](../../infra/aws/README.md#ติดตั้ง-aws-cli-v2-บน-ec2) แล้วทำเฉพาะข้อ 2, 3 และ 5 ของ [เตรียม EC2 ก่อน deploy ครั้งแรก](CICD.md#เตรียม-ec2-ก่อน-deploy-ครั้งแรก) ด้วยไฟล์จาก commit ของ digest ที่เลือก
   - ยังไม่รันบรรทัด `systemctl enable --now` ของงานสำรองจนถึงขั้นที่ 6 และไม่ใช้ workflow Deploy backend เพราะจะลง schema ของ `main`
   - SecureString `production-env` มีอยู่แล้ว ไม่ต้องสร้างใหม่
   - เทมเพลตไม่ได้ติดตั้ง TLS ต้องนำใบรับรองและ config ของ reverse proxy กลับมาเอง หากยังไม่มี `deploy` จะหยุดที่การตรวจผ่าน CloudFront และไม่สร้าง `.env.ec2` จึงต้องเก็บสำเนาสองอย่างนี้ไว้นอกเครื่องตั้งแต่ก่อนเปิดบริการ
5. **นำข้อมูลกลับ** เลือกทางเดียว
   - **ดิสก์ข้อมูลเดิมยังดี หรือกู้จาก DLM snapshot:** [mount](../../infra/aws/README.md#ติดตั้งดิสก์-postgresql) โดยไม่ใช้ `--initialize` ดิสก์ที่กู้จาก snapshot มี ID ใหม่ ให้ใช้ ID นั้นและเทียบ serial กับ `lsblk` ฐานมี role และข้อมูลแล้ว รหัสใน SSM ต้องตรงกับฐานนั้น จากนั้น [deploy digest](CICD.md#deploy-digest)
   - **เหลือแต่ไฟล์สำรองใน S3:** mount ดิสก์ว่างด้วย `--initialize` แล้ว [เตรียม role](CICD.md#เตรียมสิทธิ์ฐานข้อมูลครั้งเดียว) [deploy digest](CICD.md#deploy-digest) ที่ schema ตรงกับไฟล์สำรอง แล้ว [กู้และสลับฐาน](../../infra/aws/README.md#ซ้อมกู้คืน-postgresql-16)
6. **ตรวจ** ให้ `/health` ตอบ ok และจำนวนตัวอย่างในระบบตรงกับที่คาด แล้วเปิดและตรวจงานสำรองด้วยบล็อกนี้ คำสั่งที่สองต้องจบโดยไม่มีข้อผิดพลาดและมีไฟล์ใหม่ใน `daily/` คำสั่งที่สามต้องแสดงเวลารอบถัดไปของทั้งรายวันและรายสัปดาห์ คำสั่งสุดท้ายต้องตอบ `active`

   ```bash
   sudo systemctl enable --now agriscan-backup-daily.timer agriscan-backup-weekly.timer agriscan-backup-on-demand.path
   sudo systemctl start agriscan-backup@daily.service
   systemctl list-timers 'agriscan-backup-*'
   systemctl is-active agriscan-backup-on-demand.path
   ```
7. **เปิดงานเผยแพร่** [เผยแพร่ snapshot ด้วยมือ](CICD.md#snapshot-manual-test) 1 รอบ แล้วตั้ง `SNAPSHOT_ENABLED=true` กลับ

<a id="recovery-digest"></a>

**เลือก digest** หากใช้ดิสก์ข้อมูลเดิม ใช้รุ่นที่รันล่าสุดซึ่งติดแท็ก `keep-live` ส่วนรุ่นก่อนหน้าติดแท็ก `keep-previous` รันจากเครื่องที่มีสิทธิ์อ่าน ECR โดยใส่ค่าจาก output ของ stack

```bash
export AWS_REGION='ค่า Region ของ stack' REGISTRY_URL='ค่า output RegistryUrl'
aws ecr batch-get-image --repository-name "${REGISTRY_URL#*/}" --image-ids imageTag=keep-live \
  --query 'images[0].imageId.imageDigest' --output text
```

แท็กและ summary ของ Deploy backend ใน GitHub ถูกเขียนก่อนรู้ผล deploy ให้ดูว่ารอบนั้นจบแบบสำเร็จหรือไม่ หากล้มเหลวก่อน migration ให้ใช้รุ่นของรอบสำเร็จล่าสุด หากล้มเหลวหลัง migration ฐานในดิสก์เป็น schema ของรุ่นใหม่แล้ว ให้ทำตาม [การกู้เมื่อ deploy ล้มเหลว](CICD.md#การกู้เมื่อ-deploy-ล้มเหลว) log ของคำสั่ง SSM ในรอบนั้นบอกว่าหยุดที่ขั้นใด

หากกู้จากไฟล์สำรอง ให้อ่านเลข schema จากไฟล์ก่อน deploy บนเครื่องของผู้ดูแลที่มีสิทธิ์อ่านถังสำรองและมี `pg_restore` รุ่น 16 ไม่ต้องมีฐานข้อมูล ตั้ง `BACKUP_BUCKET` และ `BACKUP_KEY` ตาม [คู่มือกู้ฐาน](../../infra/aws/README.md#ซ้อมกู้คืน-postgresql-16) ไฟล์นี้มีข้อมูลของผู้ใช้ ให้ลบเมื่อเสร็จ

```bash
umask 077
aws s3 cp "s3://$BACKUP_BUCKET/$BACKUP_KEY" backup.dump
pg_restore --data-only --table=goose_db_version -f - backup.dump
```

ค่า `version_id` สูงสุดต้องตรงกับเลขไฟล์สูงสุดใน `backend/db/migrations` ของ commit ที่สร้าง digest หากไม่มีแถวใด ไฟล์นั้นถูกเก็บก่อนมี schema และใช้กู้ไม่ได้ ไฟล์ใน `pre-migration/` มี digest ของรุ่นที่กำลังขึ้นอยู่ในชื่อ แต่ข้อมูลเป็น schema ของรุ่นก่อนหน้า ถ้า digest ที่ตรงหมดอายุใน ECR แล้ว ให้ใช้ไฟล์สำรองอื่น หรือ build image จาก commit นั้นและ push เข้า ECR ใหม่ ถ้า deploy ผิดรุ่นไปแล้วให้เริ่มใหม่บนดิสก์ว่าง เพราะ deploy ไม่ย้อน schema

---

<a id="backup-recovery-point"></a>

## 4. แผนสำรองข้อมูลฐานข้อมูล (Database Backup & Snapshot)

| ชั้น Backup | วิธีการและปลายทาง | ความถี่และการเก็บรักษา | เป้าหมาย |
|---|---|---|---|
| **ชั้นที่ 1: Logical DB Backup (หลัก)** | `pg_dump -Fc --no-owner` บีบอัดแล้วอัปโหลดขึ้น **Private S3 Backup Bucket** (SSE-AES256/KMS, Versioning, Block Public Access) พร้อม `pg_advisory_lock` กันรันซ้อน | 1) **On-Demand (+Delay 5 นาที Debounce):** ทุกครั้งที่ Import Sample สำเร็จ (max wait 15 นาที) เก็บ `on-demand/` 7 วัน<br>2) **Daily:** วันละ 1 ครั้ง (02:00 น. UTC+7) เก็บ `daily/` 30 วัน, รายสัปดาห์ 12 สัปดาห์<br>3) **Pre-Migration:** รันก่อน `goose up` ทุกครั้ง | ปกป้อง Sample ใหม่เกือบจะทันทีหลังนำเข้า, กู้ข้ามเครื่องได้, กัน human error |
| **ชั้นที่ 2: Block-Level EBS Snapshot** | **AWS Data Lifecycle Manager (DLM)** ทำ Snapshot ของ EBS Volume อัตโนมัติ | **วันละ 1 ครั้ง** · เก็บย้อนหลัง 7–14 วัน | กู้ทั้งเครื่องและ volume กลับได้เร็วเมื่อ OS/filesystem เสียหาย |

- **อายุไฟล์ใน S3** เทมเพลตกำหนด `pre-migration/` ไว้ 30 วันตามรอบ daily เป็นค่าเริ่มต้น ใช้ object key ใหม่ทุกครั้งในแต่ละ prefix เมื่อเวอร์ชันปัจจุบันหมดอายุ S3 จะเก็บเวอร์ชันเก่าต่ออีก 1 วันก่อนเข้าเกณฑ์ลบถาวร การลบจริงอาจล่าช้าตามรอบประมวลผลของ S3
- **เวลาตั้งงานสำรอง** เริ่มนับ 5 นาทีจาก commit ล่าสุดและให้ timer ครบกำหนดภายใน 15 นาทีจาก commit แรกในชุด ระยะรอล็อก เวลา dump และการส่งขึ้น S3 ยังต้องนับต่อ หาก host หรือ process หยุดก่อนสำรองเสร็จ timer ในหน่วยความจำอาจสูญหาย
- **จุดกู้คืนจริง** วัดจากเวลา snapshot ของสำเนาล่าสุดที่อัปโหลดสำเร็จและกู้คืนได้ บันทึกทั้งเวลาเริ่ม snapshot และเวลาที่อัปโหลดเสร็จ หากสำเนา On-Demand ขาดช่วง ให้ตรวจ Daily หรือ EBS ล่าสุดที่ใช้ได้ ซึ่งอาจย้อนหลังถึงรอบรายวันหรือนานกว่านั้นหากงานสำรองล้มเหลว แจ้งเตือนเมื่อสำรองล้มเหลวหรืองานรายวันขาดรอบ
- **RTO:** Container crash < 30 วินาที · EC2 Reboot/Recover 3–10 นาที · Rebuild + `pg_restore` 20–45 นาที
- **การตรวจความสมบูรณ์** Runtime image ติดตั้ง `postgresql-client-16` จาก PGDG สำหรับ server 16 ตรวจสารบัญด้วย `pg_restore --list` ก่อนอัปโหลด ใน CI ซ้อม `pg_dump -Fc` และ `pg_restore --exit-on-error` ลงฐาน PostgreSQL 16 ว่างจาก image ที่จะ deploy แล้วเทียบจำนวน Sample กับผลตรวจ ซ้อมกู้สำเนาจาก S3 อย่างน้อยไตรมาสละครั้ง [ข้อจำกัดรุ่นของ pg_dump](https://www.postgresql.org/docs/16/app-pgdump.html) · [PostgreSQL Apt สำหรับ Debian](https://www.postgresql.org/download/linux/debian/)

---

## 5. ความขัดข้องภายนอก, Security และ Ops Hardening

| ประเด็น | แนวทางในรุ่น Rewrite |
|---|---|
| **Origin Security & TLS** | EC2 Security Group เปิดรับเฉพาะ CloudFront Origin-Facing Prefix List + CloudFront แนบ `X-Origin-Verify` ให้ Go middleware ตรวจ (5 บรรทัด) + จำกัดไฟล์ 20 MiB และใช้ `http.MaxBytesReader` คุมขนาด multipart รวมตามสัญญา Import (และเปิด Go `autocert` / origin TLS `:443` เมื่อผูก domain) |
| **CloudFront Cache & Timeout** | `/api/*` ตั้ง `CachingDisabled` เสมอ (กันข้อมูลภายในของแล็บหลุดแคช) + Export ใช้ Streaming เริ่มส่ง byte แรกทันทีไม่ติด timeout 30 วินาที + Import ตอบ `202` หลังตรวจไฟล์แล้วบันทึกเบื้องหลัง หน้าเว็บถามความคืบหน้าเป็นคำขอสั้น ๆ |
| **CI Image Build & Fast Rollback** | GitHub Actions build Go image → push ECR/GHCR → EC2 แค่ `docker pull` + `pg_dump` + `goose up` + recreate (downtime ~2–5 วินาที ไม่มีโหลด compile บน prod) |
| **NASA POWER & Google OAuth** | NASA POWER timeout 5–10s แล้วใช้แคชหรือแสดงสถานะ unavailable ส่วน Google OAuth ขัดข้อง ผู้ที่ตั้งรหัสผ่านไว้ยังล็อกอินด้วย email ได้ บัญชี Google-only ใช้ OIDC เมื่อบริการกลับมา |
| **Public Snapshot Safety** | อัปโหลด `versions/<id>.json` พร้อม SHA-256 ก่อนเขียน `manifest.json` เสมอ (พังกลางทาง `Guest` ยังดูชุดเดิมได้ต่อเนื่อง) |
| **Cost Guardrail & Hygiene** | ตั้ง **AWS Budgets Alert** (50% / 80% / 100%), ปิด SSH port 22 (SSM Session Manager only), ล็อก EC2 IAM Role เฉพาะ S3/SSM ของแอปนี้, External Uptime Monitor เช็ก `/health` ทุก 1–5 นาที และล็อกหน้าต่าง Ubuntu security reboot นอกเวลางาน |
| **Scaling Readiness (MVP)** | คำขอ HTTP เชื่อมฐานข้อมูลผ่าน `DATABASE_URL` ส่วน timer สำรองอยู่ในหน่วยความจำของ process ปัจจุบัน แบบ MVP ใช้ API instance เดียว |

---

### 5.1 ต้นทุนรายเดือน (ประมาณการเบื้องต้น 18 ธันวาคม 2026)

**สมมติฐานเพิ่มเติมสำหรับวางงบ** ใช้ Singapore (`ap-southeast-1`) เป็นตัวอย่าง เปิด Linux On-Demand 730 ชั่วโมงต่อเดือน ใช้ขนาดเริ่มต้นตาม [CloudFormation](../../infra/aws/production.yml) ก่อนภาษี ส่วนลด และเครดิต ทีมยังต้องยืนยัน Region และงบจริง

| รายการ | วิธีคำนวณ | USD ต่อเดือน |
|---|---|---:|
| [EC2 t3.medium](https://cloud-credits.org/prices/ec2/t3-medium/ap-southeast-1) | 730 × 0.0528 | 38.54 |
| [EBS gp3](https://beamreach.ai/docs/aws-usage-types/ec2/ebs-volumeusage-gp3.html) | ระบบ 40 + ฐานข้อมูล 40 GiB รวม 80 × 0.096 | 7.68 |
| [Public IPv4](https://aws.amazon.com/vpc/pricing/) | 1 Elastic IP × 730 × 0.005 | 3.65 |
| **รวมเฉพาะสามรายการ** | | **49.87** |

ต้นทุนรวมต้องบวกพื้นที่ EBS snapshot ที่คิดเงินจริง, S3 ทั้งสามถังและคำขอ, CloudFront และ traffic, ECR, CloudWatch, SNS, DNS และ CPU credits ส่วนเกินตามการใช้จริง งบ `MonthlyBudgetUsd` ใช้ยอดทั้งบัญชี AWS และแจ้งเตือนทางอีเมล ค่า 100 USD ใน [ไฟล์ตัวอย่าง](../../infra/aws/parameters.example.json) ใช้สาธิตการตั้งค่า

คิด [GitHub Actions](https://docs.github.com/en/billing/reference/actions-runner-pricing) แยกจาก AWS ด้วยนาทีที่เรียกเก็บของทุก job หลังหักโควตา คูณราคาของ runner ตามแผนบัญชี ตัวอย่าง Linux x64 แบบ 2 cores คิด 0.006 USD ต่อนาที หรือ 6 USD ต่อ 1,000 นาทีที่เรียกเก็บ นับ CI บน PR และ main รวมเวลา deploy จาก artifact เดิมและงาน snapshot รายชั่วโมงเมื่อเปิดใช้ด้วย [รายละเอียด workflow](CICD.md)

<a id="snapshot-cutover"></a>

### การเผยแพร่ Public Snapshot ครั้งแรก

ระบบนี้มีเฉพาะ Snapshot v2 บนถัง S3 และ CloudFront ของ snapshot เอง ค่า output `SnapshotUrl` คือ `https://<โดเมน Snapshot CloudFront>/v2` ([เทมเพลต Production](../../infra/aws/production.yml)) ระบบเดิมและไฟล์ v1 ไม่อยู่ใน stack นี้

ทำตามลำดับนี้ ขั้นตอนที่เขียนไว้แล้วให้เปิดลิงก์

1. สร้าง stack ตาม [สร้างครั้งแรก](../../infra/aws/README.md#สร้างครั้งแรก) ติดตั้งไฟล์บน EC2 ตาม [เตรียม EC2 ก่อน deploy ครั้งแรก](CICD.md#เตรียม-ec2-ก่อน-deploy-ครั้งแรก) และติดตั้ง AWS CLI ตาม [คู่มือ AWS](../../infra/aws/README.md#ติดตั้ง-aws-cli-v2-บน-ec2) ตั้ง GitHub Variable `SNAPSHOT_URL` เป็นค่า `SnapshotUrl` และคง `SNAPSHOT_ENABLED=false` ตาม [ตั้งค่า GitHub](CICD.md#ตั้งค่า-github)
2. Deploy backend จนมี `/opt/agriscan/.env.ec2` จากรอบที่สำเร็จ แล้ว Deploy frontend จาก artifact ที่ CI สร้างด้วย `SNAPSHOT_URL` เดียวกัน ตามข้อ 6 ของ [เตรียม EC2 ก่อน deploy ครั้งแรก](CICD.md#เตรียม-ec2-ก่อน-deploy-ครั้งแรก) workflow หน้าเว็บปฏิเสธ site ที่บันทึก URL คนละค่า หน้า Guest อ่าน `VITE_SNAPSHOT_URL` จากค่านั้น [`publish-snapshot`](../../infra/aws/publish-snapshot) อ่าน `.env.ec2` แล้วเรียก `agriscan snapshot publish --stdout` ใน container `api`
3. ตรวจและเผยแพร่ด้วยมือตาม [ทดสอบ publish ด้วยมือ](CICD.md#snapshot-manual-test) สคริปต์เขียน `v2/versions/<id>.json` แบบห้ามทับ แล้วจึงเขียน `v2/manifest.json` [`snapshot.py --prepare`](../../scripts/ci/snapshot.py) ตรวจไฟล์บนเครื่องก่อนอัปโหลด หลัง SSM สำเร็จ ตัวตรวจชุดเดียวกันอ่าน `SNAPSHOT_URL` ผ่าน CloudFront และรับเฉพาะปลายทาง HTTPS ที่ลงท้าย `/v2` รูปของไฟล์อยู่ใน [API Contract](../APIContract/README.md#public-privacy)
4. เปิดหน้าแรกแล้วไป `/dashboard` ในฐานะ Guest ตรวจว่าเห็นชุดที่เพิ่งเผยแพร่
5. ตั้ง `SNAPSHOT_ENABLED=true` งาน [Publish dashboard snapshot](../../.github/workflows/dashboard-snapshot.yml) จึงรันรายชั่วโมงนาทีที่ 17 และเมื่อสั่งจาก `main`

## 6. ตารางสรุป Failure Matrix

| สถานการณ์ | ระบบกู้อัตโนมัติไหม | ข้อมูลหายไหม | ผู้ใช้เห็นอะไร |
|---|---|---|---|
| Go API process crash | **อัตโนมัติ** (`restart: unless-stopped`) < 10 วินาที | ไม่หาย | Error ชั่วครู่แล้วใช้งานต่อได้ |
| PostgreSQL container ล่ม | **อัตโนมัติ** (`restart` + volume เดิม) < 30 วินาที | ไม่หาย (WAL recovery) | `/health` คืน 503 ชั่วครู่; Guest ยังดู Public Dashboard ได้ |
| EC2 OS ค้าง | **อัตโนมัติ** (CloudWatch `Reboot` แล้ว Docker กับ `restart: unless-stopped`) ~5 นาที | ไม่หาย (ข้อมูลที่ commit แล้วอยู่ครบ) | งานภายในหยุดชั่วคราว; **Guest ยังเปิด Homepage + Public Dashboard ได้** |
| EC2 Hardware AWS ล่ม | **อัตโนมัติ** (EC2 `Auto-Recovery`) ~5–10 นาที | ไม่หาย (EBS Volume + EIP เดิม) | งานภายในหยุดชั่วคราว; **Guest ยังใช้งานได้** |
| EBS เสียหาย / ลบข้อมูลผิดพลาด | **Manual Runbook** (~20–45 นาที) | สูญเสียการแก้ไขหลังจุดกู้คืนล่าสุดที่ใช้ได้ก่อนเหตุการณ์ | เลือก S3 dump หรือ DLM EBS Snapshot แล้วตรวจยอดและผลตรวจหลังกู้ |

---

## 7. ผลการทดสอบขีดจำกัดทรัพยากรจำลอง One-Box EC2 `t3.medium`

จำลองสภาพแวดล้อมบนโฮสต์ `AMD Ryzen 5 5600H` (`12` threads, `27 GiB` RAM, Docker `29.4.2`) ด้วย [`docker-compose.bench.yml`](../../docker-compose.bench.yml) โดยจำกัดทรัพยากรต่อ container ให้เทียบเท่างบ `t3.medium` (`1.0` vCPU, `mem_limit: 512m`, `memswap_limit: 512m` ปิด swap) พร้อม hardening (`read_only: true`, `cap_drop: [ALL]`, `no-new-privileges:true`, `tmpfs /tmp:rw,noexec,nosuid,size=128m` (ตอนวัดเป็น `64m`), `GOMEMLIMIT=400MiB`) บนพอร์ต loopback `5439` (`db`), `8089` (`api`), `8090` (`django-backend` `--profile django`):

| ชุดทดสอบ (`k6` + `monitor-stats.sh`) | ผลลัพธ์หลักที่วัดได้ | ขีดจำกัดและคอขวดแรก |
|---|---|---|
| **Go Read/Filter Ramp** (`3,000` samples, `18,000` toxin results) | **567.1 RPS** (`p50 1.5 ms` / `p95 3.9 ms` / `p99 4.6 ms`, error `0.00%`, API CPU `45.3%`) | ที่ target `600 RPS`: **PostgreSQL `101.0%` CPU** + **`pgxpool` เต็ม `13/13` connections** |
| **Django V2 Read/Filter A/B** (`WEB_WORKERS=2`, dataset เดียวกัน) | **12.0 RPS** fresh-window (`p95 496.3 ms`) / **4.1 RPS** continuous IP (`RateLimitMiddleware`) | App-bound ที่ **Python CPU `100.4%`** (Go เร็วกว่า **47.3×** ใน compute ceiling) |
| **Concurrent CSV/XLSX Storm** (`5` VUs, CSV `11.65 MiB` / `18.37 MiB`, XLSX `15.52 MiB` XML) | Peak API RAM **`81.7–111.2 MiB`** (`133.0 MiB` ตอน commit `2,000` rows), `/tmp <= 18.37 MiB` | `OOMKilled=false`, `RestartCount=0`; ตอนวัดรับอัปโหลดทีละไฟล์ (`MaxConcurrentUploads=1`) `/tmp` จึงคงที่ `1.0×` ปัจจุบันรับพร้อมกันได้ 2 บัญชีและ `/tmp` เป็น `128 MiB` (ยังไม่ได้วัดซ้ำ) และ `MaxReportCost` ปฏิเสธ cell bomb ด้วย `413` |
| **ขนาด Docker Image (`docker images`)** | Go API: **`53.7 MB` content / `231 MB` disk** · Frontend Caddy: **`34.9 MB` content / `132 MB` disk** | เล็กลงเทียบกับ Django V2 Backend (`253 MB` / `1.05 GB`) และ Frontend เดิม (`398 MB` / `1.48 GB`) |

รายละเอียดตารางทุก tier, caveats และคำสั่งทำซ้ำอยู่ใน [`BENCHMARK.md`](../../BENCHMARK.md) และสคริปต์ใน [`scripts/bench/`](../../scripts/bench/)
