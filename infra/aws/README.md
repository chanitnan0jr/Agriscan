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

### ติดตั้ง AWS CLI v2 บน EC2

`deploy`, `backup-db` และ `publish-snapshot` เรียก `aws` แต่ Ubuntu 24.04 ไม่มีโปรแกรมนี้และเทมเพลตไม่ได้ติดตั้งให้ ให้คัดลอก public key ของ AWS CLI Team จาก [คู่มือติดตั้งของ AWS](https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html) ลงไฟล์ `aws-cli.asc` ในโฟลเดอร์ว่าง แล้วรันที่โฟลเดอร์นั้น

```bash
sudo apt-get update && sudo apt-get install -y curl gpg unzip
gpg --show-keys aws-cli.asc
```

หยุดถ้าลายนิ้วมือไม่ตรงกับ `FB5DB77FD5C118B80511ADA8A6310ACC4672475C` หรือกับที่พิมพ์ในคู่มือของ AWS ถ้าตรงให้ทำต่อ `gpgv` รู้จักเฉพาะกุญแจในไฟล์นี้ ไฟล์ที่เซ็นด้วยกุญแจอื่นจึงไม่ถูกติดตั้ง

```bash
gpg --dearmor -o aws-cli.gpg aws-cli.asc
curl -fsS -o awscliv2.zip https://awscli.amazonaws.com/awscli-exe-linux-x86_64.zip
curl -fsS -o awscliv2.sig https://awscli.amazonaws.com/awscli-exe-linux-x86_64.zip.sig
gpgv --keyring ./aws-cli.gpg awscliv2.sig awscliv2.zip && unzip -q awscliv2.zip && sudo ./aws/install
/usr/local/bin/aws --version
```

เมื่อเห็นเลขรุ่นแล้วลบโฟลเดอร์นี้ได้ ครั้งต่อไปที่อัปเดตให้ใช้ `sudo ./aws/install --update` แทน ใช้วิธีนี้แทน snap เพราะ snap สร้างโฟลเดอร์ใน home ของผู้รัน ส่วน unit สำรองข้อมูลปิดทางเข้า home ไว้ (`ProtectHome=true`)

## เชื่อมงานแอปหลังสร้าง stack

1. ตรวจ cloud-init และ SSM Session Manager บน EC2 เทมเพลตติดตั้ง Docker และ Compose บน Ubuntu เก็บ env ใน SSM SecureString ชื่อ `/<stack-name>/production-env` และตั้ง `COOKIE_SECURE=true` PostgreSQL อยู่ในเครือข่าย Compose ภายในเครื่อง
2. ให้ API origin ตอบ HTTPS ที่พอร์ต 443 ด้วยใบรับรองที่ตรงกับ `OriginDomain` และออกโดย CA ที่ CloudFront เชื่อถือ ก่อนเปิด traffic ปัจจุบัน API ฟัง HTTP บนพอร์ต 8080 จึงต้องเพิ่ม TLS ตามแผนในเอกสาร มีเพียง CloudFront ที่เข้าถึงพอร์ต 443 ได้ ให้ใช้การยืนยันโดเมนผ่าน DNS หากออกใบรับรองเอง ตัวที่รับ TLS ต้องส่ง header `X-Forwarded-For` จาก CloudFront ต่อไปยัง API โดยไม่แก้และไม่เติมค่า เพราะ API ใช้ค่าท้ายสุดเป็น IP ของผู้ใช้สำหรับจำกัดจำนวนคำขอ
3. ติดตั้ง [Compose](../../docker-compose.ec2.yml), [deploy](deploy), [publish-snapshot](publish-snapshot), [backup-db](backup-db), [backup-lib.sh](backup-lib.sh) และ unit `agriscan-backup@.service` กับ timer/path ใน [systemd](systemd) ตาม [คู่มือ CI/CD](../../doc/TechStack/CICD.md) ติดตั้ง `backup-lib.sh` ก่อน deploy ครั้งแรก (deploy ตรวจและหยุดก่อนเปลี่ยนสถานะหากไม่มี) ส่วน `/opt/agriscan/backup-requests` (UID 10001, API เขียน marker) UserData และ `deploy` สร้างให้เองแบบ idempotent แล้วเปิด `agriscan-backup-daily.timer`, `agriscan-backup-weekly.timer` และ `agriscan-backup-on-demand.path` ด้วย `systemctl enable --now`  ตั้ง GitHub Variables และทดสอบ manual deploy บน main ตั้ง `SNAPSHOT_ENABLED=true` เมื่อทดสอบ publish และตรวจ v2 ผ่าน CloudFront แล้ว
4. ตั้ง CloudWatch Agent ให้เผยแพร่ `CWAgent/mem_used_percent` และ `disk_used_percent` แบบ aggregate ด้วย dimension `InstanceId` เพียงตัวเดียว โดยเลือก filesystem ที่เก็บ PostgreSQL ตั้ง external uptime monitor ให้เช็ก `/health` และแจ้งเตือนเมื่อ logical backup ล้มเหลวหรือขาดรอบ agent ต้องอ่าน config จากไฟล์บนเครื่องด้วย `amazon-cloudwatch-agent-ctl … -c file:<path>` เพราะ role ของเครื่องอ่าน Parameter Store ได้เพียง `production-env`
5. frontend รองรับ snapshot v2 และอ่าน `VITE_SNAPSHOT_URL` ตามสเปกแล้ว ให้ build โดยใช้ค่า stack output `SnapshotUrl` จากนั้น publish ไปที่ frontend bucket และทำ invalidation ตรวจว่าหน้าเว็บตอบ header ตาม `FrontendHeaders` ในเทมเพลต แล้วทดสอบ SPA deep links, OAuth redirect, `/health`, การรักษา API error status และ snapshot v2 ผ่าน CloudFront ก่อนตั้ง `SNAPSHOT_ENABLED=true`
6. ทดสอบสำรองและกู้ PostgreSQL จาก logical backup บน S3 และ EBS snapshot ก่อนเปิด production ถัง S3, ECR, ดิสก์ข้อมูลและ root EBS ถูกเก็บไว้เมื่อเอา stack ออก หากเปลี่ยน EC2 ให้หยุด DB และ unmount ดิสก์ก่อนถอด แล้วย้ายดิสก์ไปยังเครื่องใหม่ใน Availability Zone เดิม

