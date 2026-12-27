import type { ReactNode } from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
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

it('shows the summary and lets visitors open the closed daily readings; missing readings show a labelled dash, zero stays 0', async () => {
  const user = userEvent.setup()
  render(th('en', <PublicWeather weather={fresh} />))
  expect(screen.getByRole('status')).toHaveTextContent('Loading weather charts…')
  expect(screen.getByText('Location: Central Region')).toBeVisible()
  expect(screen.getByText('Precipitation (mm/h)', { selector: 'dt' }).nextElementSibling).toHaveTextContent('0')
  expect(screen.getByText('Soil temperature (°C)', { selector: 'dt' }).nextElementSibling).toHaveTextContent('—No data')
  const summary = screen.getByText('Daily readings', { selector: 'summary' })
  const details = summary.closest('details')
  expect(details).toBeInTheDocument()
  expect(details).not.toHaveAttribute('open')
  await user.click(summary)
  expect(details).toHaveAttribute('open')
  expect(screen.getByRole('row', { name: /23\/11\/2026/ })).toHaveTextContent('23/11/2026' + '29.1' + '—No data' + '0.2' + '26.8')
  expect(screen.queryByText('Cached weather')).toBeNull()
  await user.click(summary)
  expect(details).not.toHaveAttribute('open')
})

it('flags cached weather and labels missing readings in Thai', () => {
  render(th('th', <PublicWeather weather={{ status: 'stale', data }} />))
  expect(screen.getByText('สภาพอากาศจากแคช')).toBeVisible()
  expect(screen.getAllByText('ไม่มีข้อมูล')).toHaveLength(2)
})

it.each([null, { status: 'unavailable', data: null } satisfies PublicSnapshot['weather']])('explains missing weather (%o)', (weather) => {
  render(th('en', <PublicWeather weather={weather} />))
  expect(screen.getByText('Weather data is not included in this snapshot.')).toBeVisible()
  expect(screen.queryByRole('figure')).toBeNull()
  expect(screen.queryByText('Daily readings')).toBeNull()
})

it('shows the summary without a chart or an empty table when no day was published', () => {
  render(th('en', <PublicWeather weather={{ status: 'fresh', data: { ...data, points: [] } }} />))
  for (const [label, value] of [['Air temperature (°C)', '29.5'], ['Humidity (%)', '74'], ['Total precipitation (mm)', '12.6']] as const) {
    expect(screen.getByText(label, { selector: 'dt' }).nextElementSibling).toHaveTextContent(value)
  }
  expect(screen.getByText('No published data in this section.')).toBeVisible()
  expect(screen.queryByRole('status')).toBeNull()
  expect(screen.queryByText('Daily readings')).toBeNull()
})

it('keeps weather readings available in both languages when the chart module cannot load', async () => {
  vi.resetModules()
  const loadChart = vi.fn().mockRejectedValue(new TypeError('Failed to fetch dynamically imported module'))
  vi.doMock('./PublicWeatherChart', loadChart)
  try {
    const { PublicWeather: WeatherWithBlockedChart } = await import('./PublicWeather')
    const { LocaleContext: WeatherLocale } = await import('../../shared/i18n/locale')
    const view = (locale: Locale, weather: PublicSnapshot['weather']) => (
      <WeatherLocale value={{ locale, setLocale: () => undefined }}><WeatherWithBlockedChart weather={weather} /></WeatherLocale>
    )
    const user = userEvent.setup()
    const { rerender } = render(view('en', null))
    expect(screen.getByText('Weather data is not included in this snapshot.')).toBeVisible()
    rerender(view('en', { status: 'fresh', data: { ...data, points: [] } }))
    expect(loadChart).not.toHaveBeenCalled()

    rerender(view('en', fresh))
    expect(await screen.findByText('Weather charts couldn’t load, but you can still view the daily readings below.')).toBeVisible()
    expect(loadChart).toHaveBeenCalledOnce()
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.getByText('Location: Central Region')).toBeVisible()
    const daily = screen.getByText('Daily readings', { selector: 'summary' })
    expect(daily.closest('details')).not.toHaveAttribute('open')
    await user.click(daily)
    expect(screen.getByRole('row', { name: /23\/11\/2026/ })).toHaveTextContent('29.1—No data0.226.8')

    rerender(view('th', fresh))
    expect(screen.getByText('โหลดกราฟสภาพอากาศไม่ได้ ดูค่ารายวันด้านล่าง')).toBeVisible()
    expect(screen.getByText('ค่ารายวัน', { selector: 'summary' }).closest('details')).toHaveAttribute('open')
    expect(loadChart).toHaveBeenCalledOnce()
  } finally {
    vi.doUnmock('./PublicWeatherChart')
  }
})
