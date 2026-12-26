# AgriScan Production บน AWS

`production.yml` สร้าง CloudFormation stack ตาม [แผน Infrastructure](../../doc/TechStack/Infrastructure.md) โดยใช้ EC2 เครื่องเดียวกับ EBS เข้ารหัส, EIP, ECR, S3 ส่วนตัวสามถัง, CloudFront สองชุด, IAM, SSM, DLM, CloudWatch, SNS และ AWS Budgets

## ตรวจในเครื่องและเตรียมค่า

รันจาก root ของ repo ด้วย Python 3 ที่มี PyYAML, cfn-lint และ AWS CLI v2 ตั้ง AWS profile และ Region ให้ตรงกับบัญชีเป้าหมาย

```bash
python3 infra/aws/test_production.py
bash -n infra/aws/mount-database.sh
cfn-lint infra/aws/production.yml
aws sts get-caller-identity
```

คัดลอก [ไฟล์ตัวอย่าง](parameters.example.json) ไปไว้นอก repo จำกัดสิทธิ์ไฟล์เป็น `0600` แทนค่าตัวอย่างทุกช่อง รวมถึงงบและอีเมล

| Parameter | ค่าที่ใช้ |
|---|---|
| AmiId | ระบุ AMI ID ของ Ubuntu Server 24.04 LTS amd64 ใน Region นี้โดยตรง ตรวจเจ้าของและตรึง ID ตลอดรอบ release |
| InstanceType | ค่าเริ่มต้น `t3.medium` เลือก Nitro x86_64 ที่รองรับ NVMe และ EC2 recovery |
| DiskGiB | ดิสก์ระบบ เริ่มต้น 40 GiB ขั้นต่ำ 20 |
| DataDiskGiB | ดิสก์ PostgreSQL แยก เริ่มต้น 40 GiB ขั้นต่ำ 20 |
| HostedZoneId | ID ของ public hosted zone ใน Route 53 |
| OriginDomain | ชื่อเต็มของ API origin ใน zone เช่น `origin.example.org` |
| OriginVerifySecret | สุ่มอย่างน้อย 32 ตัว ใช้ตัวอักษรอังกฤษ ตัวเลข ขีดกลางหรือขีดล่าง |
| AlarmEmail | อีเมลผู้รับ SNS และ Budgets |
| GitHubSubject | ฐาน OIDC subject รูปแบบ `repo:ORG/REPO:environment:production` |
| GitHubOidcProviderArn | ARN ของ GitHub OIDC provider ในบัญชีนี้ |
| CloudFrontPrefixList | ID ของ prefix list สำหรับ CloudFront origin ใน Region นี้ |
| MonthlyBudgetUsd | งบทั้งบัญชีต่อเดือน หน่วย USD ขั้นต่ำ 1 |

## Local AWS Emulator

เทสนี้รันบนเครื่องของผู้พัฒนาเท่านั้น CI ไม่ได้รัน ให้รันเองเมื่อแก้ไฟล์ใน `infra/aws` หรือ migration

