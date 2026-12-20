import { expect, it } from 'vitest'
import { choiceCopy, errorCodeKeys, fillId, formCopy } from './formCopy'

it('keeps every form label available and non-empty in both languages', () => {
  expect(Object.keys(formCopy.th)).toEqual(Object.keys(formCopy.en))
  for (const labels of [formCopy.en, formCopy.th]) expect(Object.values(labels).every((label) => label.trim().length > 0)).toBe(true)
  for (const field of ['purpose', 'sample_type', 'processing_type', 'screening_result'] as const) {
    expect(Object.keys(choiceCopy.th[field])).toEqual(Object.keys(choiceCopy.en[field]))
  }
})

it('has localized text for every server error code', () => {
  for (const key of Object.values(errorCodeKeys)) {
    expect(formCopy.en[key]).toBeTruthy()
    expect(formCopy.th[key]).toBeTruthy()
  }
})

it('substitutes the sample id into notices', () => {
  expect(fillId(formCopy.en.created, 'A+B')).toBe('Sample A+B was created.')
  expect(fillId(formCopy.th.deleted, 'X-1')).toBe('ลบตัวอย่าง X-1 แล้ว')
  expect(formCopy.en.toxinsHint).toContain('<LOD')
})
