import { expect, it } from 'vitest'
import { dashboardProvinceQuery, parseDashboardCriteria } from './dashboardCriteria'

it('normalizes and allows only supported Dashboard criteria', () => {
  expect(parseDashboardCriteria(new URLSearchParams('sub_type=ข้าว+หอม&region=+Central+&from=2024-02-29&to=2024-02-29&page=2'))).toEqual({
    criteria: { region: 'Central', province: '', sub_type: 'ข้าว หอม', from: '2024-02-29', to: '2024-02-29' },
    query: 'region=Central&sub_type=%E0%B8%82%E0%B9%89%E0%B8%B2%E0%B8%A7+%E0%B8%AB%E0%B8%AD%E0%B8%A1&from=2024-02-29&to=2024-02-29',
    valid: true,
  })
  expect(parseDashboardCriteria(new URLSearchParams())).toEqual({
    criteria: { region: '', province: '', sub_type: '', from: '', to: '' }, query: '', valid: true,
  })
})

it.each([
  'province=A&province=B', 'from=2026-05-31&to=2026-05-01', 'from=2025-02-29', 'from=2026-13-01',
  'to=2026-02-31', 'from=2026-05-01T00:00:00Z', 'from=2026-05-01&to=2026-99-99', 'from=-000001-01', 'from=%2B010000-01-01',
])('bars invalid or ambiguous dates and filters: %s', (query) => {
  expect(parseDashboardCriteria(new URLSearchParams(query)).valid).toBe(false)
})

it.each(['from=2026-05-01', 'to=2026-05-31', ''])('permits partial date bounds %s', (query) => {
  expect(parseDashboardCriteria(new URLSearchParams(query)).valid).toBe(true)
})

it('uses the province-specific filter and clears the region, keeping the other criteria', () => {
  expect(dashboardProvinceQuery('region=Central&sub_type=Rice', 'Chiang Mai')).toBe('?sub_type=Rice&province=Chiang+Mai')
  expect(dashboardProvinceQuery('region=Northern&province=Chiang+Mai&from=2026-04-02', 'Chiang Mai')).toBe('?from=2026-04-02')
})
