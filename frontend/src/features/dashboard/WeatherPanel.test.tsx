import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import { WeatherPanel } from './WeatherPanel'

function open(query = '') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<LocaleProvider><QueryClientProvider client={client}>
    <WeatherPanel query={query} scope="own_samples" token="test" />
  </QueryClientProvider></LocaleProvider>)
}

afterEach(() => vi.restoreAllMocks())

it('requests the selected province and displays loading and cached weather', async () => {
  const summary = { temperature_c: 32.04, relative_humidity_pct: 81, precipitation_mm_hour: 0, soil_temperature_c: null, precipitation_total_mm: 0 }
  const request = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({
    status: 'stale', data: { location: { label: 'Bangkok' }, summary, points: [] },
  }))
  open('province=Bangkok')
  expect(screen.getByRole('status')).toHaveTextContent('Loading')
  expect(await screen.findByText('Bangkok')).toBeVisible()
  expect(screen.getByText('Cached weather')).toBeVisible()
  expect(request).toHaveBeenCalledExactlyOnceWith('/api/v1/dashboard/weather?province=Bangkok', expect.any(Object))
})

it('handles transport errors and retries into the unavailable state', async () => {
  const request = vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json({}, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ status: 'unavailable', data: null }))
  open()
  expect(await screen.findByText('Weather data is unavailable.')).toBeVisible()
  await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
  expect(await screen.findByText('Weather data is unavailable.')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument()
  expect(request).toHaveBeenCalledTimes(2)
})