บน Linux ให้ดาวน์โหลด [แพ็กเกจ AWS Emulator รุ่น 1.0.1397](https://docs.aws.amazon.com/emulator/latest/userguide/versioning.html) พร้อมไฟล์ `.sig` ตามสถาปัตยกรรมเครื่อง เทียบ fingerprint ของกุญแจ AWS และรัน `gpg --verify "$PACKAGE_FILE.sig" "$PACKAGE_FILE"` ตาม [คู่มือตรวจลายเซ็นของ AWS](https://docs.aws.amazon.com/emulator/latest/userguide/getting-started-linux.html) ก่อนติดตั้ง จากนั้นตรวจรุ่นด้วย `aws-emulator -v`

ให้ AWS CLI v2 และเครื่องมือ PostgreSQL 16 (`initdb`, `pg_ctl`, `postgres`, `pg_isready`, `psql`, `pg_dump`, `pg_restore`) อยู่ใน PATH แล้วรันจาก root ของ repo ด้วย Python 3 ที่มี PyYAML หากติดตั้ง `goose` เทสจะเรียกใช้จริง หากไม่มีก็ใช้ `psql` รัน SQL ของ migration

```bash
python3 scripts/ci/test_local_aws.py
# ถ้า binary อยู่นอก PATH
AWS_EMULATOR=/path/to/aws-emulator python3 scripts/ci/test_local_aws.py
```

เทสเปิด emulator ด้วย `--telemetry off` ใช้พอร์ตชั่วคราวและ credentials ของ emulator แล้วตรวจการสร้าง stack, backup และ restore, deploy ซ้ำ, การหยุดก่อน migration เมื่อถัง backup หาย และการเผยแพร่ snapshot แบบห้ามเขียนทับ version เก่า โดยใช้ Docker stand-in เรียกเครื่องมือ PostgreSQL ในเครื่อง

การยืนยันสิทธิ์ของ IAM roles, การรัน SSM บน EC2, การใช้งาน EBS และ CloudFront และการส่ง ECR exclusion filters ผ่าน CloudFormation ต้องตรวจบน AWS จริง เทสนี้ตั้ง filters ผ่าน ECR API หลังสร้าง stack เพื่อรองรับข้อจำกัดของ emulator

## สร้างครั้งแรก

- เลือก AWS Region และ public Route 53 hosted zone ที่ใช้งานอยู่ เตรียมชื่อ DNS สำหรับ API origin ใน zone นั้น และใช้ ID ของ managed prefix list ชื่อ `com.amazonaws.global.cloudfront.origin-facing` ใน Region ที่เลือก
- ใช้ GitHub OIDC provider ที่มีอยู่ในบัญชี ตั้ง `GitHubSubject` เป็นฐานสำหรับ suffix -backend, -frontend และ -snapshot เช่น `repo:ORG/REPO:environment:production` และตั้ง protection สำหรับ GitHub environment ให้ตรงกับนโยบายทีม
- สร้าง origin secret แบบสุ่มอย่างน้อย 32 ตัวอักษร ส่งผ่าน parameter file ที่เก็บนอก repo และใส่ค่าเดียวกันใน `ORIGIN_VERIFY_SECRET` ของ API ค่าที่ CloudFront ใช้เป็น origin header อ่านได้จากผู้มีสิทธิ์อ่าน distribution config จึงควรจำกัดสิทธิ์ดังกล่าวด้วย
- ตั้งงบรายเดือนหน่วย USD ตามบัญชี AWS ที่ใช้ stack นี้ ค่าแจ้งเตือน Budgets ในเทมเพลตคิดจากทั้งบัญชี

```bash
aws cloudformation validate-template --template-body file://infra/aws/production.yml
aws cloudformation deploy --template-file infra/aws/production.yml \
  --stack-name agriscan-production --capabilities CAPABILITY_IAM \
  --parameter-overrides file:///path/to/production-parameters.json \
  --no-execute-changeset
```

ไฟล์ parameters สำหรับ `deploy` ใช้ JSON array ของออบเจ็กต์ `ParameterKey` และ `ParameterValue` ตรวจ change set ก่อน execute และยืนยันการสมัครรับอีเมล SNS หลังสร้าง stack

หลังตรวจชื่อบัญชี Region และทรัพยากรใน change set แล้ว กำหนด `CHANGE_SET_ARN` จากผลคำสั่ง deploy และรันคำสั่งด้านล่าง ติดตั้ง stack policy ทันทีหลังสร้างสำเร็จเพื่อบล็อกการลบหรือแทนที่ EC2, ดิสก์ข้อมูล, การเชื่อมดิสก์ และ Elastic IP ระหว่างอัปเดต เปิด termination protection เพื่อป้องกันการลบ stack ทั้งชุด

```bash
STACK=agriscan-production
aws cloudformation execute-change-set --change-set-name "$CHANGE_SET_ARN"
aws cloudformation wait stack-create-complete --stack-name "$STACK"
aws cloudformation set-stack-policy --stack-name "$STACK" --stack-policy-body file://infra/aws/stack-policy.json
aws cloudformation update-termination-protection --stack-name "$STACK" --enable-termination-protection
aws cloudformation describe-stacks --stack-name "$STACK" --query 'Stacks[0].Outputs'
```

### ติดตั้งดิสก์ PostgreSQL

เข้า EC2 ผ่าน SSM Session Manager ตรวจ `cloud-init status --wait` และ `lsblk -o NAME,SERIAL,FSTYPE,MOUNTPOINTS` เทียบ serial กับ output `DatabaseVolumeId` โดยตัดขีดกลางออก คัดลอก [mount-database.sh](mount-database.sh) ไปยังเครื่อง ตั้ง `DB_VOLUME_ID` ตาม output และรันก่อนเริ่ม Compose ครั้งแรก

- **เฉพาะดิสก์ใหม่ที่ตรวจแล้วว่าว่าง** ใช้ `sudo bash mount-database.sh "$DB_VOLUME_ID" --initialize` เพื่อสร้าง ext4
- **ดิสก์เดิมหรือดิสก์ที่กู้จาก snapshot** ใช้ `sudo bash mount-database.sh "$DB_VOLUME_ID"` ตรวจว่าไฟล์ `/srv/agriscan-db/postgres/PG_VERSION` ระบุ 16 ก่อนเปิดบริการ
- สคริปต์ผูก mount ผ่าน UUID และเพิ่มเงื่อนไขให้ Docker ตรวจ mount ตอนเริ่ม service ทุกครั้ง ใช้ bind mount `/srv/agriscan-db/postgres` ไปที่ `/var/lib/postgresql/data` ใน production Compose ด้วย `bind.create_host_path: false` รัน DB ด้วย UID 10001 ตรวจด้วย `findmnt --mountpoint /srv/agriscan-db` และทดสอบ reboot ก่อนนำข้อมูลจริงเข้า
- ถ้าเคยใช้ดิสก์ระบบเก็บฐานข้อมูล ให้หยุดการเขียนและสำรองก่อน ย้ายฐานด้วยขั้นตอนกู้คืนด้านล่าง ตรวจยอดและ owner ก่อนสลับ mount

## เชื่อมงานแอปหลังสร้าง stack

1. ตรวจ cloud-init และ SSM Session Manager บน EC2 เทมเพลตติดตั้ง Docker และ Compose บน Ubuntu เก็บ env ใน SSM SecureString ชื่อ `/<stack-name>/production-env` และตั้ง `COOKIE_SECURE=true` PostgreSQL อยู่ในเครือข่าย Compose ภายในเครื่อง
2. ให้ API origin ตอบ HTTPS ที่พอร์ต 443 ด้วยใบรับรองที่ตรงกับ `OriginDomain` และออกโดย CA ที่ CloudFront เชื่อถือ ก่อนเปิด traffic ปัจจุบัน API ฟัง HTTP บนพอร์ต 8080 จึงต้องเพิ่ม TLS ตามแผนในเอกสาร มีเพียง CloudFront ที่เข้าถึงพอร์ต 443 ได้ ให้ใช้การยืนยันโดเมนผ่าน DNS หากออกใบรับรองเอง
3. ติดตั้ง [Compose](../../docker-compose.ec2.yml), [deploy](deploy), [publish-snapshot](publish-snapshot), [backup-db](backup-db), [backup-lib.sh](backup-lib.sh) และ unit `agriscan-backup@.service` กับ timer/path ใน [systemd](systemd) ตาม [คู่มือ CI/CD](../../doc/TechStack/CICD.md) ติดตั้ง `backup-lib.sh` ก่อน deploy ครั้งแรก (deploy ตรวจและหยุดก่อนเปลี่ยนสถานะหากไม่มี) ส่วน `/opt/agriscan/backup-requests` (UID 10001, API เขียน marker) UserData และ `deploy` สร้างให้เองแบบ idempotent แล้วเปิด `agriscan-backup-daily.timer`, `agriscan-backup-weekly.timer` และ `agriscan-backup-on-demand.path` ด้วย `systemctl enable --now`  ตั้ง GitHub Variables และทดสอบ manual deploy บน main ตั้ง `SNAPSHOT_ENABLED=true` เมื่อทดสอบ publish และตรวจ v2 ผ่าน CloudFront แล้ว
4. ตั้ง CloudWatch Agent ให้เผยแพร่ `CWAgent/mem_used_percent` และ `disk_used_percent` แบบ aggregate ด้วย dimension `InstanceId` เพียงตัวเดียว โดยเลือก filesystem ที่เก็บ PostgreSQL ตั้ง external uptime monitor ให้เช็ก `/health` และแจ้งเตือนเมื่อ logical backup ล้มเหลวหรือขาดรอบ
5. frontend รองรับ snapshot v2 และอ่าน `VITE_SNAPSHOT_URL` ตามสเปกแล้ว ให้ build โดยใช้ค่า stack output `SnapshotUrl` จากนั้น publish ไปที่ frontend bucket และทำ invalidation ทดสอบ SPA deep links, OAuth redirect, `/health`, การรักษา API error status และ snapshot v2 ผ่าน CloudFront ก่อน cutover
6. ทดสอบสำรองและกู้ PostgreSQL จาก logical backup บน S3 และ EBS snapshot ก่อนเปิด production ถัง S3, ECR, ดิสก์ข้อมูลและ root EBS ถูกเก็บไว้เมื่อเอา stack ออก หากเปลี่ยน EC2 ให้หยุด DB และ unmount ดิสก์ก่อนถอด แล้วย้ายดิสก์ไปยังเครื่องใหม่ใน Availability Zone เดิม

เทมเพลตใช้โดเมน CloudFront เริ่มต้นสำหรับผู้ใช้ ส่วน Route 53 record ใน stack ใช้กับ API origin เท่านั้น

## อัปเดตและย้อนกลับ

1. ตรวจ stack policy ด้วย `aws cloudformation get-stack-policy --stack-name "$STACK"` ตรวจ backup ล่าสุดและบันทึก image digest, frontend release, schema version และค่าพารามิเตอร์เดิมก่อนเปลี่ยน
2. รัน deploy ด้วย `--no-execute-changeset` ตามขั้นตอนแรก ตรวจ `aws cloudformation describe-change-set --change-set-name "$CHANGE_SET_ARN"` โดยใช้ ARN ใหม่ หยุดตรวจแผนย้ายข้อมูลหากพบการลบหรือ replacement ของ Host, DatabaseVolume, DatabaseAttachment หรือ Address
3. เมื่อผ่านการตรวจ ให้ execute change set แล้วใช้ `aws cloudformation wait stack-update-complete --stack-name "$STACK"` ตรวจ events เมื่อเกิดข้อผิดพลาด CloudFormation จะพยายาม rollback ตามค่าเริ่มต้น หากต้องย้อนหลัง update สำเร็จ ให้สร้าง change set จากเทมเพลตและพารามิเตอร์รุ่นเดิม
4. เมื่อต้องย้อนแอป ให้หยุดการเขียน ตรวจความเข้ากันได้ของ schema แล้วใช้ image digest กับ frontend รุ่นก่อน หากต้องกู้ DB ให้เทียบข้อมูลที่เพิ่มหลัง backup ก่อนสลับฐาน

## ซ้อมกู้คืน PostgreSQL 16

ใช้เครื่องกู้คืนที่มี AWS CLI, PostgreSQL client 16 และสิทธิ์อ่าน object ที่เลือก ตั้ง `BACKUP_BUCKET` จาก output และ `BACKUP_KEY` จากบันทึกงานสำรอง ตั้ง `PGHOST`, `PGPORT`, `PGUSER` ให้ชี้ไปยัง PostgreSQL 16 สำหรับซ้อมกู้ ใช้ฐานใหม่ทุกครั้ง

```bash
set -euo pipefail
umask 077
dump=$(mktemp)
trap 'rm -f "$dump"' EXIT
aws s3 cp "s3://$BACKUP_BUCKET/$BACKUP_KEY" "$dump"
pg_restore --list "$dump" >/dev/null
restore_db="agriscan_restore_$(date +%s)"
createdb --template=template0 "$restore_db"
pg_restore --exit-on-error --no-owner --no-privileges --dbname="$restore_db" "$dump"
psql -X -v ON_ERROR_STOP=1 -d "$restore_db" -c 'SELECT (SELECT count(*) FROM samples) AS samples, (SELECT count(*) FROM mycotoxin_results) AS results'
```

เทียบจำนวนกับยอด ณ เวลาสำรอง ตรวจผลตัวอย่างและสิทธิ์ของ role ที่แอปใช้ก่อนเปลี่ยน `DATABASE_URL` เก็บฐานเดิมไว้จนผ่านการตรวจหลังสลับ ซ้อมจาก S3 อย่างน้อยไตรมาสละครั้ง

## ตรวจรับก่อนเปิดบริการ

- [ ] ตรวจว่า PostgreSQL ใช้ EBS ที่ตรงกับ output หลัง reboot และ DLM สร้าง snapshot สำเร็จ
- [ ] ตรวจว่า SSM อ่านได้เฉพาะ parameter ของ stack และ API ปฏิเสธ origin secret ผิด
- [ ] ตรวจหน้า SPA, OAuth, Guest snapshot v2, API scope และ `/health` ผ่าน CloudFront
- [ ] ตรวจ CPU, memory, disk มีข้อมูลจริงใน CloudWatch และทดสอบรับ SNS
- [ ] ซ้อมกู้ S3 และ EBS เทียบยอดและบันทึกเวลากู้คืนจริง
