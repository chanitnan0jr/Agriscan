# User Stories: Homepage (`US-HOME-*`)

> **เอกสารหลัก**: [USER_STORIES.md](./USER_STORIES.md)  
> **สถานะเอกสาร**: ฉบับปรับปรุงตามข้อสรุป Q1–Q7 (22 พฤศจิกายน 2026) และมติเจ้าของระบบเรื่องบทบาทผู้ใช้ (26 ธันวาคม 2026) อ้างอิงหลักฐานจากการอ่านโค้ดและไฟล์เทสต์ใน repository  
> **สถานะการพัฒนา (ตามโค้ด ณ `8929e77`)**: `US-HOME-01` `IMPLEMENTED` · `US-HOME-02` `IMPLEMENTED` · `US-HOME-03` `DEFERRED` · หลักฐานและ Traceability ใน [USER_STORIES.md §3.1–3.2](./USER_STORIES.md#implementation-status)

---

## สรุป Actor และ Action ที่เกี่ยวข้อง

| Actor | Action ที่เกี่ยวข้อง | ขอบเขตข้อมูลใน MVP (ปัจจุบัน) | หมายเหตุ |
|---|---|---|---|
| `Guest` (`guest`) | `homepage:view_public` | ข้อมูลสาธารณะ (`public`) | เข้าชมหน้าแรกแบบกระชับ เปิดคู่มือ `/guide` และกดไป Public Dashboard โดยไม่ต้องเข้าสู่ระบบ |
| `Administrator` | `homepage:view_public` (`homepage:edit` *เลื่อนไปหลังรุ่นแรก*) | ข้อมูลสาธารณะ (`public`) | เข้าสู่ระบบจากหน้าแรกเห็นทางลัดไป Samples และเมนูตาม Action รวมถึงจัดการบัญชี (`user:manage`) และ activity log (`audit:view`) |
| `Head researcher` | `homepage:view_public` | ข้อมูลสาธารณะ (`public`) | เข้าสู่ระบบและเห็นทางลัดงานแล็บตาม Action (Sample และ Dashboard ภายในขอบเขต `lab_all_samples` ไม่มีเมนูจัดการบัญชี/activity log) |
| `Researcher` | `homepage:view_public` | ข้อมูลสาธารณะ (`public`) | เข้าสู่ระบบและเห็นทางลัดงานแล็บตามสิทธิ์ ขอบเขตการดูและส่งออกเป็น `lab_all_samples` ไม่ใช่เฉพาะของตน (แทนขอบเขตเดิมของ Q3 เมื่อ 26 ธันวาคม 2026) |
| `Research assistant` | `homepage:view_public` | ข้อมูลสาธารณะ (`public`) | เห็นทางลัดงานแล็บเช่นเดียวกับนักวิจัย เพราะเมนูและตาราง Sample ใช้ `lab_all_samples` (ขอบเขต `own_samples` จำกัดเฉพาะการแก้ไขและนำเข้าผล) |
| `General user` (`user`) | `homepage:view_public` | ข้อมูลสาธารณะ (`public`) | เข้าสู่ระบบแล้วไม่มีทางลัดเข้า Samples และไม่เห็นเมนูงานแล็บ เห็นเฉพาะทางเข้าสาธารณะ (หน้าแรก, Dashboard ที่แสดง Public Dashboard, คู่มือ) และบัญชีของตน |

> **หมายเหตุ Q6**: ทีมเลือก **(A) หน้าแรกแบบกระชับ** (แนะนำระบบ + สลับภาษา TH/EN + ปุ่มไป Dashboard + ปุ่มเข้าสู่ระบบ + ทางลัดงานแล็บตามสิทธิ์) โดย **ไม่รวม** หน้าประชาสัมพันธ์ CoE-GFS (`/about`, `/projects`, `/publications`, `/news`, `/partners`, `/contact`) และ **เลื่อน `US-HOME-03` (`homepage:edit` ระบบแก้ไขเนื้อหาหน้าแรก) ไปหลังรุ่นแรก** เมนูและทางลัดหลังเข้าสู่ระบบกรองด้วย `can(action)` จาก `permissions[]` ไม่ได้เดาสิทธิ์จากชื่อ Role

---

## รายละเอียด User Stories

<a id="us-home-01"></a>

### `US-HOME-01`: เข้าชมหน้าแรกและเข้าถึงข้อมูลภาพรวมของแพลตฟอร์ม
- **ที่มาของกติกา**: `[ทีมยืนยัน]` (Q6 เลือกหน้าแรกแบบกระชับ, Q7 เปิด Public Dashboard) + `[พบในระบบเดิม]`
- **User Story**:  
  **ในฐานะ** `Guest` (และผู้ใช้ทุกบทบาทที่เปิดหน้าแรก)  
  **ฉันต้องการ** อ่านข้อมูลภาพรวมของแพลตฟอร์ม เปลี่ยนภาษา TH/EN และกดทางเข้าหลักไปยัง Dashboard หรือปุ่มเข้าสู่ระบบได้โดยไม่มีลิงก์เสีย  
  **เพื่อ** เข้าใจภารกิจของระบบและเข้าถึงข้อมูลสรุปสาธารณะหรือพื้นที่ทำงานได้ทันทีตั้งแต่หน้าแรก
- **สิทธิ์และขอบเขตข้อมูลที่เกี่ยวข้อง**:
  - Action: `homepage:view_public`
  - ขอบเขตข้อมูล: ข้อมูลแนะนำระบบสาธารณะ (`public`) ไม่แสดงข้อมูล Sample รายตัวอย่างหรือข้อมูลส่วนตัวของนักวิจัย
- **Acceptance Criteria (Given / When / Then)**:
  1. **เปิดหน้าแรกและไปที่ Public Dashboard สำเร็จ** `[ทีมยืนยัน]` (Q6, Q7):  
     **Given** `Guest` ยังไม่ได้เข้าสู่ระบบ  
     **When** เปิดหน้า `/` และกดปุ่มทางเข้าหลักไปยัง Dashboard  
     **Then** `Guest` เห็นข้อมูลภาพรวมของ AgriScan Pro พร้อมปุ่มเข้าสู่ระบบ และเมื่อกดปุ่มไป Dashboard ระบบเปิด Public Dashboard แสดงยอดสรุปสาธารณะได้ทันทีโดยไม่ต้องเข้าสู่ระบบ
  2. **สลับภาษา TH/EN สอดคล้องกันทั้งหน้า** `[ทีมยืนยัน]`:  
     **Given** `Guest` เปิดหน้า `/`  
     **When** สลับตัวเลือกภาษาเป็น `TH` หรือ `EN`  
     **Then** ข้อความป้ายกำกับ ปุ่ม CTA และหัวข้อบนหน้าแรกทั้งหมดแสดงผลตามภาษาที่เลือกอย่างสอดคล้อง (ไม่มีปุ่มหรือข้อความภาษาอังกฤษค้างในโหมดภาษาไทย)
  3. **ไม่มีลิงก์เสียหรือลิงก์ที่กดแล้วดีดกลับเงียบ ๆ** `[ทีมยืนยัน]` (Q6):  
     **Given** `Guest` ใช้งานหน้า `/` โดยยังไม่ได้เข้าสู่ระบบ  
     **When** ดูเมนูนำทางและปุ่ม CTA บนหน้าแรก  
     **Then** ไม่มีลิงก์ไปยังหน้าประชาสัมพันธ์ CoE-GFS ที่อยู่นอกขอบเขตรุ่นแรกหรือลิงก์ `/prediction` ที่ต้องล็อกอินแล้วดีดกลับ `/` เงียบ ๆ ทุกลิงก์ที่แสดงให้ `Guest` ต้องเปิดใช้งานได้จริง โดยลิงก์ขั้นตอนงานในส่วน Hero ที่ชี้ไป `/samples` เปิดหน้ารายการพร้อมข้อความแจ้งให้เข้าสู่ระบบสำหรับ `Guest` (ไม่ใช่ลิงก์เสียและไม่เด้งกลับ `/` เงียบ ๆ)
- **หลักฐานจากระบบเดิม**:
  - `frontend/src/App.tsx` (`AppRoutes`, `AppLayout`), `frontend/src/lib/siteRoutes.ts` (`COE_PUBLIC_PAGES`, `isPublicSitePath`)
  - `frontend/src/pages/Homepage.tsx` (`Homepage`, `defaultContent`, `displayContent`, ปุ่ม `<Link to="/dashboard">` และ `<Link to="/prediction">`)
  - `frontend/src/components/Header.tsx` (`CoeHeader`, `publicLinks`, ตัวสลับภาษา TH/EN)
  - `backend/core/views.py` (`HomepageContentView.get`), `backend/core/urls.py` (`/api/homepage/`)
  - **ช่องว่างระบบเดิมที่พบ**:
    1. เส้นทาง `/about`, `/projects`, `/publications`, `/news`, `/partners`, `/contact` ใน `App.tsx` ไม่ได้ประกาศ route parameter `:page` แต่ `frontend/src/pages/CoEGfsPage.tsx` (`CoEGfsPage`) เรียก `useParams().page` ซึ่งได้ค่า `undefined` และสั่ง `<Navigate to="/" replace />` ทำให้ผู้ใช้กดลิงก์จากหน้าแรกหรือเมนูแล้วถูกดีดกลับหน้าแรกทุกครั้ง *(รุ่นแรกตัดหน้าประชาสัมพันธ์เหล่านี้ออกตาม Q6)*
    2. ปุ่ม `Explore predictions` ใน `Homepage.tsx` (บรรทัด 521-523) ลิงก์ไป `/prediction` ซึ่ง `App.tsx` (บรรทัด 87-88) ครอบด้วย `<ProtectedRoute minRole="research_assistant" />` ทำให้ผู้เยี่ยมชมกดแล้วถูก `ProtectedRoute` (`frontend/src/components/ProtectedRoute.tsx`) ดีดกลับ `/` เงียบ ๆ
    3. ในโหมดภาษาไทย (`isThai`) ของ `Homepage.tsx` (บรรทัด 138) ป้าย `partnersViewAll` ยังเป็น `"View all partners"` ภาษาอังกฤษ

---

<a id="us-home-02"></a>

### `US-HOME-02`: เข้าสู่ระบบและเปิดทางลัดไปยังพื้นที่ทำงานตามสิทธิ์จากหน้าแรก
- **ที่มาของกติกา**: `[ทีมยืนยัน]` (Q3, Q6 และมติเจ้าของระบบ 26 ธันวาคม 2026) + `[พบในระบบเดิม]`
- **User Story**:  
  **ในฐานะ** `Administrator`, `Head researcher`, `Researcher`, `Research assistant` หรือ `General user` (บัญชีที่ผู้ดูแลระบบสร้างให้)  
  **ฉันต้องการ** เข้าสู่ระบบจากหน้าแรกและเห็นทางลัดไปยังพื้นที่ทำงานที่ตนเองมีสิทธิ์ (Dashboard ภายใน, รายการ/นำเข้า/ส่งออก Sample สำหรับบทบาทงานแล็บ)  
  **เพื่อ** เริ่มงานวิเคราะห์และจัดการข้อมูลแล็บได้รวดเร็วโดยไม่หลงเข้าเมนูที่ตนเองไม่มีสิทธิ์
- **สิทธิ์และขอบเขตข้อมูลที่เกี่ยวข้อง**:
  - การยืนยันตัวตน (Authentication) และแสดงเมนูนำทาง/ทางลัดตามชุด Action Permission ใน MVP (`dashboard:view_internal`, `sample:view_list_detail`, `sample:import_create`, `sample:import_results`, `sample:export_records`, `user:manage`, `audit:view`)
  - บัญชีที่ยังไม่ได้รับสิทธิ์งานแล็บ (คือ `General user` / `user`) หรือ `Guest` จะเห็นเฉพาะทางเข้าสาธารณะ และไม่มี self-registration: `Administrator` สร้างบัญชีพร้อมรหัสผ่านชั่วคราวให้ (Admin คนแรกสร้างด้วยคำสั่ง `create-admin`) ส่วน Google OAuth เข้าได้เฉพาะบัญชีที่ถูกสร้างไว้แล้วและ active มิฉะนั้นแจ้ง `ACCOUNT_NOT_INVITED` บัญชีที่ยังใช้รหัสชั่วคราวต้องเปลี่ยนรหัสผ่านก่อนใช้งานส่วนอื่น
- **Acceptance Criteria (Given / When / Then)**:
  1. **เข้าสู่ระบบและเห็นทางลัดตามสิทธิ์** `[ทีมยืนยัน]` (Q3, Q6 และมติ 26 ธันวาคม 2026):  
     **Given** ผู้ใช้มีบัญชีงานแล็บ (`Administrator`, `Head researcher`, `Researcher` หรือ `Research assistant`) หรือบัญชี `General user` และกดปุ่มเข้าสู่ระบบจากหน้าแรก  
     **When** เข้าสู่ระบบด้วยอีเมลและรหัสผ่าน หรือ Google OAuth ของบัญชีที่ถูกสร้างไว้แล้วสำเร็จ (และเปลี่ยนรหัสผ่านชั่วคราวเรียบร้อยแล้ว)
     **Then** ระบบแสดงเมนู/ทางลัดเฉพาะส่วนที่ผู้ใช้มีสิทธิ์ตาม Action: ทั้ง 4 บทบาทงานแล็บเห็นปุ่มทางลัดเข้าพื้นที่ทำงาน `/samples` และเมนู Samples (ขอบเขตรายการ `lab_all_samples`), `Administrator` เห็นเมนู Users และ Activity log ด้วย ส่วน `General user` ไม่เห็นปุ่มทางลัดเข้า `/samples` บน hero และไม่เห็นเมนู Samples/Users/Activity log เห็นเฉพาะทางเข้าสาธารณะและบัญชีของตน
  2. **ผู้ใช้ที่ไม่มีสิทธิ์จัดการ Sample ไม่เห็นทางลัดและถูกแจ้งชัดเจนเมื่อเข้าตรง** `[ทีมยืนยัน]`:  
     **Given** ผู้ใช้เป็น `Guest` หรือเข้าสู่ระบบด้วยบัญชี `General user` (`user`) ที่ไม่มีสิทธิ์ `sample:view_list_detail` / `sample:import_create`  
     **When** ดูเมนูบนหน้าแรก คลิกลิงก์ขั้นตอนใน Hero ที่ชี้ไป `/samples` หรือพิมพ์ URL `/samples` โดยตรง  
     **Then** เมนูนำทางไม่แสดงทางลัดไปหน้ารายการ/นำเข้า Sample และเมื่อเข้า URL `/samples` ระบบแจ้งให้เข้าสู่ระบบพร้อมปุ่มเข้าสู่ระบบ (สำหรับ `Guest`) หรือแสดงข้อความปฏิเสธสิทธิ์ชัดเจน (สำหรับ `General user`) ไม่เด้งกลับ `/` โดยไม่แจ้งสาเหตุ และเมื่อเรียก API รายการตัวอย่างโดยตรงได้ `401 MISSING_TOKEN` สำหรับ `Guest` หรือ `403 INSUFFICIENT_PERMISSION` สำหรับ `General user`
  3. **คงบริบทหน้าเดิมหลังเข้าสู่ระบบ** `[ข้อเสนอรอยืนยัน]`:  
     **Given** ผู้ใช้เปิดหน้า `/dashboard` อยู่แล้วกดเข้าสู่ระบบจากแถบเมนู  
     **When** เข้าสู่ระบบสำเร็จ  
     **Then** ระบบอัปเดตสิทธิ์ในหน้า `/dashboard` ให้ใช้งานต่อได้ทันทีโดยไม่บังคับเปลี่ยนเส้นทางกลับไป `/` โดยรหัสผ่านเข้าสู่ระบบโดยไม่เปลี่ยนเส้นทาง และ Google OAuth ส่ง `redirect_to` กลับมายังตำแหน่งเดิม (`pathname` + `search`); บัญชีงานแล็บที่มี `dashboard:view_internal` จะเห็น Dashboard ภายในแทน Public Dashboard ทันที ส่วน `General user` ยังเห็น Public Dashboard ต่อไปโดยไม่มีคำชวนเข้าสู่ระบบซ้ำ
- **หลักฐานจากระบบเดิม**:
  - `frontend/src/components/LoginModal.tsx` (`LoginModal`, `handleSignInSubmit` บรรทัด 65 ที่เรียก `navigate("/")` เสมอ, `handleGoogleAuth`, ปุ่มสมัครสมาชิกถูกซ่อนด้วยคลาส `hidden` ในบรรทัด 209 เนื่องจากระบบใช้การเชิญเท่านั้น)
  - `frontend/src/components/Header.tsx` (`CoeHeader` กรอง `toolLinks` ด้วย `USER_ROLE_WEIGHT`, ส่วน `AppHeader` บรรทัด 57 ตั้ง `/prediction` เป็น `minWeight: 0` ซึ่งขัดกับ `App.tsx`)
  - `frontend/src/components/ProtectedRoute.tsx` (`ProtectedRoute` บรรทัด 34-44 ดีดกลับ `/` โดยไม่แสดงข้อความแจ้งสิทธิ์)
  - `frontend/src/contexts/AuthContext.tsx` (`AuthProvider`, `useAuth`, `isAdmin`, `isContentAdmin`)

---

<a id="us-home-03"></a>

### `US-HOME-03`: แก้ไขและเผยแพร่เนื้อหาข้อความบนหน้าแรก `[เลื่อนไปหลังรุ่นแรก]`
- **สถานะและที่มาของกติกา**: **`[เลื่อนไปหลังรุ่นแรก]` (ทีมยืนยันใน Q6 เลือกหน้าแรกแบบกระชับโดยยังไม่รวม CMS แก้ไขเนื้อหาในรุ่นแรก)** + `[พบในระบบเดิม]` *(คงรายละเอียดไว้ใช้อ้างอิงเมื่อนำกลับมาพัฒนาในรุ่นถัดไป)*
- **User Story**:  
  **ในฐานะ** `Administrator` (หรือ Role ที่มีสิทธิ์ `homepage:edit`)  
  **ฉันต้องการ** แก้ไขข้อความแนะนำ พาดหัว ปุ่ม CTA รูปแบนเนอร์ และตัวเลขสรุปบนหน้าแรก รวมถึงกดคืนค่าเริ่มต้นได้  
  **เพื่อ** ปรับปรุงข้อมูลประชาสัมพันธ์ของศูนย์วิจัยให้เป็นปัจจุบันโดยไม่ต้องแก้ไขโค้ดและ deploy ระบบใหม่
- **สิทธิ์และขอบเขตข้อมูลที่เกี่ยวข้อง (เมื่อเปิดใช้หลังรุ่นแรก)**:
  - Action: `homepage:edit`
  - ขอบเขตข้อมูล: เนื้อหาหน้าแรก (`HomepageContent`)
- **Acceptance Criteria (เก็บไว้สำหรับรุ่นถัดไป)**:
  1. **แก้ไขและบันทึกข้อความหน้าแรกสำเร็จ**:  
     **Given** ผู้ใช้เข้าสู่ระบบด้วยบัญชีที่มีสิทธิ์ `homepage:edit`  
     **When** เปิดตัวแก้ไขหน้าแรก แก้ข้อความพาดหัวและบทนำแล้วกดบันทึก  
     **Then** ระบบบันทึกค่าลงฐานข้อมูล (`PUT /api/homepage/`) และผู้เยี่ยมชมที่เปิดหน้าแรกเห็นข้อความที่อัปเดตใหม่ (รวมถึงในภาษาไทย ไม่ถูกข้อความตั้งต้นเขียนทับ)
  2. **ผู้ใช้ที่ไม่มีสิทธิ์ถูกปฏิเสธ**:  
     **Given** ผู้ใช้เป็น `Researcher` ที่ไม่มีสิทธิ์ `homepage:edit` หรือเป็น `Guest`  
     **When** เปิดหน้าแรกหรือส่งคำขอ `PUT /api/homepage/` โดยตรง  
     **Then** หน้าจอไม่แสดงปุ่มแก้ไขหน้าแรก และ API ปฏิเสธด้วย `401` (สำหรับ `Guest`) หรือ `403 Forbidden` (สำหรับ `Researcher`)
  3. **คืนค่าเริ่มต้นสำเร็จ**:  
     **Given** หน้าแรกถูกแก้ไขจากค่าเริ่มต้นไว้แล้ว  
     **When** ผู้มีสิทธิ์ `homepage:edit` กดคืนค่าเริ่มต้น (`Restore defaults`)  
     **Then** เนื้อหาหน้าแรกกลับสู่ค่าเริ่มต้นและแสดงผลตรงกันทั้งสองภาษา
- **หลักฐานจากระบบเดิม**:
  - `frontend/src/pages/Homepage.tsx` (`save`, `reset`, ปุ่ม `Edit homepage` ตรวจ `isContentAdmin`, เส้นทาง `/manage` ใน `App.tsx`)
  - `backend/core/views.py` (`HomepageContentView.put` ตรวจ `IsAdmin`), `backend/core/models.py` (`HomepageContent`), `backend/core/serializers.py` (`HomepageContentSerializer`)
  - **ช่องว่างระบบเดิมที่พบ**: ใน `Homepage.tsx` (`displayContent`, บรรทัด 105-114) เมื่อผู้ใช้เลือกภาษาไทย โค้ดจะเขียนทับ `eyebrow`, `title`, `intro`, `secondaryCta` ด้วยข้อความคงที่ ทำให้ค่าที่ Admin บันทึกไว้ไม่แสดงในโหมดภาษาไทย และข้อมูลข่าวสาร/โครงการ/พันธมิตรยังฝังตายตัวอยู่ในโค้ด Frontend

---

## ช่องว่างระบบเดิมและข้อสรุปที่เกี่ยวข้อง

### ช่องว่างเฉพาะกลุ่ม Homepage ที่แก้ไข/ตัดออกในรุ่น Rewrite
- หน้าประชาสัมพันธ์ CoE-GFS (`/about`, `/projects`, `/publications`, `/news`, `/partners`, `/contact`) ที่ลิงก์เสียทั้งหมดและระบบแก้ไขเนื้อหา (`US-HOME-03`) ถูกตัดออกจากรุ่นแรกตาม Q6
- ลบปุ่ม/ลิงก์ `/prediction` สำหรับผู้เยี่ยมชมที่เคยดีดกลับ `/` เงียบ ๆ และแก้ข้อความโหมดภาษาไทยให้ครบทุกป้ายกำกับ

### ข้อสรุปที่มีผลต่อกลุ่ม Homepage (ดูรายละเอียดใน [USER_STORIES.md](./USER_STORIES.md#open-decisions))
- **Q3 (ยืนยันแล้ว; ชุดบทบาทและขอบเขตถูกแทนที่เมื่อ 26 ธันวาคม 2026)**: แสดงทางลัดหลังเข้าสู่ระบบตาม Action Permission ที่บัญชีได้รับ (`can(action)`) โดยทั้ง 4 บทบาทงานแล็บ (`Administrator`, `Head researcher`, `Researcher`, `Research assistant`) มีทางลัดเข้า `/samples` และเมนูงานแล็บในขอบเขต `lab_all_samples`, `Administrator` เพียงคนเดียวเห็นเมนูจัดการบัญชีและ activity log, ส่วน `General user` และ `Guest` เห็นเฉพาะทางเข้าสาธารณะ (สำหรับ `Guest` มีปุ่มเข้าสู่ระบบ ส่วน `General user` ที่เข้าสู่ระบบแล้วเข้าถึง `/account` ได้)
- **Q6 (ยืนยันแล้ว)**: หน้าแรกแบบกระชับ (แนะนำระบบ + สลับภาษา TH/EN + ปุ่มไป Dashboard + เข้าสู่ระบบ + ทางลัดตามสิทธิ์) ไม่รวมหน้าประชาสัมพันธ์ CoE-GFS และเลื่อน CMS หน้าแรก (`US-HOME-03`) ไปหลังรุ่นแรก
- **Q7 (ยืนยันแล้ว)**: ปุ่มไป Dashboard บนหน้าแรกพา `Guest` เข้าดู Public Dashboard ได้ทันทีโดยไม่ต้องเข้าสู่ระบบ (และพา `General user` ที่เข้าสู่ระบบแล้วไปยัง Public Dashboard เดียวกัน)
