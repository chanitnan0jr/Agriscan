import { expect, it } from 'vitest'
import { choiceCopy, errorCodeKeys, fillId, formCopy, regionNames } from './formCopy'

it('keeps every form label available and non-empty in both languages', () => {
  expect(Object.keys(formCopy.th)).toEqual(Object.keys(formCopy.en))
  for (const labels of [formCopy.en, formCopy.th]) expect(Object.values(labels).every((label) => label.trim().length > 0)).toBe(true)
  for (const field of ['purpose', 'sample_type', 'processing_type', 'screening_result'] as const) {
    expect(Object.keys(choiceCopy.th[field])).toEqual(Object.keys(choiceCopy.en[field]))
  }
})

it('names the six regions in both languages, Thai first with the English name in brackets', () => {
  expect(Object.keys(regionNames.th)).toEqual(Object.keys(regionNames.en))
  expect(Object.keys(regionNames.en)).toEqual(['Northern', 'Northeastern', 'Central', 'Eastern', 'Western', 'Southern'])
  for (const [region, thai] of Object.entries(regionNames.th)) expect(thai.endsWith(`(${region})`)).toBe(true)
})

it('has localized text for every server error code', () => {
  for (const key of Object.values(errorCodeKeys)) {
    expect(formCopy.en[key]).toBeTruthy()
    expect(formCopy.th[key]).toBeTruthy()
  }
})

it('localizes the region mismatch error', () => {
  expect(errorCodeKeys.REGION_MISMATCH).toBe('errRegionMismatch')
  expect(formCopy.en.errRegionMismatch).toContain('does not match')
})

it('substitutes the sample id into notices', () => {
  expect(fillId(formCopy.en.created, 'A+B')).toBe('Sample A+B was created.')
  expect(fillId(formCopy.th.deleted, 'X-1')).toBe('ลบตัวอย่าง X-1 แล้ว')
  expect(formCopy.en.toxinsHint).toContain('<LOD')
})
