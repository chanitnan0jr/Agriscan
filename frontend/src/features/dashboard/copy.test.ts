import { expect, it } from 'vitest'
import { dashboardCopy } from './copy'

it('provides matching localized labels for dashboard navigation, analytics and weather', () => {
  expect(Object.keys(dashboardCopy.th)).toEqual(Object.keys(dashboardCopy.en))
  expect(Object.values(dashboardCopy.th).every((label) => label.trim().length > 0)).toBe(true)
  expect(dashboardCopy.th.title).toBe('แดชบอร์ดเฝ้าระวัง')
})