เทมเพลตใช้โดเมน CloudFront เริ่มต้นสำหรับผู้ใช้ ส่วน Route 53 record ใน stack ใช้กับ API origin เท่านั้น

S3 ใช้ lifecycle rule ยกเลิก multipart upload ที่ยังไม่เสร็จหลังเริ่มไป 1 วัน ทุก prefix ใน `BackupBucket` (ไฟล์ dump) และ `FrontendBucket` (ไฟล์จาก `aws s3 sync`) ส่วน `SnapshotBucket` รับ payload ด้วย `put-object` และ manifest ขนาดเล็ก `HostRole` ยกเลิก multipart upload ได้บน object ใน `BackupBucket` และ `SnapshotBucket` ตามขอบเขตเดียวกับสิทธิ์เขียน

## อัปเดตและย้อนกลับ

1. ตรวจ stack policy ด้วย `aws cloudformation get-stack-policy --stack-name "$STACK"` ตรวจ backup ล่าสุดและบันทึก image digest, frontend release, schema version และค่าพารามิเตอร์เดิมก่อนเปลี่ยน
2. รัน deploy ด้วย `--no-execute-changeset` ตามขั้นตอนแรก ตรวจ `aws cloudformation describe-change-set --change-set-name "$CHANGE_SET_ARN"` โดยใช้ ARN ใหม่ หยุดตรวจแผนย้ายข้อมูลหากพบการลบหรือ replacement ของ Host, DatabaseVolume, DatabaseAttachment หรือ Address
3. เมื่อผ่านการตรวจ ให้ execute change set แล้วใช้ `aws cloudformation wait stack-update-complete --stack-name "$STACK"` ตรวจ events เมื่อเกิดข้อผิดพลาด CloudFormation จะพยายาม rollback ตามค่าเริ่มต้น หากต้องย้อนหลัง update สำเร็จ ให้สร้าง change set จากเทมเพลตและพารามิเตอร์รุ่นเดิม
4. เมื่อต้องย้อนแอป ให้หยุดการเขียน ตรวจความเข้ากันได้ของ schema แล้วใช้ image digest กับ frontend รุ่นก่อน หากต้องกู้ DB ให้เทียบข้อมูลที่เพิ่มหลัง backup ก่อนสลับฐาน

