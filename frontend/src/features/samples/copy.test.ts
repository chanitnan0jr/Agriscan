import { expect, it } from 'vitest'
import { foodCopy, sampleCopy, sampleFilterChips, sortCopy, statusCopy } from './copy'

it('keeps every Samples label available in both languages', () => {
  for (const dictionary of [foodCopy, sampleCopy, sortCopy, statusCopy]) {
    expect(Object.keys(dictionary.th)).toEqual(Object.keys(dictionary.en))
    for (const labels of [dictionary.en, dictionary.th]) {
      expect(Object.values(labels).every((label) => label.trim().length > 0)).toBe(true)
    }
  }
})

it('localizes enum filters while keeping free-form text and dates unchanged', () => {
  const criteria = new URLSearchParams('search=in_analysis&food_feed_type=feed&status=in_analysis&from=2026-03-02&page=2')
  expect(sampleFilterChips(criteria, 'th').map(({ field, value }) => [field, value])).toEqual([
    ['search', 'in_analysis'], ['food_feed_type', foodCopy.th.feed],
    ['status', sampleCopy.th.statInQueue], ['from', '2026-03-02'],
  ])
  expect(sampleFilterChips(new URLSearchParams(), 'en')).toEqual([])
})
