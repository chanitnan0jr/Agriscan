# User Stories: Homepage (`US-HOME-*`)

> **เอกสารหลัก**: [USER_STORIES.md](./USER_STORIES.md)  
> **สถานะเอกสาร**: ฉบับปรับปรุงตามข้อสรุป Q1–Q7 (22 พฤศจิกายน 2026) — อ้างอิงหลักฐานจากการอ่านโค้ดและไฟล์เทสต์ใน repository โดยยังไม่ได้รันชุดทดสอบจริง  
> **สถานะการพัฒนา (ตามโค้ด ณ `8929e77`)**: `US-HOME-01` `IMPLEMENTED` · `US-HOME-02` `IMPLEMENTED` · `US-HOME-03` `DEFERRED` · หลักฐานและ Traceability ใน [USER_STORIES.md §3.1–3.2](./USER_STORIES.md#implementation-status)

---

## สรุป Actor และ Action ที่เกี่ยวข้อง

| Actor | Action ที่เกี่ยวข้อง | ขอบเขตข้อมูลใน MVP (Q3, Q6) | หมายเหตุ |
|---|---|---|---|
| `Guest` | `homepage:view_public` | ข้อมูลสาธารณะ (`public`) | เข้าชมหน้าแรกแบบกระชับและกดไป Public Dashboard โดยไม่ต้องเข้าสู่ระบบ |
| `Researcher` | `homepage:view_public` | ข้อมูลสาธารณะ (`public`) | เข้าสู่ระบบจากหน้าแรกและเห็นทางลัดงานแล็บตามสิทธิ์ (`own_samples`) |
| `Administrator` | `homepage:view_public` (`homepage:edit` *เลื่อนไปหลังรุ่นแรก*) | ข้อมูลสาธารณะ (`public`) | เข้าสู่ระบบจากหน้าแรกและเห็นทางลัดงานแล็บตามสิทธิ์ (`lab_all_samples`) |

> **หมายเหตุ Q6**: ทีมเลือก **(A) หน้าแรกแบบกระชับ** (แนะนำระบบ + สลับภาษา TH/EN + ปุ่มไป Dashboard + ปุ่มเข้าสู่ระบบ + ทางลัดงานแล็บตามสิทธิ์) โดย **ไม่รวม** หน้าประชาสัมพันธ์ CoE-GFS (`/about`, `/projects`, `/publications`, `/news`, `/partners`, `/contact`) และ **เลื่อน `US-HOME-03` (`homepage:edit` ระบบแก้ไขเนื้อหาหน้าแรก) ไปหลังรุ่นแรก**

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
     **Then** ไม่มีลิงก์ไปยังหน้าประชาสัมพันธ์ CoE-GFS ที่อยู่นอกขอบเขตรุ่นแรกหรือลิงก์ `/prediction` ที่ต้องล็อกอินแล้วดีดกลับ `/` เงียบ ๆ ทุกลิงก์ที่แสดงให้ `Guest` ต้องเปิดใช้งานได้จริง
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
- **ที่มาของกติกา**: `[ทีมยืนยัน]` (Q3, Q6) + `[พบในระบบเดิม]`
- **User Story**:  
  **ในฐานะ** `Researcher` หรือ `Administrator` (ผู้ใช้ที่มีบัญชีในแล็บ)  
  **ฉันต้องการ** เข้าสู่ระบบจากหน้าแรกและเห็นทางลัดไปยังพื้นที่ทำงานที่ตนเองมีสิทธิ์ (Dashboard ภายใน, รายการ/นำเข้า/ส่งออก Sample)  
  **เพื่อ** เริ่มงานวิเคราะห์และจัดการข้อมูลแล็บได้รวดเร็วโดยไม่หลงเข้าเมนูที่ตนเองไม่มีสิทธิ์
- **สิทธิ์และขอบเขตข้อมูลที่เกี่ยวข้อง**:
  - การยืนยันตัวตน (Authentication) และแสดงเมนูนำทาง/ทางลัดตามชุด Action Permission ใน MVP (`dashboard:view_internal`, `sample:view_list_detail`, `sample:import_create`, `sample:import_results`, `sample:export_records`)
  - บัญชีที่ยังไม่ได้รับสิทธิ์งานแล็บ (หรือ `Guest`) จะเห็นเฉพาะทางเข้าสาธารณะ
- **Acceptance Criteria (Given / When / Then)**:
  1. **เข้าสู่ระบบและเห็นทางลัดตามสิทธิ์** `[ทีมยืนยัน]` (Q3, Q6):  
     **Given** ผู้ใช้มีบัญชี `Researcher` หรือ `Administrator` และกดปุ่มเข้าสู่ระบบจากหน้าแรก  
     **When** เข้าสู่ระบบด้วยอีเมลและรหัสผ่าน หรือ Google OAuth สำเร็จ
     **Then** ระบบแสดงเมนู/ทางลัดเฉพาะส่วนที่ผู้ใช้มีสิทธิ์ (Dashboard ภายใน และรายการ/นำเข้า/ส่งออก Sample ตาม Action ที่ถืออยู่)
  2. **ผู้ใช้ที่ไม่มีสิทธิ์จัดการ Sample ไม่เห็นทางลัดและถูกแจ้งชัดเจนเมื่อเข้าตรง** `[ทีมยืนยัน]`:  
     **Given** ผู้ใช้เป็น `Guest` หรือเข้าสู่ระบบด้วยบัญชีที่มีสิทธิ์ดูเฉพาะ Dashboard (ไม่มีสิทธิ์ `sample:view_list_detail` / `sample:import_create`)  
     **When** ดูเมนูบนหน้าแรกหรือพิมพ์ URL `/samples` โดยตรง  
     **Then** เมนูไม่แสดงทางลัดไปหน้ารายการ/นำเข้า Sample และหากเข้า URL ตรงระบบแจ้งให้เข้าสู่ระบบ (สำหรับ `Guest`) หรือแจ้งปฏิเสธสิทธิ์ชัดเจน (สำหรับบัญชีที่ขาดสิทธิ์) ไม่เด้งกลับ `/` โดยไม่แจ้งสาเหตุ
  3. **คงบริบทหน้าเดิมหลังเข้าสู่ระบบ** `[ข้อเสนอรอยืนยัน]`:  
     **Given** ผู้ใช้เปิดหน้า `/dashboard` อยู่แล้วกดเข้าสู่ระบบจากแถบเมนู  
     **When** เข้าสู่ระบบสำเร็จ  
     **Then** ระบบอัปเดตสิทธิ์ในหน้า `/dashboard` ให้ใช้งานต่อได้ทันทีโดยไม่บังคับเปลี่ยนเส้นทางกลับไป `/`
- **หลักฐานจากระบบเดิม**:
  - `frontend/src/components/LoginModal.tsx` (`LoginModal`, `handleSignInSubmit` บรรทัด 65 ที่เรียก `navigate("/")` เสมอ, `handleGoogleAuth`, ปุ่มสมัครสมาชิกถูกซ่อนด้วยคลาส `hidden` ในบรรทัด 209 เนื่องจากระบบใช้การเชิญเท่านั้น)
  - `frontend/src/components/Header.tsx` (`CoeHeader` กรอง `toolLinks` ด้วย `USER_ROLE_WEIGHT`, ส่วน `AppHeader` บรรทัด 57 ตั้ง `/prediction` เป็น `minWeight: 0` ซึ่งขัดกับ `App.tsx`)
  - `frontend/src/components/ProtectedRoute.tsx` (`ProtectedRoute` บรรทัด 34-44 ดีดกลับ `/` โดยไม่แสดงข้อความแจ้งสิทธิ์)
  - `frontend/src/contexts/AuthContext.tsx` (`AuthProvider`, `useAuth`, `isAdmin`, `isContentAdmin`)

---

<a id="us-home-03"></a>

### `US-HOME-03`: แก้ไขและเผยแพร่เนื้อหาข้อความบนหน้าแรก — `[เลื่อนไปหลังรุ่นแรก]`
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
- **Q3 (ยืนยันแล้ว)**: แสดงทางลัดหลังเข้าสู่ระบบตาม Action Permission ของ `Researcher` และ `Administrator` ส่วน `Guest` เห็นเฉพาะทางเข้าสาธารณะและปุ่มเข้าสู่ระบบ
- **Q6 (ยืนยันแล้ว)**: หน้าแรกแบบกระชับ (แนะนำระบบ + สลับภาษา TH/EN + ปุ่มไป Dashboard + เข้าสู่ระบบ + ทางลัดตามสิทธิ์) ไม่รวมหน้าประชาสัมพันธ์ CoE-GFS และเลื่อน CMS หน้าแรก (`US-HOME-03`) ไปหลังรุ่นแรก
- **Q7 (ยืนยันแล้ว)**: ปุ่มไป Dashboard บนหน้าแรกพา `Guest` เข้าดู Public Dashboard ได้ทันทีโดยไม่ต้องเข้าสู่ระบบ
