import type { Locale } from './locale'

// How stored sample values read on screen; shared by the sample pages and the activity log.

export const statusCopy = {
  en: { pending: 'Pending', in_progress: 'In progress', completed: 'Completed', flagged: 'Flagged' },
  th: { pending: 'รอดำเนินการ', in_progress: 'กำลังดำเนินการ', completed: 'เสร็จแล้ว', flagged: 'ต้องตรวจสอบ' },
} satisfies Record<Locale, Record<string, string>>

export const choiceCopy = {
  en: {
    purpose: { research: 'Research', customer: 'Customer' },
    sample_type: { field: 'Field', market: 'Market', storage: 'Storage', export: 'Export' },
    processing_type: { raw: 'Raw', dried: 'Dried', milled: 'Milled', processed: 'Processed', fermented: 'Fermented' },
    screening_result: { positive: 'Positive', negative: 'Negative' },
  },
  th: {
    purpose: { research: 'งานวิจัย', customer: 'ลูกค้า' },
    sample_type: { field: 'แปลงเพาะปลูก', market: 'ตลาด', storage: 'คลังเก็บ', export: 'ส่งออก' },
    processing_type: { raw: 'ดิบ', dried: 'ตากแห้ง', milled: 'สี/บด', processed: 'แปรรูป', fermented: 'หมัก' },
    screening_result: { positive: 'ผลบวก', negative: 'ผลลบ' },
  },
} as const satisfies Record<Locale, Record<'purpose' | 'sample_type' | 'processing_type' | 'screening_result', Record<string, string>>>

/** Legacy wording: label and one-line description of each state. */
export const processStateCopy = {
  en: {
    registered: { label: 'Registered', description: 'Raw sample received' },
    preparing: { label: 'Preparing', description: 'Researcher preparing sample for test' },
    prepared: { label: 'Prepared', description: 'Preparing process finished' },
    analyzing: { label: 'Analyzing', description: 'Testing machine is ready and analyzing' },
    recorded: { label: 'Recorded', description: 'Test result extracted' },
    completed: { label: 'Completed', description: 'Test result recorded on dashboard' },
  },
  th: {
    registered: { label: 'ลงทะเบียน', description: 'รับตัวอย่างดิบแล้ว' },
    preparing: { label: 'กำลังเตรียม', description: 'นักวิจัยกำลังเตรียมตัวอย่างสำหรับการทดสอบ' },
    prepared: { label: 'เตรียมเสร็จ', description: 'กระบวนการเตรียมตัวอย่างเสร็จสิ้น' },
    analyzing: { label: 'กำลังวิเคราะห์', description: 'เครื่องทดสอบพร้อมและกำลังวิเคราะห์' },
    recorded: { label: 'บันทึกผล', description: 'ดึงผลการทดสอบออกมาแล้ว' },
    completed: { label: 'เสร็จสิ้น', description: 'บันทึกผลการทดสอบบนแดชบอร์ดแล้ว' },
  },
} as const satisfies Record<Locale, Record<string, { label: string; description: string }>>

/** Label of a state; a state this app does not know is shown as sent. */
export function stateLabel(locale: Locale, state: string): string {
  return (processStateCopy[locale] as Readonly<Record<string, { label: string }>>)[state]?.label ?? state
}

/** Notes the backend writes itself, as stored; `process.go` and migration 00003 own the English text. */
const systemNotes: Readonly<Record<string, Readonly<Record<Locale, string>>>> = {
  'Completed automatically: test results were recorded': {
    en: 'Completed automatically: test results were recorded', th: 'เสร็จสิ้นอัตโนมัติ: บันทึกผลการทดสอบแล้ว',
  },
  'Backfilled from existing status': {
    en: 'Added from the status the sample already had', th: 'เพิ่มจากสถานะเดิมของตัวอย่าง',
  },
}

/** A step's note: the backend's own notes are localized, what a person typed is shown as is. */
export function noteText(locale: Locale, note: string): string {
  return systemNotes[note]?.[locale] ?? note
}

export const foodCopy = {
  en: { food: 'Food', feed: 'Animal feed' },
  th: { food: 'อาหาร', feed: 'อาหารสัตว์' },
} satisfies Record<Locale, Record<'food' | 'feed', string>>

export const sortCopy = {
  en: {
    received_at_desc: 'Newest received first', received_at_asc: 'Oldest received first',
    collection_date_desc: 'Newest collection first', collection_date_asc: 'Oldest collection first',
    sample_id_asc: 'Sample ID A–Z', sample_id_desc: 'Sample ID Z–A',
    region_asc: 'Region A–Z', region_desc: 'Region Z–A',
    province_asc: 'Province A–Z', province_desc: 'Province Z–A',
    district_asc: 'District A–Z', district_desc: 'District Z–A',
    food_feed_type_asc: 'Feed, then food', food_feed_type_desc: 'Food, then feed',
    status_asc: 'Status A–Z', status_desc: 'Status Z–A',
  },
  th: {
    received_at_desc: 'เวลารับล่าสุดก่อน', received_at_asc: 'เวลารับเก่าสุดก่อน',
    collection_date_desc: 'วันที่เก็บล่าสุดก่อน', collection_date_asc: 'วันที่เก็บเก่าสุดก่อน',
    sample_id_asc: 'รหัสตัวอย่าง A–Z', sample_id_desc: 'รหัสตัวอย่าง Z–A',
    region_asc: 'ภูมิภาค ก–ฮ', region_desc: 'ภูมิภาค ฮ–ก',
    province_asc: 'จังหวัด ก–ฮ', province_desc: 'จังหวัด ฮ–ก',
    district_asc: 'อำเภอ ก–ฮ', district_desc: 'อำเภอ ฮ–ก',
    food_feed_type_asc: 'อาหารสัตว์ก่อนอาหาร', food_feed_type_desc: 'อาหารก่อนอาหารสัตว์',
    status_asc: 'สถานะ ก–ฮ', status_desc: 'สถานะ ฮ–ก',
  },
} satisfies Record<Locale, Record<string, string>>

/** Region names as the catalog spells them; unknown regions are shown as stored. Thai first, English in brackets. */
export const regionNames = {
  en: { Northern: 'Northern', Northeastern: 'Northeastern', Central: 'Central', Eastern: 'Eastern', Western: 'Western', Southern: 'Southern' },
  th: {
    Northern: 'ภาคเหนือ (Northern)', Northeastern: 'ภาคตะวันออกเฉียงเหนือ (Northeastern)', Central: 'ภาคกลาง (Central)',
    Eastern: 'ภาคตะวันออก (Eastern)', Western: 'ภาคตะวันตก (Western)', Southern: 'ภาคใต้ (Southern)',
  },
} as const satisfies Record<Locale, Readonly<Record<string, string>>>
