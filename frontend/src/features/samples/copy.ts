import { formatDate } from '../../shared/i18n/date'
import type { Locale } from '../../shared/i18n/locale'
import { sampleFilterFields, type sampleFoodTypes, type SampleSort, type sampleStatuses } from './sampleCriteria'

const en = {
  title: 'Samples', detail: 'Sample details', keyInfo: 'Key information', back: 'Back to samples',
  subtitle: 'Manage and monitor agricultural laboratory samples.',
  count: 'Matching samples', showing: 'Showing', scopeOwn: 'My samples', scopeAll: 'All lab samples',
  filtersHeading: 'Sample filters', activeFilters: 'Active filters', removeFilter: 'Remove filter', resetFilters: 'Reset all filters',
  statInQueue: 'In analysis', allSamples: 'All samples',
  dateRange: 'Date range', searchPlaceholder: 'Search samples…', clear: 'Clear filters',
  customize: 'Customize view', columnSearch: 'Search columns', resetColumns: 'Restore defaults', columns: 'Show in table', noColumns: 'No columns match your search.',
  perPage: 'Rows per page', rangeOf: 'of', actions: 'Actions', viewDetails: 'View details', close: 'Close',
  export: 'Export', exporting: 'Exporting…', exportFailed: 'Could not export the samples.',
  exportTitle: 'Export samples', exportOptions: 'Export options', importData: 'Import Data',
  exportScope: 'Records to export', exportAll: 'All records in my scope', exportFiltered: 'Records matching the current filters',
  exportThisSample: 'Export this sample', exportCurrentSort: 'All records in the current sort order',
  exportFormat: 'File format', exportCsv: 'Export as CSV', exportXlsx: 'Export as Excel (XLSX)',
  exportInvalidFilters: 'The export filters are invalid. Open export options again with valid filters.',
  exportXlsxLimit: 'Excel export could not start. Try CSV or narrow the filters.',
  exportIntro: 'Download sample records as a file. Values below the limit of detection are written as "<LOD".',
  exportAllOwn: 'Every sample recorded by you.', exportAllLab: 'Every sample in the laboratory.',
  exportFilteredNote: 'Only the rows shown on the Samples page, across all pages.',
  exportNoFilters: 'No filters are set. Apply filters on the Samples page to export a subset.',
  exportSummary: 'Summary', exportSelection: 'Selection', exportRecordCount: 'Records to export', exportCountUnknown: 'Count unavailable',
  exportRecords: 'records', exportEmpty: 'Nothing to export with this selection.',
  exportCsvName: 'CSV', exportCsvNote: 'Plain text with a UTF-8 BOM. Opens in any spreadsheet or script.',
  exportXlsxName: 'Excel (.xlsx)', exportXlsxNote: 'A spreadsheet with a header row. Best for smaller selections.',
  exportMenuHint: 'Uses the current filters.', exportSelected: 'Selected sample',
  search: 'Search by sample ID, commodity, or province', searchChip: 'Search', region: 'Region', province: 'Province',
  commodity: 'Commodity', food: 'Food or feed', status: 'Status', from: 'Start date', openCalendar: 'Open calendar', to: 'End date', variety: 'Variety',
  allRegions: 'All regions', allProvinces: 'All provinces', allVarieties: 'All varieties', allFood: 'All food / feed',
  sort: 'Sort by',
  updating: 'Updating samples…', loadingLocations: 'Loading locations…', locationsFailed: 'Could not load locations.',
  retryLocations: 'Retry loading locations', provinceCleared: 'The selected province was cleared for this region.',
  invalidDates: 'Enter a valid collection date range.',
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
  foodFeed: 'Food / Feed', risk: 'Risk', samplesUnit: 'samples',
  riskPositive: 'Positive', riskNotDetected: 'Not detected', riskNoResults: 'No results',
  kpiTotal: 'Total samples', kpiTotalCaption: 'Matching current filters', kpiTotalBadge: 'Total',
  kpiCompletedCaption: '{p}% of total', kpiCompletedBadge: 'Completed',
  kpiQueueCaption: '{p}% in processing queue', kpiQueueBadge: 'In queue',
  kpiFlaggedCaption: '{p}% need action', kpiFlaggedBadge: 'Action required',
  kpiSummary: 'Sample status summary',
}

