import { expect, it } from 'vitest'
import { formatCount, formatDecimal, formatPercent, publicCopy } from './publicCopy'

it('pins the exact English copy shown to visitors', () => {
  expect(publicCopy.en).toEqual({
    description: 'Published public aggregate of mycotoxin surveillance.',
    dataThrough: 'Data through', generatedAt: 'Published', periodNotPublished: 'Data period not published',
    statusCurrent: 'Current', statusStale: 'Stale',
    staleNote: 'This snapshot expired on {time}. You are viewing the last published version, which may be out of date.',
    cachedNote: 'The snapshot service is unreachable, so a verified copy saved earlier is shown.',
    groupNote: 'Every group is shown, whatever its size. A rate from only a few samples says little: check the number of samples.',
    noValue: 'No data',
    signInHint: 'Sign in with a laboratory account to see laboratory data and filters.',
    loading: 'Loading the public snapshot…', notConfigured: 'The public snapshot is not configured for this deployment.',
    error: 'The public snapshot could not be loaded.', retry: 'Try again',
    totalSamples: 'Samples reported', positiveSamples: 'Positive samples',
    positivePct: 'Positive share', provincesCovered: 'Provinces covered', toxinsDetected: 'Toxins detected',
    regional: 'Regional detections', provinces: 'Provinces', regions: 'Regions',
    mapTitle: 'Thailand detection map', mapTable: 'The provinces table below has the same numbers.',
    mapSmallGroup: 'Fewer than 5 samples (n<5)',
    commodities: 'Commodities', toxins: 'Mycotoxins', heatmap: 'Region by commodity',
    heatmapNote: 'Share of positive samples per region and commodity; n is the number of samples. — means the cell has no samples.',
    coContamination: 'Co-contamination', weather: 'Environmental conditions',
    region: 'Region', province: 'Province', commodity: 'Commodity', toxin: 'Toxin',
    samples: 'Samples', tested: 'Tested', positive: 'Positive', rate: 'Positive share',
    showAll: 'Show all {count} · {section}', showTop: 'Show {limit} of {count} · {section}',
    dominantToxin: 'Dominant toxin',
    noData: 'No published data in this section.',
    avgToxins: 'Average toxins per sample', twoPlus: 'Two or more toxins', threePlus: 'Three or more toxins',
    commonPair: 'Most common pair', toxinsPerSample: 'Samples by number of toxins',
    oneToxin: '1 toxin', twoToxins: '2 toxins', threeToxins: '3 toxins', fourPlusToxins: '4 or more toxins',
    combinations: 'Detected combinations', combination: 'Combination', share: 'Share of samples',
    location: 'Location', temperature: 'Air temperature (°C)', humidity: 'Humidity (%)',
    rain: 'Precipitation (mm/h)', soil: 'Soil temperature (°C)', rainTotal: 'Total precipitation (mm)',
    daily: 'Daily readings', date: 'Date', weatherCached: 'Cached weather',
    weatherLoading: 'Loading weather charts…',
    weatherChartUnavailable: 'Weather charts couldn’t load, but you can still view the daily readings below.',
    weatherUnavailable: 'Weather data is not included in this snapshot.',
  })
})

