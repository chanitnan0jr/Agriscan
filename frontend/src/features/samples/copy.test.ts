import { expect, it } from 'vitest'
import { foodCopy, sampleCopy, sampleFilterChips, sortCopy, statusCopy, unitLabel } from './copy'

it('keeps every Samples label available in both languages', () => {
  for (const dictionary of [foodCopy, sampleCopy, sortCopy, statusCopy]) {
    expect(Object.keys(dictionary.th)).toEqual(Object.keys(dictionary.en))
    for (const labels of [dictionary.en, dictionary.th]) {
      expect(Object.values(labels).every((label) => label.trim().length > 0)).toBe(true)
    }
  }
})

it('localizes enum filters while keeping free-form text and dates as dd/mm/yyyy', () => {
  const criteria = new URLSearchParams('search=in_analysis&food_feed_type=feed&status=in_analysis&from=2026-03-02&page=2')
  expect(sampleFilterChips(criteria, 'th').map(({ field, value }) => [field, value])).toEqual([
    ['search', 'in_analysis'], ['food_feed_type', foodCopy.th.feed],
    ['status', sampleCopy.th.statInQueue], ['from', '02/03/2026'],
  ])
  expect(sampleFilterChips(new URLSearchParams(), 'en')).toEqual([])
})

it('labels the recorder field and the record-results action in both languages', () => {
  expect(sampleCopy.en.recordedBy).toBe('Recorded by')
  expect(sampleCopy.th.recordedBy).toBe('ผู้บันทึก')
  expect(sampleCopy.en.recordResults).toBe('Record results')
  expect(sampleCopy.th.recordResults).toBe('บันทึกผลตรวจ')
})

it('labels the recorded-by-me filter in both languages', () => {
  expect(sampleCopy.en.recordedByMe).toBe('Recorded by me')
  expect(sampleCopy.th.recordedByMe).toBe('ที่ฉันบันทึก')
  expect(sampleFilterChips(new URLSearchParams('recorded_by=me'), 'en')).toEqual([
    { field: 'recorded_by', raw: 'me', label: 'Recorded by', value: 'Me' },
  ])
  expect(sampleFilterChips(new URLSearchParams('recorded_by=me'), 'th')).toEqual([
    { field: 'recorded_by', raw: 'me', label: 'ผู้บันทึก', value: 'ฉัน' },
  ])
})

it('maps API unit codes to display labels and falls back to the raw code', () => {
  expect(unitLabel('ug_kg')).toBe('µg/kg')
  expect(unitLabel('mg_l')).toBe('mg_l')
})

it('labels sample_type chips from choiceCopy in both languages and falls back for unknown codes', () => {
  expect(sampleCopy.en.sampleType).toBe('Sample type')
  expect(sampleCopy.th.sampleType).toBe('ประเภทตัวอย่าง')
  expect(sampleCopy.en.allSampleTypes).toBe('All sample types')
  expect(sampleCopy.th.allSampleTypes).toBe('ทุกประเภทตัวอย่าง')
  const params = new URLSearchParams('sample_type=field&sample_type=market')
  expect(sampleFilterChips(params, 'en')).toEqual([
    { field: 'sample_type', raw: 'field', label: 'Sample type', value: 'Field' },
    { field: 'sample_type', raw: 'market', label: 'Sample type', value: 'Market' },
  ])
  expect(sampleFilterChips(params, 'th')).toEqual([
    { field: 'sample_type', raw: 'field', label: 'ประเภทตัวอย่าง', value: 'แปลงเพาะปลูก' },
    { field: 'sample_type', raw: 'market', label: 'ประเภทตัวอย่าง', value: 'ตลาด' },
  ])
  expect(sampleFilterChips(new URLSearchParams('sample_type=other'), 'th')).toEqual([
    { field: 'sample_type', raw: 'other', label: 'ประเภทตัวอย่าง', value: 'other' },
  ])
})