type SampleCopy = { [Key in keyof typeof en]: string }

export const sampleCopy = {
  en,
  th: {
    title: 'ตัวอย่าง', detail: 'รายละเอียดตัวอย่าง', keyInfo: 'ข้อมูลสำคัญ', back: 'กลับรายการตัวอย่าง',
    subtitle: 'จัดการและติดตามตัวอย่างทางการเกษตรในห้องปฏิบัติการ',
    count: 'จำนวนตัวอย่างที่ตรงเงื่อนไข', showing: 'แสดง', scopeOwn: 'ตัวอย่างของฉัน', scopeAll: 'ตัวอย่างทั้งห้องปฏิบัติการ',
    filtersHeading: 'ตัวกรองตัวอย่าง', activeFilters: 'ตัวกรองที่ใช้งาน', removeFilter: 'ลบตัวกรอง', resetFilters: 'รีเซ็ตตัวกรองทั้งหมด',
    statInQueue: 'กำลังดำเนินการ', allSamples: 'ตัวอย่างทั้งหมด',
    dateRange: 'ช่วงวันที่', searchPlaceholder: 'ค้นหาตัวอย่าง…', clear: 'ล้างตัวกรอง',
    customize: 'ปรับมุมมอง', columnSearch: 'ค้นหาคอลัมน์', resetColumns: 'คืนค่าเริ่มต้น', columns: 'แสดงในตาราง', noColumns: 'ไม่พบคอลัมน์ที่ตรงกับคำค้น',
    perPage: 'จำนวนแถวต่อหน้า', rangeOf: 'จาก', actions: 'การทำงาน', viewDetails: 'ดูรายละเอียด', close: 'ปิด',
    export: 'ส่งออก', exporting: 'กำลังส่งออก…', exportFailed: 'ส่งออกข้อมูลตัวอย่างไม่สำเร็จ',
    exportTitle: 'ส่งออกตัวอย่าง', exportOptions: 'ตัวเลือกการส่งออก', importData: 'นำเข้าข้อมูล',
    exportScope: 'ข้อมูลที่จะส่งออก', exportAll: 'ข้อมูลทั้งหมดในขอบเขตของฉัน', exportFiltered: 'ข้อมูลที่ตรงกับตัวกรองปัจจุบัน',
    exportThisSample: 'ส่งออกตัวอย่างนี้', exportCurrentSort: 'ข้อมูลทั้งหมดตามลำดับที่เลือก',
    exportFormat: 'รูปแบบไฟล์', exportCsv: 'ส่งออกเป็น CSV', exportXlsx: 'ส่งออกเป็น Excel (XLSX)',
    exportInvalidFilters: 'ตัวกรองสำหรับส่งออกไม่ถูกต้อง กรุณาเปิดตัวเลือกการส่งออกอีกครั้งด้วยตัวกรองที่ถูกต้อง',
    exportXlsxLimit: 'เริ่มส่งออกไฟล์ Excel ไม่สำเร็จ ลองใช้ CSV หรือกรองข้อมูลให้แคบลง',
    exportIntro: 'ดาวน์โหลดข้อมูลตัวอย่างเป็นไฟล์ ค่าที่ต่ำกว่าขีดจำกัดการตรวจวัดจะเขียนเป็น "<LOD"',
    exportAllOwn: 'ตัวอย่างทั้งหมดที่คุณบันทึก', exportAllLab: 'ตัวอย่างทั้งหมดของห้องปฏิบัติการ',
    exportFilteredNote: 'เฉพาะแถวที่แสดงในหน้ารายการตัวอย่าง ครอบคลุมทุกหน้า',
    exportNoFilters: 'ยังไม่ได้ตั้งตัวกรอง ตั้งตัวกรองในหน้ารายการตัวอย่างเพื่อส่งออกบางส่วน',
    exportSummary: 'สรุป', exportSelection: 'ตัวเลือก', exportRecordCount: 'จำนวนที่จะส่งออก', exportCountUnknown: 'ไม่สามารถนับจำนวนได้',
    exportRecords: 'รายการ', exportEmpty: 'ไม่มีข้อมูลให้ส่งออกตามตัวเลือกนี้',
    exportCsvName: 'CSV', exportCsvNote: 'ไฟล์ข้อความ UTF-8 BOM เปิดได้ในโปรแกรมสเปรดชีตหรือสคริปต์ทั่วไป',
    exportXlsxName: 'Excel (.xlsx)', exportXlsxNote: 'ไฟล์สเปรดชีตพร้อมหัวตาราง เหมาะกับข้อมูลจำนวนไม่มาก',
    exportMenuHint: 'ใช้ตัวกรองปัจจุบัน', exportSelected: 'ตัวอย่างที่เลือก',
    search: 'ค้นหาด้วยรหัสตัวอย่าง ชนิดสินค้า หรือจังหวัด', searchChip: 'คำค้น', region: 'ภูมิภาค', province: 'จังหวัด',
    commodity: 'ชนิดสินค้า', food: 'อาหารหรืออาหารสัตว์', status: 'สถานะ', from: 'วันที่เริ่ม', openCalendar: 'เปิดปฏิทิน', to: 'วันที่สิ้นสุด', variety: 'พันธุ์/ชนิดย่อย',
    allRegions: 'ทุกภูมิภาค', allProvinces: 'ทุกจังหวัด', allVarieties: 'ทุกพันธุ์', allFood: 'อาหารและอาหารสัตว์ทั้งหมด',
    sort: 'เรียงตาม',
    updating: 'กำลังอัปเดตรายการตัวอย่าง…', loadingLocations: 'กำลังโหลดพื้นที่…', locationsFailed: 'โหลดข้อมูลพื้นที่ไม่สำเร็จ',
    retryLocations: 'ลองโหลดพื้นที่อีกครั้ง', provinceCleared: 'ล้างจังหวัดที่เลือกแล้ว เนื่องจากไม่อยู่ในภูมิภาคนี้',
    invalidDates: 'กรอกช่วงวันที่เก็บตัวอย่างให้ถูกต้อง',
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
    foodFeed: 'อาหาร / อาหารสัตว์', risk: 'ความเสี่ยง', samplesUnit: 'ตัวอย่าง',
    riskPositive: 'พบสารพิษ', riskNotDetected: 'ไม่พบ', riskNoResults: 'ยังไม่มีผล',
    kpiTotal: 'ตัวอย่างทั้งหมด', kpiTotalCaption: 'ตามตัวกรองปัจจุบัน', kpiTotalBadge: 'ทั้งหมด',
    kpiCompletedCaption: '{p}% ของทั้งหมด', kpiCompletedBadge: 'เสร็จแล้ว',
    kpiQueueCaption: '{p}% อยู่ในคิว', kpiQueueBadge: 'ในคิว',
    kpiFlaggedCaption: '{p}% ต้องดำเนินการ', kpiFlaggedBadge: 'ต้องดำเนินการ',
    kpiSummary: 'สรุปสถานะตัวอย่าง',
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

export type SampleFilterField = (typeof sampleFilterFields)[number]

const filterLabels = {
  search: 'searchChip', region: 'region', province: 'province', sub_type: 'variety',
  food_feed_type: 'food', status: 'status', from: 'from', to: 'to',
} as const satisfies Record<SampleFilterField, keyof SampleCopy>

export function sampleFilterChips(criteria: URLSearchParams, locale: Locale) {
  const t = sampleCopy[locale]
  const statuses: Readonly<Record<string, string>> = { ...statusCopy[locale], in_analysis: t.statInQueue }
  const foods: Readonly<Record<string, string>> = foodCopy[locale]
  const chips: { field: SampleFilterField; label: string; value: string }[] = []
  for (const field of sampleFilterFields) {
    const raw = criteria.get(field)
    if (!raw) continue
    let value = raw
    if (field === 'status') value = statuses[raw] ?? raw
    if (field === 'food_feed_type') value = foods[raw] ?? raw
    if (field === 'from' || field === 'to') value = formatDate(raw)
    chips.push({ field, label: t[filterLabels[field]], value })
  }
  return chips
}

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
} satisfies Record<Locale, Record<SampleSort, string>>

/** API unit code -> display label; unknown codes fall back to the raw code. */
const unitLabels: Readonly<Record<string, string>> = { ug_kg: 'µg/kg' }

export function unitLabel(code: string): string {
  return unitLabels[code] ?? code
}
