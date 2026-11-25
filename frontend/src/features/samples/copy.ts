import type { Locale } from '../../shared/i18n/locale'
import type { sampleFoodTypes, sampleSorts, sampleStatuses } from './sampleCriteria'

const en = {
  title: 'Samples', detail: 'Sample details', back: 'Back to samples', count: 'Matching samples',
  search: 'Search by sample ID, commodity, or province', region: 'Region', province: 'Province',
  commodity: 'Commodity', food: 'Food or feed', status: 'Status', from: 'Collected from', to: 'Collected through',
  sort: 'Sort by', perPage: 'Rows per page', apply: 'Apply filters', clear: 'Clear filters', all: 'All',
  id: 'Sample ID', collected: 'Collection date', tested: 'Toxins tested', positive: 'Toxins detected',
  previous: 'Previous page', next: 'Next page', page: 'Page', loading: 'Loading samples…',
  empty: 'There are no samples in your scope yet.', noMatches: 'No samples match these filters.',
  invalidFilters: 'Check the filters, dates, and page number.', invalidId: 'Enter one sample ID.',
  missing: 'Sample not found.', denied: 'You do not have access to this sample.',
  expired: 'Your session has expired. Sign in again to continue.',
  failed: 'Could not load the samples.', retry: 'Retry', requestId: 'Request ID',
  district: 'District', received: 'Received at', screening: 'Screening result',
  notes: 'Notes', results: 'Mycotoxin results', toxin: 'Toxin', value: 'Concentration', unit: 'Unit',
  updated: 'Updated', noResults: 'No test results have been recorded.', unspecified: 'Not specified',
  detected: 'Positive', notDetected: 'Negative',
}

type SampleCopy = { [Key in keyof typeof en]: string }

export const sampleCopy = {
  en,
  th: {
    title: 'ตัวอย่าง', detail: 'รายละเอียดตัวอย่าง', back: 'กลับรายการตัวอย่าง', count: 'จำนวนตัวอย่างที่ตรงเงื่อนไข',
    search: 'ค้นหาด้วยรหัสตัวอย่าง ชนิดสินค้า หรือจังหวัด', region: 'ภูมิภาค', province: 'จังหวัด',
    commodity: 'ชนิดสินค้า', food: 'อาหารหรืออาหารสัตว์', status: 'สถานะ', from: 'วันที่เก็บตั้งแต่', to: 'ถึงวันที่',
    sort: 'เรียงตาม', perPage: 'จำนวนแถวต่อหน้า', apply: 'ใช้ตัวกรอง', clear: 'ล้างตัวกรอง', all: 'ทั้งหมด',
    id: 'รหัสตัวอย่าง', collected: 'วันที่เก็บตัวอย่าง', tested: 'สารที่ตรวจ', positive: 'สารที่ตรวจพบ',
    previous: 'หน้าก่อนหน้า', next: 'หน้าถัดไป', page: 'หน้า', loading: 'กำลังโหลดตัวอย่าง…',
    empty: 'ยังไม่มีตัวอย่างในขอบเขตข้อมูลของคุณ', noMatches: 'ไม่พบตัวอย่างที่ตรงกับตัวกรอง',
    invalidFilters: 'ตรวจสอบตัวกรอง ช่วงวันที่ และเลขหน้า', invalidId: 'ระบุรหัสตัวอย่างหนึ่งรหัส',
    missing: 'ไม่พบตัวอย่าง', denied: 'คุณไม่มีสิทธิ์เข้าถึงตัวอย่างนี้',
    expired: 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบอีกครั้ง',
    failed: 'โหลดข้อมูลตัวอย่างไม่สำเร็จ', retry: 'ลองใหม่', requestId: 'รหัสคำขอ',
    district: 'อำเภอหรือเขต', received: 'เวลารับตัวอย่าง', screening: 'ผลคัดกรอง',
    notes: 'หมายเหตุ', results: 'ผลตรวจสารพิษจากเชื้อรา', toxin: 'สารพิษ', value: 'ความเข้มข้น', unit: 'หน่วย',
    updated: 'อัปเดตเมื่อ', noResults: 'ยังไม่มีผลตรวจที่บันทึกไว้', unspecified: 'ไม่ระบุ',
    detected: 'ผลบวก', notDetected: 'ผลลบ',
  },
} satisfies Record<Locale, SampleCopy>

export const statusCopy = {
  en: { pending: 'Pending', in_progress: 'In progress', completed: 'Completed', flagged: 'Flagged' },
  th: { pending: 'รอดำเนินการ', in_progress: 'กำลังดำเนินการ', completed: 'เสร็จแล้ว', flagged: 'ต้องตรวจสอบ' },
} satisfies Record<Locale, Record<(typeof sampleStatuses)[number], string>>

export const foodCopy = {
  en: { food: 'Food', feed: 'Animal feed' },
  th: { food: 'อาหาร', feed: 'อาหารสัตว์' },
} satisfies Record<Locale, Record<(typeof sampleFoodTypes)[number], string>>

export const sortCopy = {
  en: {
    received_at_desc: 'Newest received first', received_at_asc: 'Oldest received first',
    collection_date_desc: 'Newest collection first', collection_date_asc: 'Oldest collection first',
    sample_id_asc: 'Sample ID A–Z', sample_id_desc: 'Sample ID Z–A',
  },
  th: {
    received_at_desc: 'เวลารับล่าสุดก่อน', received_at_asc: 'เวลารับเก่าสุดก่อน',
    collection_date_desc: 'วันที่เก็บล่าสุดก่อน', collection_date_asc: 'วันที่เก็บเก่าสุดก่อน',
    sample_id_asc: 'รหัสตัวอย่าง A–Z', sample_id_desc: 'รหัสตัวอย่าง Z–A',
  },
} satisfies Record<Locale, Record<(typeof sampleSorts)[number], string>>
