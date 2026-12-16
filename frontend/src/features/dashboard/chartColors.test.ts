import { expect, it } from 'vitest'
import { chartVar, countLevel, heatLegend, heatLevel, rateLevel } from './chartColors'

it('builds a CSS variable reference for a chart scale level', () => {
  expect(chartVar('rate-3')).toBe('var(--dashboard-chart-rate-3)')
})

it.each([[0, 1], [24.9, 1], [25, 2], [49.9, 2], [50, 3], [74.9, 3], [75, 4], [100, 4]] as const)(
  'puts a %s%% detection rate in rate level %s', (pct, level) => expect(rateLevel(pct)).toBe(level),
)

it.each([[1, 10, 1], [2, 10, 1], [3, 10, 2], [5, 10, 3], [7, 10, 4], [8, 10, 4], [9, 10, 5], [10, 10, 5]] as const)(
  'scales %s of %s positives to count level %s', (count, max, level) => expect(countLevel(count, max)).toBe(level),
)

it.each([[15, 0], [16, 1], [30, 1], [31, 2], [50, 2], [51, 3], [75, 3], [76, 4]] as const)(
  'puts %s%% in heat level %s with exclusive lower bounds', (pct, level) => expect(heatLevel(pct)).toBe(level),
)

it('maps each legend step to its own heat level', () => {
  expect(heatLegend.map(heatLevel)).toEqual([0, 1, 2, 3, 4])
})
