import { expect, it } from 'vitest'
import { dashboardProvinceQuery, hasCriteria, parseDashboardCriteria } from './dashboardCriteria'

it('normalizes and allows only supported Dashboard criteria', () => {
  expect(parseDashboardCriteria(new URLSearchParams('sub_type=ข้าว+หอม&region=+Central+&from=2024-02-29&to=2024-02-29&page=2'))).toEqual({
    criteria: { region: ['Central'], province: [], sub_type: ['ข้าว หอม'], from: '2024-02-29', to: '2024-02-29' },
    query: 'region=Central&sub_type=%E0%B8%82%E0%B9%89%E0%B8%B2%E0%B8%A7+%E0%B8%AB%E0%B8%AD%E0%B8%A1&from=2024-02-29&to=2024-02-29',
    valid: true,
  })
  expect(parseDashboardCriteria(new URLSearchParams())).toEqual({
    criteria: { region: [], province: [], sub_type: [], from: '', to: '' }, query: '', valid: true,
  })
})

it('parses repeated values, trimming, dropping blanks and duplicates, and serializes them sorted as repeated params', () => {
  const parsed = parseDashboardCriteria(new URLSearchParams('region=Northern&region=+Central&region=&region=Northern&province=%20&sub_type=Rice&sub_type=Maize'))
  expect(parsed.criteria).toEqual({ region: ['Central', 'Northern'], province: [], sub_type: ['Maize', 'Rice'], from: '', to: '' })
  expect(parsed.query).toBe('region=Central&region=Northern&sub_type=Maize&sub_type=Rice')
  expect(parsed.valid).toBe(true)
  expect(parseDashboardCriteria(new URLSearchParams(parsed.query)).query).toBe(parsed.query)
})

it.each([
  'from=2026-05-01&from=2026-05-02', 'from=2026-05-31&to=2026-05-01', 'from=2025-02-29', 'from=2026-13-01',
  'to=2026-02-31', 'from=2026-05-01T00:00:00Z', 'from=2026-05-01&to=2026-99-99', 'from=-000001-01', 'from=%2B010000-01-01',
])('bars invalid or ambiguous dates: %s', (query) => {
  expect(parseDashboardCriteria(new URLSearchParams(query)).valid).toBe(false)
})

it.each(['from=2026-05-01', 'to=2026-05-31', '', 'province=A&province=B'])('permits partial date bounds and repeated filters %s', (query) => {
  expect(parseDashboardCriteria(new URLSearchParams(query)).valid).toBe(true)
})

it('reports whether any criterion is applied', () => {
  const empty = parseDashboardCriteria(new URLSearchParams()).criteria
  expect(hasCriteria(empty)).toBe(false)
  for (const query of ['region=A', 'province=A', 'sub_type=A', 'from=2026-01-01', 'to=2026-01-01']) {
    expect(hasCriteria(parseDashboardCriteria(new URLSearchParams(query)).criteria)).toBe(true)
  }
})

it('toggles a province in the list and keeps Region and the other criteria', () => {
  expect(dashboardProvinceQuery('region=Central&sub_type=Rice', 'Chiang Mai')).toBe('?region=Central&province=Chiang+Mai&sub_type=Rice')
  expect(dashboardProvinceQuery('region=Central&province=Nan&sub_type=Rice', 'Chiang Mai'))
    .toBe('?region=Central&province=Chiang+Mai&province=Nan&sub_type=Rice')
  expect(dashboardProvinceQuery('region=Northern&province=Chiang+Mai&province=Nan&from=2026-04-02', 'Chiang Mai'))
    .toBe('?region=Northern&province=Nan&from=2026-04-02')
  expect(dashboardProvinceQuery('province=Nan', 'Nan')).toBe('?')
})
