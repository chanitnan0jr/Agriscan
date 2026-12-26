import type { ReactNode } from 'react'
import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { LocaleContext, type Locale } from '../../shared/i18n/locale'
function th(locale: Locale, node: ReactNode) {
  return <LocaleContext value={{ locale, setLocale: () => undefined }}>{node}</LocaleContext>
}
import { PublicWeather } from './PublicWeather'
import type { PublicSnapshot } from './snapshotApi'

const data = {
  location: { label: 'Central Region' },
  summary: { temperature_c: 29.5, relative_humidity_pct: 74, precipitation_mm_hour: 0, soil_temperature_c: null, precipitation_total_mm: 12.6 },
  points: [{ date: '2026-11-23', temperature_c: 29.1, relative_humidity_pct: null, precipitation_mm_hour: 0.2, soil_temperature_c: 26.8 }],
}
const fresh: PublicSnapshot['weather'] = { status: 'fresh', data }

it('shows the summary and daily readings; missing readings show a labelled dash, zero stays 0', () => {
  render(th('en', <PublicWeather weather={fresh} />))
  expect(screen.getByText('Location: Central Region')).toBeVisible()
  expect(screen.getByText('Precipitation (mm/h)', { selector: 'dt' }).nextElementSibling).toHaveTextContent('0')
  expect(screen.getByText('Soil temperature (°C)', { selector: 'dt' }).nextElementSibling).toHaveTextContent('—No data')
  expect(screen.getByRole('row', { name: /23\/11\/2026/ })).toHaveTextContent('23/11/2026' + '29.1' + '—No data' + '0.2' + '26.8')
  expect(screen.queryByText('Cached weather')).toBeNull()
})

it('flags cached weather and labels missing readings in Thai', () => {
  render(th('th', <PublicWeather weather={{ status: 'stale', data }} />))
  expect(screen.getByText('สภาพอากาศจากแคช')).toBeVisible()
  expect(screen.getAllByText('ไม่มีข้อมูล')).toHaveLength(2)
})

it.each([null, { status: 'unavailable', data: null } satisfies PublicSnapshot['weather']])('explains missing weather (%o)', (weather) => {
  render(th('en', <PublicWeather weather={weather} />))
  expect(screen.getByText('Weather data is not included in this snapshot.')).toBeVisible()
})
