import type { Locale } from '../../shared/i18n/locale'

const en = {
  description: 'Published public aggregate of mycotoxin surveillance. Small groups are withheld for privacy.',
  dataThrough: 'Data through', generatedAt: 'Published', periodNotPublished: 'Data period not published',
  statusCurrent: 'Current', statusStale: 'Stale',
  staleNote: 'This snapshot expired on {time}. You are viewing the last published version, which may be out of date.',
  cachedNote: 'The snapshot service is unreachable, so a verified copy saved earlier is shown.',
  privacyNote: 'Groups with fewer than 5 samples are withheld to protect participants. A withheld value is shown as — and is never a zero.',
  suppressed: 'Withheld',
  suppressedGroups: 'Groups withheld (fewer than 5 samples): {count}',
  suppressedUnknown: 'Some groups may be withheld; the number is not published.',
  allSuppressed: 'Every group in this snapshot is withheld for privacy, so no figures can be shown yet.',
  signInHint: 'Researchers: sign in with the button in the header to see laboratory data and filters.',
  loading: 'Loading the public snapshot…', notConfigured: 'The public snapshot is not configured for this deployment.',
  error: 'The public snapshot could not be loaded.', retry: 'Try again',
  kpiSummary: 'Summary', totalSamples: 'Samples reported', positiveSamples: 'Positive samples',
  positivePct: 'Positive share', provincesCovered: 'Provinces covered', toxinsDetected: 'Toxins detected',
  regional: 'Regional detections', provinces: 'Provinces', regions: 'Regions',
  commodities: 'Commodities', toxins: 'Mycotoxins', heatmap: 'Region by commodity',
  heatmapNote: 'Share of positive samples per region and commodity. — means the cell is withheld or not published.',
  coContamination: 'Co-contamination', weather: 'Environmental conditions',
  region: 'Region', province: 'Province', commodity: 'Commodity', toxin: 'Toxin',
  samples: 'Samples', tested: 'Tested', positive: 'Positive', rate: 'Positive share',
  dominantToxin: 'Dominant toxin', dominantCommodity: 'Main commodity',
  noData: 'No published data in this section.',
  avgToxins: 'Average toxins per sample', twoPlus: 'Two or more toxins', threePlus: 'Three or more toxins',
  commonPair: 'Most common pair', toxinsPerSample: 'Samples by number of toxins',
  oneToxin: '1 toxin', twoToxins: '2 toxins', threeToxins: '3 toxins', fourPlusToxins: '4 or more toxins',
  combinations: 'Detected combinations', combination: 'Combination', share: 'Share of samples',
  location: 'Location', temperature: 'Air temperature (°C)', humidity: 'Humidity (%)',
  rain: 'Precipitation (mm/h)', soil: 'Soil temperature (°C)', rainTotal: 'Total precipitation (mm)',
  daily: 'Daily readings', date: 'Date', weatherCached: 'Cached weather',
  weatherUnavailable: 'Weather data is not included in this snapshot.',
}

