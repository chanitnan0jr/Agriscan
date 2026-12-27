import { expect, it } from 'vitest'
import { weatherSeries } from './weatherSeries'

it('shares the weather series units, axes and line styles between dashboards', () => {
  expect(Object.values(weatherSeries)).toEqual([
    { key: 'temperature_c', unit: '°C', axis: 'temp', stroke: 'var(--dashboard-chart-air)', dash: '', weight: 2.5 },
    { key: 'relative_humidity_pct', unit: '%', axis: 'humidity', stroke: 'var(--dashboard-chart-humidity)', dash: '7 4', weight: 2 },
    { key: 'precipitation_mm_hour', unit: 'mm/h', axis: 'rain', stroke: 'var(--dashboard-chart-rain)', dash: '2 3', weight: 2 },
    { key: 'soil_temperature_c', unit: '°C', axis: 'temp', stroke: 'var(--dashboard-chart-soil)', dash: '', weight: 2 },
  ])
})
