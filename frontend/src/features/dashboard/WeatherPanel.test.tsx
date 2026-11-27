import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import { WeatherPanel } from './WeatherPanel'

const readings = { temperature_c: 32.04, relative_humidity_pct: 81, precipitation_mm_hour: 0, soil_temperature_c: null }

function open(query = '') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<LocaleProvider><QueryClientProvider client={client}>
    <WeatherPanel query={query} scope="own_samples" token="test" />
  </QueryClientProvider></LocaleProvider>)
}

afterEach(() => vi.restoreAllMocks())

it('shows the actual cached location and dates, numeric zero, and missing observations', async () => {
  const request = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({
    status: 'stale', data: {
      location: { label: 'Bangkok' }, summary: readings,
      points: [{ ...readings, date: '2026-05-01' }, { ...readings, date: '2026-05-02' }],
    },
  }))
  open('province=Bangkok')
  expect(screen.getByRole('status')).toHaveTextContent('Loading')
  expect(await screen.findByText('Bangkok · 2026-05-01 – 2026-05-02 · Cached weather')).toBeVisible()
  expect(screen.getByText('Soil temperature (°C)', { selector: 'dt' }).nextElementSibling).toHaveTextContent('—')
  expect(screen.getByText('Precipitation (mm/h)', { selector: 'dt' }).nextElementSibling).toHaveTextContent('0')
  await userEvent.click(screen.getByText('Daily readings'))
  const table = within(screen.getByRole('table'))
  expect(table.getByRole('row', { name: '2026-05-01 32.04 81 0 —' })).toBeVisible()
  expect(request).toHaveBeenCalledExactlyOnceWith('/api/v1/dashboard/weather?province=Bangkok', expect.any(Object))
})

it('handles transport errors separately and retries into the unavailable state', async () => {
  const request = vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json({}, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ status: 'unavailable', data: null }))
  open()
  expect(await screen.findByText('Weather data is unavailable.')).toBe(screen.getByRole('status'))
  await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
  expect(await screen.findByText('Weather data is unavailable.')).toBeVisible()
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  expect(request).toHaveBeenCalledTimes(2)
})

it('shows a fresh summary without inventing a range for empty daily data', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({
    status: 'fresh', data: { location: { label: 'Bangkok' }, summary: readings, points: [] },
  }))
  open()
  expect(await screen.findByText('Bangkok', { exact: true })).toBeVisible()
  expect(screen.queryByText('Cached weather')).not.toBeInTheDocument()
  await userEvent.click(screen.getByText('Daily readings'))
  expect(screen.getByText('No data in this section.')).toBeVisible()
})