export const publicCopy = {
  en,
  th: {
    description: 'ข้อมูลเฝ้าระวังสารพิษจากเชื้อราในภาพรวมที่เผยแพร่สู่สาธารณะ กลุ่มขนาดเล็กจะถูกปกปิดเพื่อความเป็นส่วนตัว',
    dataThrough: 'ข้อมูลถึง', generatedAt: 'เผยแพร่เมื่อ', periodNotPublished: 'ไม่ได้เผยแพร่ช่วงเวลาของข้อมูล',
    statusCurrent: 'เป็นปัจจุบัน', statusStale: 'ล้าสมัย',
    staleNote: 'ข้อมูลชุดนี้หมดอายุเมื่อ {time} กำลังแสดงเวอร์ชันล่าสุดที่เผยแพร่ ซึ่งอาจไม่เป็นปัจจุบัน',
    cachedNote: 'เชื่อมต่อบริการข้อมูลไม่ได้ จึงแสดงสำเนาที่ตรวจสอบแล้วซึ่งบันทึกไว้ก่อนหน้า',
    privacyNote: 'กลุ่มที่มีตัวอย่างน้อยกว่า 5 ตัวอย่างจะถูกปกปิดเพื่อคุ้มครองผู้เข้าร่วม ค่าที่ปกปิดแสดงเป็น — และไม่ใช่ศูนย์',
    suppressed: 'ปกปิด',
    suppressedGroups: 'กลุ่มที่ปกปิด (ตัวอย่างน้อยกว่า 5): {count}',
    suppressedUnknown: 'อาจมีบางกลุ่มถูกปกปิด แต่ไม่ได้เผยแพร่จำนวน',
    allSuppressed: 'ทุกกลุ่มในรอบข้อมูลนี้ถูกปกปิดเพื่อความเป็นส่วนตัว จึงยังไม่มีตัวเลขให้แสดง',
    signInHint: 'นักวิจัย: เข้าสู่ระบบด้วยปุ่มที่ส่วนหัวเพื่อดูข้อมูลห้องปฏิบัติการและตัวกรอง',
    loading: 'กำลังโหลดข้อมูลสาธารณะ…', notConfigured: 'ระบบนี้ยังไม่ได้ตั้งค่าข้อมูลสาธารณะ',
    error: 'ไม่สามารถโหลดข้อมูลสาธารณะได้', retry: 'ลองอีกครั้ง',
    kpiSummary: 'สรุปภาพรวม', totalSamples: 'ตัวอย่างที่รายงาน', positiveSamples: 'ตัวอย่างที่ตรวจพบ',
    positivePct: 'สัดส่วนที่ตรวจพบ', provincesCovered: 'จังหวัดที่ครอบคลุม', toxinsDetected: 'สารพิษที่ตรวจพบ',
    regional: 'การตรวจพบรายพื้นที่', provinces: 'จังหวัด', regions: 'ภูมิภาค',
    commodities: 'สินค้าเกษตร', toxins: 'สารพิษจากเชื้อรา', heatmap: 'ภูมิภาคตามสินค้า',
    heatmapNote: 'สัดส่วนตัวอย่างที่ตรวจพบแยกตามภูมิภาคและสินค้า — หมายถึงช่องนั้นถูกปกปิดหรือไม่ได้เผยแพร่',
    coContamination: 'การปนเปื้อนร่วม', weather: 'สภาพแวดล้อม',
    region: 'ภูมิภาค', province: 'จังหวัด', commodity: 'สินค้า', toxin: 'สารพิษ',
    samples: 'ตัวอย่าง', tested: 'ตรวจ', positive: 'ตรวจพบ', rate: 'สัดส่วนที่ตรวจพบ',
    dominantToxin: 'สารพิษเด่น', dominantCommodity: 'สินค้าหลัก',
    noData: 'ไม่มีข้อมูลที่เผยแพร่ในส่วนนี้',
    avgToxins: 'จำนวนสารพิษเฉลี่ยต่อตัวอย่าง', twoPlus: 'ตั้งแต่สองสารขึ้นไป', threePlus: 'ตั้งแต่สามสารขึ้นไป',
    commonPair: 'คู่ที่พบบ่อยที่สุด', toxinsPerSample: 'ตัวอย่างแยกตามจำนวนสารพิษ',
    oneToxin: '1 สาร', twoToxins: '2 สาร', threeToxins: '3 สาร', fourPlusToxins: '4 สารขึ้นไป',
    combinations: 'การรวมกลุ่มที่ตรวจพบ', combination: 'กลุ่มสาร', share: 'สัดส่วนตัวอย่าง',
    location: 'สถานที่', temperature: 'อุณหภูมิอากาศ (°C)', humidity: 'ความชื้น (%)',
    rain: 'ปริมาณฝน (มม./ชม.)', soil: 'อุณหภูมิพื้นผิว (°C)', rainTotal: 'ปริมาณฝนรวม (มม.)',
    daily: 'ค่ารายวัน', date: 'วันที่', weatherCached: 'สภาพอากาศจากแคช',
    weatherUnavailable: 'ข้อมูลชุดนี้ไม่มีข้อมูลสภาพอากาศ',
  },
} satisfies Record<Locale, Record<keyof typeof en, string>>

export function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match)
}

export function formatCount(locale: Locale, value: number | null): string | null {
  return value === null ? null : new Intl.NumberFormat(locale).format(value)
}

export function formatPercent(locale: Locale, value: number | null): string | null {
  return value === null ? null : new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(value) + '%'
}

export function formatDecimal(locale: Locale, value: number | null): string | null {
  return value === null ? null : new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(value)
}

export function formatDateTime(locale: Locale, iso: string): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Bangkok' }).format(new Date(iso))
}