it('pins the exact Thai copy shown to visitors', () => {
  expect(publicCopy.th).toEqual({
    description: 'ข้อมูลเฝ้าระวังสารพิษจากเชื้อราในภาพรวมที่เผยแพร่สู่สาธารณะ',
    dataThrough: 'ข้อมูลถึง', generatedAt: 'เผยแพร่เมื่อ', periodNotPublished: 'ไม่ได้เผยแพร่ช่วงเวลาของข้อมูล',
    statusCurrent: 'เป็นปัจจุบัน', statusStale: 'ล้าสมัย',
    staleNote: 'ข้อมูลชุดนี้หมดอายุเมื่อ {time} กำลังแสดงเวอร์ชันล่าสุดที่เผยแพร่ ซึ่งอาจไม่เป็นปัจจุบัน',
    cachedNote: 'เชื่อมต่อบริการข้อมูลไม่ได้ จึงแสดงสำเนาที่ตรวจสอบแล้วซึ่งบันทึกไว้ก่อนหน้า',
    groupNote: 'แสดงทุกกลุ่มไม่ว่ามีกี่ตัวอย่าง สัดส่วนจากตัวอย่างเพียงไม่กี่รายการบอกอะไรได้น้อย ควรดูจำนวนตัวอย่างประกอบ',
    noValue: 'ไม่มีข้อมูล',
    signInHint: 'เข้าสู่ระบบด้วยบัญชีห้องปฏิบัติการเพื่อดูข้อมูลและตัวกรอง',
    loading: 'กำลังโหลดข้อมูลสาธารณะ…', notConfigured: 'ระบบนี้ยังไม่ได้ตั้งค่าข้อมูลสาธารณะ',
    error: 'ไม่สามารถโหลดข้อมูลสาธารณะได้', retry: 'ลองอีกครั้ง',
    totalSamples: 'ตัวอย่างที่รายงาน', positiveSamples: 'ตัวอย่างที่ตรวจพบ',
    positivePct: 'สัดส่วนที่ตรวจพบ', provincesCovered: 'จังหวัดที่ครอบคลุม', toxinsDetected: 'สารพิษที่ตรวจพบ',
    regional: 'การตรวจพบรายพื้นที่', provinces: 'จังหวัด', regions: 'ภูมิภาค',
    mapTitle: 'แผนที่การตรวจพบในประเทศไทย', mapTable: 'ตารางรายจังหวัดด้านล่างแสดงตัวเลขเดียวกัน',
    mapSmallGroup: 'น้อยกว่า 5 ตัวอย่าง (n<5)',
    commodities: 'สินค้าเกษตร', toxins: 'สารพิษจากเชื้อรา', heatmap: 'ภูมิภาคตามสินค้า',
    heatmapNote: 'สัดส่วนตัวอย่างที่ตรวจพบแยกตามภูมิภาคและสินค้า n คือจำนวนตัวอย่าง — หมายถึงช่องนั้นไม่มีตัวอย่าง',
    coContamination: 'การปนเปื้อนร่วม', weather: 'สภาพแวดล้อม',
    region: 'ภูมิภาค', province: 'จังหวัด', commodity: 'สินค้า', toxin: 'สารพิษ',
    samples: 'ตัวอย่าง', tested: 'ตรวจ', positive: 'ตรวจพบ', rate: 'สัดส่วนที่ตรวจพบ',
    showAll: 'แสดงทั้งหมด {count} · {section}', showTop: 'แสดง {limit} จาก {count} · {section}',
    dominantToxin: 'สารพิษเด่น',
    noData: 'ไม่มีข้อมูลที่เผยแพร่ในส่วนนี้',
    avgToxins: 'จำนวนสารพิษเฉลี่ยต่อตัวอย่าง', twoPlus: 'ตั้งแต่สองสารขึ้นไป', threePlus: 'ตั้งแต่สามสารขึ้นไป',
    commonPair: 'คู่ที่พบบ่อยที่สุด', toxinsPerSample: 'ตัวอย่างแยกตามจำนวนสารพิษ',
    oneToxin: '1 สาร', twoToxins: '2 สาร', threeToxins: '3 สาร', fourPlusToxins: '4 สารขึ้นไป',
    combinations: 'การรวมกลุ่มที่ตรวจพบ', combination: 'กลุ่มสาร', share: 'สัดส่วนตัวอย่าง',
    location: 'สถานที่', temperature: 'อุณหภูมิอากาศ (°C)', humidity: 'ความชื้น (%)',
    rain: 'ปริมาณฝน (มม./ชม.)', soil: 'อุณหภูมิพื้นผิว (°C)', rainTotal: 'ปริมาณฝนรวม (มม.)',
    daily: 'ค่ารายวัน', date: 'วันที่', weatherCached: 'สภาพอากาศจากแคช',
    weatherLoading: 'กำลังโหลดกราฟสภาพอากาศ…',
    weatherChartUnavailable: 'โหลดกราฟสภาพอากาศไม่ได้ ดูค่ารายวันด้านล่าง',
    weatherUnavailable: 'ข้อมูลชุดนี้ไม่มีข้อมูลสภาพอากาศ',
  })
})

it('formats numbers per locale and keeps a missing reading as null (never zero)', () => {
  expect(formatCount('en', 1234)).toBe('1,234')
  expect(formatCount('en', 0)).toBe('0')
  expect(formatPercent('en', 42.94)).toBe('42.9%')
  expect(formatDecimal('en', 29.55)).toBe('29.6')
  expect(formatDecimal('en', null)).toBeNull()
})
