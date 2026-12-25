import { expect, it } from 'vitest'
import { maxImportBytes } from '../features/samples/importCopy'
import { guideSections } from '../features/guide/guideContent'
import { guideLabels } from './guideLabels'

it('takes names and limits from the pages that use them', () => {
  expect(guideLabels.en.imports.preview).toBe('Check file')
  expect(guideLabels.en.form.addSample).toBe('Add sample')
  expect(guideLabels.th.users.addUser).toBe('เพิ่มผู้ใช้')
  expect(guideLabels.en.maxImportMiB * 1024 * 1024).toBe(maxImportBytes)
})

it.each(['en', 'th'] as const)('leaves no label empty in the %s guide', (locale) => {
  const text = JSON.stringify(guideSections(locale, guideLabels[locale]))
  expect(text).not.toMatch(/undefined|“”/)
})
