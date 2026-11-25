import { expect, it } from 'vitest'
import { foodCopy, sampleCopy, sortCopy, statusCopy } from './copy'

it('keeps every Samples label available in both languages', () => {
  for (const dictionary of [foodCopy, sampleCopy, sortCopy, statusCopy]) {
    expect(Object.keys(dictionary.th)).toEqual(Object.keys(dictionary.en))
    for (const labels of [dictionary.en, dictionary.th]) {
      expect(Object.values(labels).every((label) => label.trim().length > 0)).toBe(true)
    }
  }
})
