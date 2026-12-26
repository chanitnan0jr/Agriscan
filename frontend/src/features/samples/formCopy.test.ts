import { expect, it } from 'vitest'
import { fillTemplate } from '../../shared/i18n/locale'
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

it('explains a failed reload of the latest version in both languages', () => {
  expect(formCopy.en.reloadFailed).toBe('Could not load the latest version. Try again.')
  expect(formCopy.th.reloadFailed).toBe('โหลดเวอร์ชันล่าสุดไม่สำเร็จ ลองอีกครั้ง')
})

it('substitutes the sample id into notices', () => {
  expect(fillId(formCopy.en.created, 'A+B')).toBe('Sample A+B was created.')
  expect(fillId(formCopy.th.deleted, 'X-1')).toBe('ลบตัวอย่าง X-1 แล้ว')
  expect(formCopy.en.toxinsHint).toContain('<LOD')
})

it('has the reworded region hint and placeholder plus bilingual toxin toolbar and save bar copy', () => {
  expect(formCopy.en.regionHint).toBe('The region is set automatically from the province.')
  expect(formCopy.th.regionHint).not.toBe(formCopy.en.regionHint)
  expect(formCopy.en.toxinPlaceholder).toBe('e.g. 0.00001')
  expect(formCopy.th.toxinPlaceholder).toBe('เช่น 0.00001')
  expect(formCopy.en.toxinSearchPlaceholder).toContain('{count}')
  expect(formCopy.th.toxinSearchPlaceholder).toContain('{count}')
  expect(formCopy.en.toxinsEnteredCount).toBe('{entered} / {total} toxins entered')
  expect(formCopy.th.toxinsEnteredCount).toContain('{entered}')
  expect(formCopy.th.toxinsEnteredCount).toContain('{total}')
  for (const key of [
    'toxinSearchLabel', 'toxinFilterLegend', 'filterAll', 'familyAflatoxin', 'familyTrichothecene', 'familyFumonisin', 'familyOchratoxin',
    'familyOther', 'filterEntered', 'toxinNoMatches', 'toxinClearFilters', 'saveBarLabel', 'lodMarker',
  ] as const) {
    expect(formCopy.en[key].trim().length).toBeGreaterThan(0)
    expect(formCopy.th[key].trim().length).toBeGreaterThan(0)
  }
})

it('fills the texts of deleting several samples in both languages, with an English singular', () => {
  for (const locale of ['en', 'th'] as const) {
    const t = formCopy[locale]
    for (const template of [t.selectedCount, t.deleteBulkTitleOne, t.deleteBulkTitleMany, t.deleteBulkBodyOne, t.deleteBulkBodyMany, t.deleteBulkDeletedOne, t.deleteBulkDeletedMany]) {
      expect(fillTemplate(template, { count: '7' })).toMatch(/^[^{]*7[^{]*$/)
    }
    expect(fillTemplate(t.selectSample, { id: 'A-1' })).toMatch(/ A-1$/)
    expect(fillTemplate(t.deleteBulkMissing, { ids: 'A-1, A-2' })).toMatch(/: A-1, A-2$/)
  }
  expect(fillTemplate(formCopy.en.deleteBulkTitleOne, { count: '1' })).toBe('Delete 1 sample?')
  expect(fillTemplate(formCopy.en.deleteBulkTitleMany, { count: '3' })).toBe('Delete 3 samples?')
  expect(fillTemplate(formCopy.en.deleteBulkBodyOne, { count: '1' })).toMatch(/^1 sample will .* along with its /)
  expect(fillTemplate(formCopy.en.deleteBulkDeletedOne, { count: '1' })).toBe('1 sample was deleted.')
  expect(formCopy.en.deleteBulkBodyMany).toMatch(/mycotoxin results and the history of steps\. This cannot be undone/)
})
