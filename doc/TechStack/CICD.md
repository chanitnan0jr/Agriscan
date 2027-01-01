# CI/CD ของ AgriScan Pro

แผนทีมกำหนด [เกณฑ์ Go](Backend.md#4-build-testing-และ-cicd-go), [เกณฑ์ Bun](Frontend.md#5-build-testing-และ-cicd-bun), [การสำรองก่อน migration](Infrastructure.md#backup-recovery-point) และ [ลำดับเผยแพร่ snapshot v2](Infrastructure.md#snapshot-cutover) ไฟล์นี้บันทึกวิธีที่เลือกใช้ใน GitHub Actions

## ส่วนที่กำหนดเพิ่มระหว่าง implement

| Workflow | เริ่มทำงานเมื่อ | ผลที่ต้องได้ |
|---|---|---|
| [CI](../../.github/workflows/ci.yml) | เปิดหรืออัปเดต PR และ push เข้า main | Backend, frontend และ infrastructure ผ่านครบ |
| [Mutation testing](../../.github/workflows/mutation.yml) | ทุกวันอาทิตย์ 19:23 UTC หรือสั่ง Run workflow เอง | `scripts/verify.sh backend --full` และ `frontend --full` ผ่านเกณฑ์ 90% ไม่เป็นเงื่อนไขของ CI หรือ deploy |
| [Deploy backend](../../.github/workflows/deploy-backend.yml) | สั่ง Run workflow จาก main | ECR มี image ที่ผ่าน CI และ CloudFront ตอบ `/health` ด้วยสถานะ ok |
| [Deploy frontend](../../.github/workflows/deploy-frontend.yml) | สั่ง Run workflow จาก main | index ที่ได้ผ่าน CloudFront ตรงกับไฟล์ที่ build หลัง invalidation |
| [Publish dashboard snapshot](../../.github/workflows/dashboard-snapshot.yml) | สั่งเองจาก main หรือทุกชั่วโมงนาทีที่ 17 เมื่อ `SNAPSHOT_ENABLED=true` ทั้งการสั่งด้วยมือและตามเวลา ขณะ `false` ทดสอบตาม [ทดสอบ publish ด้วยมือ](#snapshot-manual-test) | SSM สำเร็จและตรวจ manifest กับ payload v2 ผ่าน CloudFront |

- CI สำหรับ push เข้า main อัปโหลด `api` และ `site` อายุ 7 วัน Deploy ตรวจ run ล่าสุดจาก `ci.yml` โดยกรอง main, event push และ SHA ที่กำลัง deploy ต้องได้ผล success จึงดาวน์โหลดจาก run ID นั้น เมื่อมี run ใหม่กำลังทำงานให้รอจนผ่าน หาก artifact หมดอายุให้ re-run ทุก job ของ push เดิม
- กำหนด GitHub Actions ด้วย commit SHA เต็ม ก่อนเปลี่ยนเวอร์ชันให้ตรวจ tag จาก repository ต้นทางและปรับ SHA พร้อม comment เก็บ concurrency แยกต่อบริการ ใช้ flock ร่วมกันบน EC2
- ใช้ Go 1.27.5 ตาม go.mod และ Dockerfile (ก่อนหน้าคือ 1.26.12 และก่อนนั้น 1.26.11 ที่ govulncheck พบ 5 รายการ) ข้าม 1.27.4 เพราะ govulncheck พบช่องโหว่ stdlib 6 รายการที่โค้ดเรียกใช้ CI อ่านเวอร์ชันจาก go.mod จึงต้องขยับ go.mod กับ Dockerfile พร้อมกันเสมอ เลือก Node 24 และ Bun 1.4.5 กำหนด fuzz target ละ 30 วินาที ตรวจ coverage จากจำนวนครั้งที่แต่ละ block ทำงานเพื่อป้องกันการปัดเศษ ใช้ Gremlins 90% รวมทั้งโมดูล และ Stryker 90% ตาม config โดยย้าย mutation testing ออกจาก CI รายคอมมิตไปรันรายสัปดาห์ใน `mutation.yml` เพราะ Stryker ใช้เวลาหลายชั่วโมงและทำให้ deploy ต้องรอ CI ของ main นานตาม ทุก job ตั้ง `timeout-minutes`, checkout ใช้ `persist-credentials: false`, Dependabot เปิด PR รายเดือนแบบรวมกลุ่มต่อ ecosystem (GitHub Actions, Go modules, Bun และ Docker) และ job infrastructure ตรวจ workflow ด้วย zizmor (ปักเวอร์ชัน)
- เพิ่ม CI สำหรับ CloudFormation, Compose, ShellCheck และตัวตรวจ snapshot ตรวจสอบการกู้คืนบนฐานว่างด้วย client จาก image ที่ build โดยใส่ตัวอย่างพร้อมค่าทศนิยม `0.00001` ก่อนเปรียบเทียบยอด
- เลือก ECR ตาม stack ใช้ tag นำหน้าด้วย `ci-`  ประกอบด้วย commit, run ID และ attempt จากนั้นส่ง digest SHA-256 เข้า SSM document ที่จำกัดรูปแบบพารามิเตอร์ ใช้ Goose v3.30.2 ใน image เดียวกับ migrations
- อัปโหลดไฟล์ static ก่อน index แล้วเก็บ assets รุ่นก่อนสำหรับ browser ที่ยังเปิดหน้าเก่าไว้ ใช้ invalidation ทั้ง distribution หลังเปลี่ยน index
- ตั้งเวลา snapshot เป็นนาทีที่ 17 UTC ของทุกชั่วโมงเพื่อเลี่ยงต้นชั่วโมง และคง `SNAPSHOT_ENABLED=false` ไว้จนกว่าจะทดสอบ publish และตรวจ v2 ผ่าน CloudFront บน AWS สำเร็จ

## ตั้งค่า GitHub

ใน Settings → Environments สร้างสาม Environment ตั้ง Deployment branches เป็น Selected branches → `main` เท่านั้นทุกตัว แล้วตั้ง Environment variable ชื่อ `AWS_ROLE_ARN` ให้ตรงกับ output ตามตาราง ใช้ `GitHubSubject=repo:ORG/REPO:environment:production` เป็นฐานใน CloudFormation เทมเพลตเติม suffix ของแต่ละงานให้เอง ลบค่า AWS_ROLE_ARN ระดับ repo ที่เคยใช้ร่วมกันเมื่อย้ายแล้ว

| Environment | Stack output | สิทธิ์ |
|---|---|---|
| production-backend | BackendRoleArn | push/ตรวจ image ผ่าน ECR และ SSM Deploy |
| production-frontend | FrontendRoleArn | อัปโหลด frontend และ invalidation |
| production-snapshot | SnapshotRoleArn | SSM PublishSnapshot เท่านั้น |

repo นี้เป็น private บน GitHub Pro (GitHub Education) จึงสร้าง Environment และจำกัด Deployment branches ได้ แต่ตั้ง required reviewers ไม่ได้ ([GitHub Docs](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments)) การป้องกัน deploy จึงอาศัย branch `main`, การกด Run workflow ด้วยมือของผู้มีสิทธิ์เขียน repo, CI ของ commit นั้นที่ต้องผ่าน และ OIDC ที่ผูกชื่อ Environment หากย้ายไป repo public หรือ GitHub Enterprise ค่อยเพิ่ม required reviewers ให้สองงาน deploy (ไม่ควรตั้งบน production-snapshot เพราะงานรายชั่วโมงจะต้องรออนุมัติ) ตั้งค่าที่เหลือเป็น Repository Variables เพื่อให้ CI และเงื่อนไขเปิด schedule อ่านได้

| Variable | ค่า |
|---|---|
| AWS_REGION | Region ของ stack |
| INSTANCE_ID | InstanceId |
| REGISTRY_URL | RegistryUrl |
| DEPLOY_DOCUMENT | DeployDocument |
| SNAPSHOT_DOCUMENT | SnapshotDocument |
| SITE_URL | SiteUrl |
| FRONTEND_BUCKET | FrontendBucket |
| FRONTEND_DISTRIBUTION_ID | FrontendDistributionId |
| SNAPSHOT_URL | SnapshotUrl รวม /v2 |
| SNAPSHOT_ENABLED | `false` จนกว่าจะทดสอบ publish และตรวจ v2 ผ่าน CloudFront บน AWS สำเร็จ แล้วตั้ง `true` ควบคุมทั้งการรันด้วยมือ (`workflow_dispatch`) และตามเวลา (`schedule`) |

## เส้นทาง release และต้นทุนที่เพิ่ม

```mermaid
sequenceDiagram
    participant CI as CI main
    participant CD as Manual deploy
    participant AWS as ECR / SSM
    participant DB as PostgreSQL
    participant API as Go API
    CI->>CD: SHA และ artifacts ที่ตรวจผ่าน
    CD->>AWS: push image และส่ง digest
    AWS->>DB: dump แล้วตรวจและอัปโหลด S3
    AWS->>DB: migrate และตรวจ schema version
    AWS->>API: สลับ image และตรวจ local + CloudFront
    alt ผ่าน
        AWS->>AWS: บันทึก digest และ schema
    else schema ตรงกับ release เดิม
        AWS->>API: กู้ release เดิมแล้วแจ้งว่า deploy ล้มเหลว
    else schema เปลี่ยน
        AWS->>AWS: หยุดและให้ผู้ดูแลตรวจ
    end
```

ประมาณการนาทีต่อเดือนบน Linux x64 2 cores (repo private, GitHub Free): นาทีต่อเดือน = จำนวนรอบ CI × นาที CI ที่วัดได้ + ~4.3 × นาที mutation ที่วัดได้ (รอบแรกรันเต็ม รอบหลังเป็น incremental) + deploy × ~5 + snapshot × ~1 แล้วหักโควตาฟรี 2,000 นาที ส่วนที่เหลือคิดตามอัตราต่อนาทีใน [อัตรา GitHub Actions](https://docs.github.com/en/billing/reference/actions-runner-pricing) ค่านาทีของ CI และ mutation ต้องมาจาก run จริงรอบแรก ๆ ยังไม่มีตัวเลขยืนยัน ตรวจค่าใช้จริงใน Billing

Mutation ฝั่ง frontend ใช้ Stryker incremental (`reports/stryker-incremental.json`) เก็บใน actions/cache ระหว่างรอบรายสัปดาห์ หากต้องการรันเต็มใหม่ให้ลบ cache ชื่อ `stryker-incremental-*` ใน Actions UI หรือด้วย `gh cache delete` รอบที่ไม่ผ่านเกณฑ์ยังบันทึกผลไว้ แต่รอบที่ถูกตัดเพราะ timeout จะไม่บันทึก เพราะ Stryker เขียนไฟล์ incremental ตอนจบรอบ การรันตามตารางที่ล้มเหลวจะมีอีเมลแจ้งผู้ที่แก้ cron ใน workflow ล่าสุด (ตรวจเงื่อนไขอีกครั้งใน GitHub Docs) จึงควรเปิดแท็บ Actions ตรวจหลังรอบรายสัปดาห์ทุกครั้ง

## เตรียม EC2 ก่อน deploy ครั้งแรก

1. ใช้ [CloudFormation รุ่นนี้](../../infra/aws/production.yml) และทำขั้นตอน mount EBS ในคู่มือ AWS ตรวจว่าเครื่องมี Docker Compose v2 ที่รองรับ `--wait`, AWS CLI v2 ([วิธีติดตั้ง](../../infra/aws/README.md#ติดตั้ง-aws-cli-v2-บน-ec2)), flock และ SSM Agent ที่รองรับ `interpolationType: ENV_VAR`
2. ให้ผู้ดูแลนำไฟล์จาก release ที่ตรวจแล้วไปยัง EC2 ผ่านช่องทางจัดการเครื่องที่ทีมใช้ รันจาก root ของชุดไฟล์บน EC2 เมื่อเปลี่ยน Compose หรือสคริปต์ให้ติดตั้งซ้ำก่อน deploy

```bash
sudo install -d -m 0700 /etc/agriscan /opt/agriscan /opt/agriscan/bin
sudo install -m 0600 docker-compose.ec2.yml infra/aws/db-roles.sql infra/aws/db-grants.sql /opt/agriscan/
sudo install -m 0600 scripts/ci/snapshot.py /opt/agriscan/bin/
sudo install -m 0600 infra/aws/backup-lib.sh /opt/agriscan/bin/
sudo install -m 0700 infra/aws/deploy infra/aws/publish-snapshot infra/aws/backup-db /opt/agriscan/bin/
sudo install -d -o 10001 -g 10001 -m 0700 /opt/agriscan/backup-requests # deploy ทำซ้ำให้เอง
sudo install -m 0644 infra/aws/systemd/* /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now agriscan-backup-daily.timer agriscan-backup-weekly.timer agriscan-backup-on-demand.path
```

3. ให้ root สร้าง `/etc/agriscan/release.conf` สิทธิ์ 0600 ใส่ shell assignments สำหรับ `STACK_NAME`, `AWS_REGION`, `REGISTRY_URL`, `SITE_URL` (HTTPS URL ของ CloudFront ไม่มี slash ท้าย), `BACKUP_BUCKET` และ `SNAPSHOT_BUCKET` จาก stack นี้เท่านั้น ไฟล์นี้ถูกอ่านด้วย Bash โดยตรง
4. สร้าง SecureString `/<stack-name>/production-env` รูปแบบ Compose env file ประกอบด้วย `POSTGRES_PASSWORD` ของผู้ดูแล, `APP_PASSWORD`, `MIGRATOR_PASSWORD`, `BACKUP_PASSWORD` สุ่มแยกกันเป็น hex 64 หลัก เขียนแบบ KEY=value ทีละบรรทัด ไม่มี quote หรือช่องว่าง เพราะ `backup-lib.sh` อ่านรหัสผ่านฐานด้วย `sed` ตามด้วย `JWT_SECRET` อย่างน้อย 32 ไบต์ และ `ORIGIN_VERIFY_SECRET` ตรงกับ CloudFront หากเปิด Google ให้เพิ่ม `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` หากเปิดการตั้งรหัสผ่านใหม่ทางอีเมลให้เพิ่ม `SMTP_HOST`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `MAIL_FROM` (ใส่อีเมลอย่างเดียว ไม่มีช่องว่าง) และ `SITE_URL` ค่าเดียวกับใน `release.conf` (`SMTP_PORT` ไม่ใส่ = `587`) เก็บเฉพาะตัวแปรแอป ค่าที่ไม่ใช่รหัสผ่านฐานทั้งสี่และมี `$`, `#` หรือช่องว่างให้ครอบด้วย single quotes เช่น `SMTP_PASSWORD='ab$cd'` เพราะ Compose แทนที่ `$cd` และตัดข้อความหลัง ` #` (ในค่ามี single quote ไม่ได้) `deploy` หยุดก่อนเริ่มงานเมื่อพบ `$` หรือ ` #` นอก single quotes จึงใส่คำอธิบายท้ายค่าไม่ได้ (ใส่เป็นบรรทัดแยก) และบอกเฉพาะชื่อตัวแปร การเปลี่ยนรหัสของฐานที่มีข้อมูลแล้วดู [หมุนรหัสผ่านฐานที่ใช้งานอยู่](#หมุนรหัสผ่านฐานที่ใช้งานอยู่)
5. เตรียม HTTPS สำหรับ `OriginDomain:443` บน host ให้ส่งต่อไปยัง `127.0.0.1:8082` พร้อมใบรับรองที่ CloudFront เชื่อถือ [Compose](../../docker-compose.ec2.yml) เปิด HTTP เฉพาะ loopback การตั้ง TLS และต่ออายุใบรับรองเป็นงานเตรียม host ที่ยังต้องทำ
6. เตรียม role ตามหัวข้อถัดไปแล้วเรียก Deploy backend แล้วตรวจ SSM command ID, object ใน `pre-migration/` และ health จากนั้นเรียก Deploy frontend แล้วตรวจหน้า SPA จาก URL จริง
7. ฐานใหม่ยังไม่มีบัญชี และระบบไม่มีการสมัครเอง ให้สร้าง Administrator คนแรกบน EC2 คำสั่งพิมพ์รหัสผ่านชั่วคราวครั้งเดียว แล้วตรวจ login จาก URL จริง ([เมื่อรหัสหายหรือพิมพ์อีเมลผิด](../../backend/cmd/agriscan/README.md))

```bash
sudo sh -c 'cd /opt/agriscan && docker compose --env-file .env.ec2 -f docker-compose.ec2.yml \
  exec -T api agriscan create-admin -email admin@lab.example -name "Lab Admin"'
```

## เตรียมสิทธิ์ฐานข้อมูลครั้งเดียว

ใช้ shell ของ root บน EC2 หลัง mount EBS และติดตั้งไฟล์แล้ว ฐานใหม่ใช้ admin ชื่อ `agriscan_admin` ฐานเดิมที่เคยใช้ `agriscan` เป็น superuser ต้องใส่ `DB_ADMIN_USER=agriscan` ใน SecureString พร้อมรหัสเดิม สำรองข้อมูลและหยุดเขียนก่อนโอนเจ้าของตาราง ตรวจว่า role ใหม่ยังไม่มีอยู่ สคริปต์ SQL ทำงานใน transaction และจะหยุดเมื่อชื่อ role ชนกัน

```bash
cd /opt/agriscan
set -eu
umask 077
source /etc/agriscan/release.conf
export AWS_REGION
admin_env=$(mktemp)
trap 'rm -f "$admin_env"' EXIT
aws ssm get-parameter --name "/$STACK_NAME/production-env" --with-decryption --query Parameter.Value --output text > "$admin_env"
# Compose validates the API reference even when starting only db.
db=(docker compose --env-file "$admin_env" -f docker-compose.ec2.yml)
export API_IMAGE="$REGISTRY_URL:bootstrap"
"${db[@]}" up -d --no-recreate --wait db
"${db[@]}" exec -T db sh -c 'psql -U "$POSTGRES_USER" -d agriscan' < db-roles.sql
"${db[@]}" exec db sh -c 'psql -U "$POSTGRES_USER" -d agriscan'
```

ใน psql ใช้ `\password agriscan_app`, `\password agriscan_migrator`, `\password agriscan_backup` ทีละคำสั่ง ใส่ค่าที่ตรงกับแต่ละ password ใน SSM แล้วออกด้วย `\q` และปิด root shell เพื่อทำลายไฟล์ชั่วคราว ให้ใช้ขั้นตอนตั้งรหัสซ้ำเฉพาะ role ที่หมุนรหัส การ deploy ปกติใช้ migrator ลง schema และ GRANT ตาม [db-grants.sql](../../infra/aws/db-grants.sql) ใช้ backup อ่านข้อมูล และให้ API ใช้ agriscan_app หลัง restore ให้ตรวจเจ้าของตารางและ GRANT อีกครั้งก่อนสลับฐาน

<a id="deploy-digest"></a>

### Deploy digest ที่เลือกเอง

Deploy backend สร้าง image จาก `main` ทุกครั้ง หากต้องการรุ่นที่อยู่ใน ECR แล้ว ให้รันบน EC2 แล้วพิมพ์ digest เต็มที่ขึ้นต้นด้วย `sha256:`

```bash
read -rp 'digest: ' digest
sudo /opt/agriscan/bin/deploy "$digest"
```

### หมุนรหัสผ่านฐานที่ใช้งานอยู่

1. งด deploy อื่น จด digest ที่ใช้อยู่ด้วย `sudo grep '^API_IMAGE=' /opt/agriscan/.env.ec2` และเตรียมค่าใหม่ของ SecureString `production-env` ให้พร้อมบันทึก
2. เปิด shell ของ root ด้วย `sudo -i` แล้วรันบล็อกนี้ ใช้ `\password` เฉพาะ role ที่หมุน ไม่ต้องรัน `db-roles.sql` ซ้ำ

   ```bash
   cd /opt/agriscan
   docker compose --env-file .env.ec2 -f docker-compose.ec2.yml exec db \
     sh -c 'psql -U "$POSTGRES_USER" -d agriscan'
   ```

3. บันทึก SecureString แล้ว [deploy digest เดิม](#deploy-digest) ทันที

จนกว่า deploy จะสำเร็จ งานสำรองล้มเหลวถ้าหมุน `agriscan_backup` และ API เปิดการเชื่อมต่อใหม่ไม่ได้ถ้าหมุน `agriscan_app` เมื่อเสร็จให้ `/health` ตอบ ok แล้วรัน `sudo systemctl start agriscan-backup@daily.service` และดูว่า `sudo journalctl -u agriscan-backup@daily.service -n 20 --no-pager` มีบรรทัด `s3://` ของรอบนี้

## การกู้เมื่อ deploy ล้มเหลว

[สคริปต์ deploy](../../infra/aws/deploy) ดึง secrets ลงไฟล์ชั่วคราวที่ root อ่านได้ ตรวจ mount และรอ DB พร้อม ล็อกด้วย PostgreSQL advisory lock หมายเลข 26116001 ระหว่าง dump ใช้เลขนี้ร่วมกับงาน backup อื่น ตรวจสารบัญแล้วอัปโหลด S3 ก่อน goose up เมื่อ API healthy จึงเก็บ env พร้อม digest ที่ใช้ไว้ใน `/opt/agriscan/.env.ec2` สำหรับงานรอบต่อไป งานนี้ครอบคลุม pre-migration ส่วน backup หลัง import รายวันและรายสัปดาห์ติดตั้งผ่าน [`backup-db`](../../infra/aws/backup-db) กับ [systemd](../../infra/aws/systemd) ตาม [โมดูล backup](../../backend/internal/backup/README.md)

- เมื่อ SSM ล้มเหลวหรือ timeout ให้ตรวจ command ID และสถานะจริงบนเครื่องก่อน retry การยกเลิก workflow ไม่ได้ยกเลิกคำสั่งที่ EC2 รับไปแล้ว
- ตรวจ API ผ่าน Docker healthcheck และ `SITE_URL/health` บนเครื่องก่อนบันทึก `.env.ec2` หากสลับแล้วไม่ผ่านและ version ใน goose ตรงกับไฟล์เดิม ระบบเรียก Compose ด้วย digest และ env เดิม ตรวจ health ซ้ำและคืนสถานะล้มเหลวให้ GitHub รับทราบ ต้องรักษาไฟล์ migration ที่ใช้งานแล้วให้เป็น immutable และตรวจความเข้ากันได้ของข้อมูลในแต่ละ release
- หากเป็นรอบแรก รุ่นเดิมไม่มี SCHEMA_VERSION, schema เปลี่ยน หรือ rollback ไม่ผ่าน ให้หยุดเขียน ตรวจ log และเทียบ schema กับ image ที่จะใช้ก่อนกู้ด้วยมือ ดู [วิธีกู้ฐาน](../../infra/aws/README.md#ซ้อมกู้คืน-postgresql-16) การตรวจ CloudFront ซ้ำจาก runner หลัง SSM สำเร็จเป็นการตรวจภายนอกเท่านั้น
- ECR เก็บ digest ที่ติด `keep-live` และ `keep-previous` โดยยกเว้นสอง tag นี้จาก immutability รูปแบบ `ci-*` เข้าเกณฑ์ลบหลัง 30 วันและ untagged หลัง 7 วัน ตรวจ lifecycle preview ก่อนใช้กับ repository เดิมและติด tag ป้องกัน image ที่ใช้งานก่อนเปิด policy
- หาก frontend ล้มเหลวหลังเปลี่ยน index ให้ใช้ dist ที่ผ่านการตรวจของรุ่นก่อนจาก GitHub ภายใน 7 วัน อัปโหลด assets ตามด้วย index และ invalidate ตาม workflow
- ใช้ [ตัวตรวจ v2](../../scripts/ci/snapshot.py) ทั้งบน host ก่อนอัปโหลดและผ่าน CloudFront หลังเผยแพร่ คำสั่ง `agriscan snapshot publish --stdout` ส่งเฉพาะ payload JSON v2 ทาง stdout ตัวตรวจเช็กฟิลด์ จำนวน สัดส่วน ผลรวมของกลุ่ม และ `suppressed_count` ที่ต้องเป็น `0` จากนั้นเขียนไฟล์ version แบบห้ามทับก่อนเปลี่ยน manifest รูปของไฟล์อยู่ใน [API Contract](../APIContract/README.md#public-privacy) คง `SNAPSHOT_ENABLED=false` ไว้จนกว่าจะทดสอบ publish และตรวจ v2 ผ่าน CloudFront

## ตรวจรับและแก้ปัญหา

- [ ] รัน CI ที่ main ให้ครบแล้วตรวจ SHA, artifacts และอายุ หากไม่พบ run ให้ตรวจ trigger และ Actions read permission
- [ ] ทดลอง deploy ด้วยแต่ละ Environment ถ้า AssumeRole ล้มเหลวให้เทียบชื่อ repo, branch rules, suffix และ role ARN
- [ ] ยืนยัน backup ใน S3 และทดสอบ rollback บนเครื่องทดสอบทั้งกรณี schema เดิมและเปลี่ยนรุ่น ตรวจ `docker compose --env-file .env.ec2 -f docker-compose.ec2.yml ps`
- [ ] ตรวจหน้าเว็บจริงและ API ผ่าน CloudFront หากได้ 502 ให้ตรวจ TLS origin และพอร์ต loopback
- [ ] ตั้ง `SNAPSHOT_ENABLED=true` เมื่อดูรายชื่อสินค้าในไฟล์แล้วว่าเผยแพร่ได้ (`sub_type` เป็นข้อความที่ผู้ใช้พิมพ์เอง) และตรวจ manifest, SHA-256 และอายุข้อมูลผ่าน CloudFront แล้ว

<a id="snapshot-manual-test"></a>

## ทดสอบ publish ด้วยมือ

ขณะ `SNAPSHOT_ENABLED=false` งาน [Publish dashboard snapshot](../../.github/workflows/dashboard-snapshot.yml) ไม่รันทั้งตามเวลาและเมื่อสั่งด้วยมือ จึงทดสอบด้วยสองคำสั่งท้ายของ workflow นั้นแทน ขั้นที่ 2 เผยแพร่ไฟล์ให้ทุกคนเห็นจริง ให้ตรวจรายชื่อสินค้าในขั้นที่ 1 ก่อน

**ขั้นที่ 1** บนเครื่อง EC2 พิมพ์ไฟล์ออกมาอ่านโดยยังไม่เผยแพร่

```bash
sudo sh -c 'cd /opt/agriscan && docker compose --env-file .env.ec2 -f docker-compose.ec2.yml \
  exec -T api agriscan snapshot publish --stdout'
```

**ขั้นที่ 2** บนเครื่องที่มีสิทธิ์ AWS และมี repo นี้ ใส่ค่าจากตาราง Variable ด้านบนแล้วรันจาก root ของ repo ตัวตรวจ CloudFront ดูว่าไฟล์ถูกต้องและสร้างหลังเวลาเริ่ม แต่ไม่รู้ว่ามาจากคำสั่งรอบนี้หรือไม่ จึงให้รันเมื่อ SSM สำเร็จเท่านั้น

```bash
export AWS_REGION='ค่า AWS_REGION จากตาราง Variable'
export INSTANCE_ID='ค่า INSTANCE_ID จากตาราง Variable'
export DOCUMENT='ค่า SNAPSHOT_DOCUMENT จากตาราง Variable'
export SNAPSHOT_URL='ค่า SNAPSHOT_URL จากตาราง Variable'
started=$(date +%s)
bash scripts/ci/ssm.sh && python3 scripts/ci/snapshot.py "$SNAPSHOT_URL" "$started"
```