## เปลี่ยน EC2 ที่เสีย

ให้ CloudFormation สร้างเครื่องแทน อย่าสร้าง EC2 เอง เพราะ instance profile, security group, UserData, Elastic IP และสิทธิ์ SSM ของ GitHub ผูกกับ `Host` ใน stack ขั้นตอนนี้ยังไม่เคยซ้อมบน AWS จริง

1. หยุดเครื่องเดิมถ้ายังเข้าถึงได้ และถอดดิสก์ตาม output `DatabaseVolumeId` ออกจากเครื่องเดิม ดิสก์หนึ่งลูกแนบได้ทีละเครื่อง
2. ผ่อน stack policy ชั่วคราวเฉพาะการแทนที่ `Host` และ `DatabaseAttachment` โดยคงข้อห้ามของ `DatabaseVolume` และ `Address` ในสำเนาของ [stack-policy.json](stack-policy.json) แล้วใช้ `aws cloudformation set-stack-policy`
3. สร้าง change set ตาม [สร้างครั้งแรก](#สร้างครั้งแรก) โดยเปลี่ยน `AmiId` เป็น AMI ของ Ubuntu 24.04 รุ่นอื่น ค่าที่เปลี่ยนทำให้ `Host` ถูกแทนที่ ตรวจว่า change set ไม่แทนที่หรือลบ `DatabaseVolume` และ `Address` ก่อน execute
4. รอ `aws cloudformation wait stack-update-complete --stack-name "$STACK"` แล้วใส่ [stack-policy.json](stack-policy.json) ฉบับเดิมกลับทันที
5. ใส่ output `InstanceId` ใหม่ใน GitHub Variable `INSTANCE_ID` ของทั้ง environment backend และ snapshot

หากดิสก์ข้อมูลเสีย ให้สร้างดิสก์แทนใน Availability Zone เดียวกัน จาก DLM snapshot หรือเป็นดิสก์ว่างแบบเข้ารหัส ติดแท็ก `AgriScanStack=<ชื่อ stack>` เพื่อให้ DLM สำรองต่อ แล้วถอดดิสก์เดิมและแนบดิสก์นี้ที่ `/dev/sdf` เอง เก็บดิสก์เดิมไว้ stack ยังอ้าง `DatabaseVolume` ลูกเดิม จึงต้องวางแผนนำดิสก์ใหม่เข้า stack ก่อนอัปเดต stack ครั้งต่อไป

หากดิสก์เดิมถูกลบไปแล้ว ขั้นที่ 3 จะล้มเหลวเพราะ `DatabaseAttachment` อ้างดิสก์ที่ไม่มี ให้แก้ในสำเนาของเทมเพลตก่อนสร้าง change set โดยเพิ่ม volume ชื่อใหม่ที่มีคุณสมบัติเดียวกับ `DatabaseVolume` (เพิ่ม `SnapshotId` เมื่อกู้จาก DLM snapshot) แล้วเปลี่ยน `DatabaseAttachment` และ output `DatabaseVolumeId` ไปอ้างชื่อใหม่ ใส่ชื่อใหม่ใน stack policy ด้วย และตรวจว่า change set ไม่แทนที่ `Address`

## ซ้อมกู้คืน PostgreSQL 16

รันใน Bash ของ root บน EC2 ที่จะกู้คืน ใช้ PostgreSQL 16 ใน Compose และ role ที่ตั้งไว้แล้วผ่าน [db-roles.sql](db-roles.sql) ไฟล์ `.env.ec2` ต้องมาจาก deploy ที่สำเร็จ ห้ามเขียนเอง งด deploy จนกว่าจะตรวจผลเสร็จ ซ้อมกับเครื่องแยกอย่างน้อยไตรมาสละครั้ง

ตั้ง `BACKUP_KEY` เป็นส่วนหลัง `s3://<ชื่อถัง>/` ของบรรทัดที่งานสำรองพิมพ์หลังอัปโหลดสำเร็จ เช่น `daily/20261228T190000Z.dump`

- บนเครื่องเดิม อ่านด้วย `sudo journalctl -u agriscan-backup@daily.service --no-pager` เปลี่ยน `daily` เป็น `weekly` หรือ `on-demand` ได้
- เมื่อเครื่องเดิมหาย ให้ผู้ดูแลตั้ง `BACKUP_BUCKET` จาก output ของ stack แล้วรัน `aws s3 ls --recursive "s3://$BACKUP_BUCKET/"` จากเครื่องของตน เพราะ role ของ EC2 ไม่มีสิทธิ์แสดงรายชื่อไฟล์

`deploy`, `publish-snapshot`, `backup-db` และขั้นตอนสลับฐานใช้ lock เดียวกันที่ `/run/agriscan-release.lock` หากรอเกินกำหนด `deploy` และ `publish-snapshot` (120 วินาที) กับ `backup-db` (600 วินาที) จะแจ้งพาธและเวลารอทาง stderr แล้วจบด้วยสถานะล้มเหลว `backup-db` เก็บ marker ของงาน on-demand ไว้ให้ลองใหม่

บันทึกฟังก์ชันไว้ในไฟล์สิทธิ์ 0600 เพื่อใช้ย้อนกลับจาก shell ใหม่ ไฟล์นี้ไม่มีรหัสผ่าน

```bash
set -euo pipefail
umask 077
install -m 0600 /dev/null /root/agriscan-restore.sh
cat > /root/agriscan-restore.sh <<'RESTORE_SH'
cd /opt/agriscan
source /etc/agriscan/release.conf
export AWS_REGION
compose=(docker compose --env-file .env.ec2 -f docker-compose.ec2.yml)
backup_triggers=(agriscan-backup-on-demand.path agriscan-backup-daily.timer agriscan-backup-weekly.timer)

db_admin() {
  "${compose[@]}" exec -T db sh -ec 'tool=$1; shift; exec "$tool" -U "$POSTGRES_USER" "$@"' sh "$@"
}
check_samples() {
  db_admin psql -X -v ON_ERROR_STOP=1 -d "$1" -c 'SET ROLE agriscan_app' \
    -c 'SELECT (SELECT count(*) FROM samples) AS samples, (SELECT count(*) FROM mycotoxin_results) AS results'
}
begin_cutover() {
  systemctl stop "${backup_triggers[@]}"
  systemctl stop agriscan-backup@{on-demand,daily,weekly}.service
  exec 9>/run/agriscan-release.lock
  flock -w 120 9
  "${compose[@]}" stop api
}
swap_databases() {
  db_admin psql -X -v ON_ERROR_STOP=1 -d postgres -v live="$1" -v incoming="$2" -v saved="$3" <<'SQL'
SELECT datname, pg_terminate_backend(pid, 5000)
FROM pg_stat_activity WHERE datname IN (:'live', :'incoming');
BEGIN;
ALTER DATABASE :"live" RENAME TO :"saved";
ALTER DATABASE :"incoming" RENAME TO :"live";
COMMIT;
SQL
}
finish_cutover() {
  "${compose[@]}" up -d --no-deps --wait --wait-timeout 120 api
  curl -fsS --max-time 15 --retry 3 --retry-all-errors "$SITE_URL/health"
  check_samples agriscan
  exec 9>&-
  systemctl start "${backup_triggers[@]}"
}
RESTORE_SH
source /root/agriscan-restore.sh

dump=$(mktemp)
trap 'rm -f "$dump"' EXIT
aws s3 cp "s3://$BACKUP_BUCKET/$BACKUP_KEY" "$dump"
db_admin pg_restore --list < "$dump" >/dev/null
stamp=$(date -u +%Y%m%dT%H%M%SZ)
restore_db="agriscan_restore_$stamp"
old_db="agriscan_before_$stamp"
printf 'restore_db=%s old_db=%s\n' "$restore_db" "$old_db"
db_admin createdb --template=template0 "$restore_db"
db_admin psql -X -v ON_ERROR_STOP=1 -d "$restore_db" <<'SQL'
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE, CREATE ON SCHEMA public TO agriscan_migrator;
GRANT USAGE ON SCHEMA public TO agriscan_app, agriscan_backup;
ALTER DEFAULT PRIVILEGES FOR ROLE agriscan_migrator IN SCHEMA public GRANT SELECT ON TABLES TO agriscan_backup;
ALTER DEFAULT PRIVILEGES FOR ROLE agriscan_migrator IN SCHEMA public GRANT SELECT ON SEQUENCES TO agriscan_backup;
SQL
db_admin pg_restore --exit-on-error --no-owner --no-privileges --role=agriscan_migrator --dbname="$restore_db" < "$dump"
db_admin psql -X -v ON_ERROR_STOP=1 -d "$restore_db" -c 'SET ROLE agriscan_migrator' -f - < db-grants.sql
check_samples "$restore_db"
```

เทียบจำนวนกับยอด ณ เวลาสำรองและตรวจผลตัวอย่างก่อนสลับ Compose ต่อฐาน `agriscan` เสมอ ให้สลับชื่อจากฐาน `postgres` และเก็บชื่อที่พิมพ์ไว้สำหรับย้อนกลับ ใช้ backup ที่ schema ตรงกับ image ใน `.env.ec2` เท่านั้น

```bash
version=$(db_admin psql -XAt -v ON_ERROR_STOP=1 -d "$restore_db" \
  -c 'SELECT MAX(version_id) FROM goose_db_version WHERE is_applied')
[[ "$version" =~ ^[0-9]+$ ]] && grep -Fx "SCHEMA_VERSION=$version" .env.ec2 || exit 1

begin_cutover
swap_databases agriscan "$restore_db" "$old_db"
finish_cutover
```

หากขั้นตอนตั้งแต่ `begin_cutover` ล้มเหลว ให้ปิด shell เดิมเพื่อปล่อย lock แล้วรันบล็อกนี้ใน Bash ของ root ใหม่ Compose ใช้ฐานชื่อ `agriscan` หากยังเห็นชื่อ `restore_db` ที่บันทึกไว้ แสดงว่าชื่อ `agriscan` ยังชี้ไปที่ฐานเดิม หากเห็นชื่อ `old_db` แสดงว่าชื่อ `agriscan` ชี้ไปที่ฐานที่กู้แล้ว

```bash
set -euo pipefail
cd /opt/agriscan
source /etc/agriscan/release.conf
export AWS_REGION
compose=(docker compose --env-file .env.ec2 -f docker-compose.ec2.yml)
exec 9>/run/agriscan-release.lock
flock -w 120 9
"${compose[@]}" exec -T db sh -ec 'exec psql -U "$POSTGRES_USER" -X -v ON_ERROR_STOP=1 -d postgres' <<'SQL'
SELECT datname FROM pg_database
WHERE datname = 'agriscan' OR datname ~ '^agriscan_(restore|before)_'
ORDER BY datname;
SQL
"${compose[@]}" up -d --no-deps --wait --wait-timeout 120 api
exec 9>&-
systemctl start agriscan-backup-on-demand.path agriscan-backup-daily.timer agriscan-backup-weekly.timer
curl -fsS --max-time 15 --retry 3 --retry-all-errors "$SITE_URL/health"
```

หากต้องย้อนกลับหลังสลับสำเร็จ ให้ตรวจข้อมูลที่เขียนหลังสลับก่อน เปิด Bash ของ root ใหม่แล้วกรอกค่าที่บันทึกไว้ตามลำดับ `restore_db` ตามด้วย `old_db`

```bash
set -euo pipefail
source /root/agriscan-restore.sh
read -r -p 'กรอก restore_db และ old_db คั่นด้วยช่องว่าง: ' restore_db old_db
: "${restore_db:?}" "${old_db:?}"
begin_cutover
swap_databases agriscan "$old_db" "$restore_db"
finish_cutover
```

## ตรวจรับก่อนเปิดบริการ

- [ ] ตรวจว่า PostgreSQL ใช้ EBS ที่ตรงกับ output หลัง reboot และ DLM สร้าง snapshot สำเร็จ
- [ ] ตรวจว่า SSM อ่านได้เฉพาะ parameter ของ stack และ API ปฏิเสธ origin secret ผิด
- [ ] สร้าง Administrator คนแรกตามข้อ 7 ของ [เตรียม EC2 ก่อน deploy ครั้งแรก](../../doc/TechStack/CICD.md#เตรียม-ec2-ก่อน-deploy-ครั้งแรก) และเข้าสู่ระบบได้
- [ ] ตรวจหน้า SPA, OAuth, Guest snapshot v2, API scope และ `/health` ผ่าน CloudFront
- [ ] ตรวจ CPU, memory, disk มีข้อมูลจริงใน CloudWatch และทดสอบรับ SNS
- [ ] ซ้อมกู้ S3 และ EBS เทียบยอดและบันทึกเวลากู้คืนจริง
