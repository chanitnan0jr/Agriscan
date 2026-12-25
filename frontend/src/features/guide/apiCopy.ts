import type { Locale } from '../../shared/i18n/locale'

const en = {
  title: 'API reference', subtitle: 'Every endpoint of this system. Read only: nothing on this page sends a request to them.',
  signIn: 'Sign in to read the API reference', back: 'Back to the guide', loading: 'Loading the API reference…',
  filter: 'Filter endpoints', filterPlaceholder: 'Method, path or summary', noMatches: 'No endpoint matches this filter.',
  groups: 'Endpoint groups', link: 'Link to this endpoint',
  access: 'Access', public: 'Anyone, without signing in', refresh: 'Needs the refresh cookie', signedIn: 'Any signed-in user', permission: 'Needs one of these permissions', permissionOne: 'Needs the permission',
  rate: 'Rate limit', noRate: 'No limit', rateValue: '{rps} requests per second, bursts up to {burst} (shared by: {bucket})',
  parameters: 'Parameters', request: 'Request body', responses: 'Responses', fields: 'Fields', errorCodes: 'Error codes', example: 'Example',
  name: 'Name', in: 'In', type: 'Type', required: 'Required', description: 'Description', code: 'Code', meaning: 'Meaning',
  yes: 'Yes', no: 'No', values: 'One of', maxLength: 'At most {value} characters',
  defaultValue: 'Default: {value}', minimum: 'Minimum: {value}', maximum: 'Maximum: {value}', maxItems: 'At most {value} items',
  copy: 'Copy', copied: 'Copied.', copyFailed: 'Could not copy. Select the text and copy it yourself.',
  errorShape: 'Error answers', errorIntro: 'Every error is application/problem+json with these fields.',
  fieldCodes: 'Field error codes', rowCodes: 'Import row error codes',
}

type ApiCopy = { [Key in keyof typeof en]: string }

export const apiCopy = {
  en,
  th: {
    title: 'เอกสาร API', subtitle: 'ปลายทางทั้งหมดของระบบ อ่านอย่างเดียว หน้านี้ไม่ส่งคำขอไปที่ปลายทางเหล่านั้น',
    signIn: 'เข้าสู่ระบบเพื่ออ่านเอกสาร API', back: 'กลับไปคู่มือ', loading: 'กำลังโหลดเอกสาร API…',
    filter: 'กรองปลายทาง', filterPlaceholder: 'เมธอด เส้นทาง หรือคำอธิบายสั้น', noMatches: 'ไม่มีปลายทางที่ตรงกับตัวกรอง',
    groups: 'กลุ่มปลายทาง', link: 'ลิงก์ไปยังปลายทางนี้',
    access: 'สิทธิ์เข้าถึง', public: 'ทุกคน ไม่ต้องเข้าสู่ระบบ', refresh: 'ต้องมี refresh cookie', signedIn: 'ผู้ที่เข้าสู่ระบบแล้ว', permission: 'ต้องมีสิทธิ์ข้อใดข้อหนึ่ง', permissionOne: 'ต้องมีสิทธิ์',
    rate: 'จำกัดความถี่', noRate: 'ไม่จำกัด', rateValue: '{rps} คำขอต่อวินาที ส่งติดกันได้ {burst} (ใช้โควตาร่วม: {bucket})',
    parameters: 'พารามิเตอร์', request: 'เนื้อหาคำขอ', responses: 'คำตอบ', fields: 'ฟิลด์', errorCodes: 'รหัสข้อผิดพลาด', example: 'ตัวอย่าง',
    name: 'ชื่อ', in: 'ตำแหน่ง', type: 'ชนิด', required: 'จำเป็น', description: 'คำอธิบาย', code: 'รหัส', meaning: 'ความหมาย',
    yes: 'ใช่', no: 'ไม่', values: 'เลือกจาก', maxLength: 'ไม่เกิน {value} ตัวอักษร',
    defaultValue: 'ค่าเริ่มต้น: {value}', minimum: 'ค่าต่ำสุด: {value}', maximum: 'ค่าสูงสุด: {value}', maxItems: 'ไม่เกิน {value} รายการ',
    copy: 'คัดลอก', copied: 'คัดลอกแล้ว', copyFailed: 'คัดลอกไม่สำเร็จ เลือกข้อความแล้วคัดลอกเอง',
    errorShape: 'รูปแบบคำตอบเมื่อผิดพลาด', errorIntro: 'ข้อผิดพลาดทุกกรณีเป็น application/problem+json ที่มีฟิลด์ต่อไปนี้',
    fieldCodes: 'รหัสข้อผิดพลาดรายฟิลด์', rowCodes: 'รหัสข้อผิดพลาดรายแถวของการนำเข้า',
  },
} satisfies Record<Locale, ApiCopy>
