import { expect, it } from 'vitest'
import { dashboardCopy } from './copy'
import type { DashboardSections } from './dashboardApi'
import { highestRiskCommodity, isSmallGroup, MIN_GROUP_SIZE, riskDrivers, riskLevel, riskLevels } from './riskSummary'
import fixture from './__fixtures__/response.json'

const sections = fixture.sections as DashboardSections
const en = dashboardCopy.en
const format = (value: number) => String(value)

it.each([
  [0, 'none'], [0.1, 'low'], [24.9, 'low'], [25.1, 'medium'], [50.1, 'high'], [75.1, 'critical'],
  [25, 'medium'], [49.9, 'medium'], [50, 'high'], [74.9, 'high'], [75, 'critical'], [100, 'critical'],
] as const)('maps a %s%% detection rate to the %s level', (pct, level) => {
  expect(riskLevel(pct)).toBe(level)
})

it('lists every level from none to critical and sets the minimum group size to 5', () => {
  expect(riskLevels).toEqual(['none', 'low', 'medium', 'high', 'critical'])
  expect(MIN_GROUP_SIZE).toBe(5)
  expect(isSmallGroup(4)).toBe(true)
  expect(isSmallGroup(5)).toBe(false)
})

const commodity = (name: string, sample_count: number, positive_pct: number) =>
  ({ commodity: name, sample_count, positive_count: Math.round(sample_count * positive_pct / 100), positive_pct })

it('picks the highest rate among groups of at least 5, breaking ties by size then name', () => {
  expect(highestRiskCommodity([])).toBeUndefined()
  expect(highestRiskCommodity([commodity('Tiny', 4, 100)])).toBeUndefined()
  expect(highestRiskCommodity([commodity('Tiny', 4, 100), commodity('Rice', 5, 20), commodity('Corn', 50, 10)])?.commodity).toBe('Rice')
  expect(highestRiskCommodity([commodity('Rice', 10, 30), commodity('Corn', 20, 30)])?.commodity).toBe('Corn')
  expect(highestRiskCommodity([commodity('Rice', 10, 30), commodity('Corn', 10, 30)])?.commodity).toBe('Corn')
  expect(highestRiskCommodity([commodity('Corn', 10, 30), commodity('Rice', 10, 30)])?.commodity).toBe('Corn')
  expect(highestRiskCommodity([commodity('Rice', 10, 30), commodity('Corn', 10, 31)])?.commodity).toBe('Corn')
})

it('leaves groups under 5 samples out of the highest-rate driver sentence', () => {
  const drivers = (rows: ReturnType<typeof commodity>[]) =>
    riskDrivers({ ...sections, toxins: { distribution: [] }, regional: { ...sections.regional, provinces: [] }, commodities: { distribution: rows } }, en, format)
  expect(drivers([commodity('Tiny', 4, 100), commodity('Rice', 10, 20)])).toEqual(['Rice has the highest detection rate.'])
  expect(drivers([commodity('Tiny', 4, 100)])).toEqual(['No detections in the selected data.'])
})

it('builds sentences from the most detected toxin and provinces, skipping commodities under 5 samples', () => {
  expect(riskDrivers(sections, en, format)).toEqual([
    'Aflatoxin B1 is the most frequently detected toxin.',
    '2 provinces have detections; follow-up sampling is advised.',
  ])
})

it('breaks toxin ties by rate then keeps the earlier entry, breaks commodity ties by name, and uses the singular province sentence', () => {
  const toxin = (label: string, positive_count: number, positive_pct: number) =>
    ({ toxin_code: label, label, tested_count: 10, positive_count, positive_pct })
  const one = riskDrivers({
    ...sections,
    toxins: { distribution: [toxin('A', 2, 20), toxin('B', 2, 30), toxin('C', 2, 30), toxin('D', 1, 90), toxin('E', 0, 0)] },
    commodities: { distribution: [
      { commodity: 'Rice', sample_count: 10, positive_count: 5, positive_pct: 50 },
      { commodity: 'Corn', sample_count: 10, positive_count: 5, positive_pct: 50 },
      { commodity: 'Oat', sample_count: 10, positive_count: 0, positive_pct: 0 },
    ] },
    regional: { ...sections.regional, provinces: sections.regional.provinces.slice(0, 1) },
  }, en, format)
  expect(one).toEqual([
    'B is the most frequently detected toxin.', 'Corn has the highest detection rate.',
    '1 province has detections; follow-up sampling is advised.',
  ])
})

it('says there is nothing to report when no toxin, commodity or province has a detection', () => {
  const none = riskDrivers({
    ...sections,
    toxins: { distribution: [{ toxin_code: 'A', label: 'A', tested_count: 3, positive_count: 0, positive_pct: 0 }] },
    commodities: { distribution: [] },
    regional: { ...sections.regional, provinces: [] },
  }, dashboardCopy.th, format)
  expect(none).toEqual(['ไม่พบการตรวจพบในข้อมูลที่เลือก'])
})
