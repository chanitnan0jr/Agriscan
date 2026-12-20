import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import { LocaleContext } from '../../shared/i18n/locale'
import EnvironmentalKinetics from './EnvironmentalKinetics'

const readings = { temperature_c: 32.04, relative_humidity_pct: 81, precipitation_mm_hour: 0, soil_temperature_c: null }

it('renders the legacy weather chart with the API range, zero observations and missing values', async () => {
  const { container } = render(<LocaleProvider><EnvironmentalKinetics weather={{
    status: 'fresh', data: {
      location: { label: 'Bangkok' }, summary: { ...readings, precipitation_total_mm: 0 },
      points: [{ ...readings, date: '2026-05-01' }, { ...readings, date: '2026-05-02' }],
    },
  }} /></LocaleProvider>)
  expect(screen.getByText('Bangkok')).toBeVisible()
  // Fresh readings never show the cached badge.
  expect(screen.queryByText('Cached weather')).not.toBeInTheDocument()
  expect(screen.getByText('01/05/2026 – 02/05/2026')).toBeVisible()
  expect(screen.getByText('Precipitation (mm/h)').closest('dt')?.nextElementSibling).toHaveTextContent('0 mm/h')
  expect(screen.getByText('Soil temperature (°C)').closest('dt')?.nextElementSibling).toHaveTextContent('—')
  expect(screen.getByText('Total rainfall equivalent: 0 mm')).toBeVisible()
  expect(container.querySelector('.recharts-line-curve[stroke="var(--dashboard-chart-air)"]')).toBeInTheDocument()
  expect(container.querySelector('.recharts-line-curve[stroke-dasharray="2 3"]')).toBeInTheDocument()
  // The plot spans the configured margins: left edge past the temperature axis, right edge before the humidity axis.
  expect(container.querySelector('.recharts-line-curve')?.getAttribute('d')).toMatch(/^M42,[\d.]+L578,[\d.]+$/)

  // Axis ticks use the muted fill, grid uses the chart grid colour, and lines carry no dots or tick/axis lines.
  expect(container.querySelector('.recharts-cartesian-axis-tick-value')).toHaveAttribute('fill', 'var(--color-muted)')
  expect(container.querySelector('.recharts-cartesian-grid line')).toHaveAttribute('stroke', 'var(--dashboard-chart-grid)')
  expect(container.querySelectorAll('.recharts-cartesian-axis-tick-line')).toHaveLength(0)
  expect(container.querySelectorAll('.recharts-cartesian-axis-line')).toHaveLength(0)
  expect(container.querySelectorAll('.recharts-line-dot')).toHaveLength(0)

  // Legacy header: gold-bar card title, outlined pills, then the square collapse button.
  const card = within(screen.getByRole('region', { name: 'Environmental Analysis' }))
  expect(card.getByRole('heading', { level: 2, name: 'Environmental Analysis' })).toBeVisible()
  expect(card.getByText('NASA POWER')).toHaveClass('db-tag')
  expect(card.getByText('Bangkok')).toHaveClass('db-tag')
  expect(card.getByRole('button', { name: 'Environmental Analysis' })).toHaveClass('db-icon-btn')
  // Four metric columns, each with an icon beside the label and the value below.
  const metrics = Array.from(container.querySelectorAll('.db-metrics > div'))
  expect(metrics.map((item) => item.getAttribute('data-metric'))).toEqual(['temperature_c', 'relative_humidity_pct', 'precipitation_mm_hour', 'soil_temperature_c'])
  expect(metrics.every((item) => item.querySelector('dt svg'))).toBe(true)
  expect(container.querySelector('.db-env-foot strong')).toHaveTextContent('Total rainfall equivalent: 0 mm')

  const toggle = screen.getByRole('button', { name: 'Environmental Analysis' })
  await userEvent.click(toggle)
  expect(toggle).toHaveAttribute('aria-expanded', 'false')
  expect(container.querySelector('.recharts-line-curve')).not.toBeInTheDocument()
  await userEvent.click(toggle)
  expect(toggle).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByText('Total rainfall equivalent: 0 mm')).toBeVisible()
})

it('truncates readings to two decimal places and spans three daily points to the last date', () => {
  const { container } = render(<LocaleProvider><EnvironmentalKinetics weather={{
    status: 'fresh', data: {
      location: { label: 'Bangkok' }, summary: { temperature_c: 32.046, relative_humidity_pct: 81, precipitation_mm_hour: 0, soil_temperature_c: null, precipitation_total_mm: 0 },
      points: [{ temperature_c: 32, relative_humidity_pct: 81, precipitation_mm_hour: 0, soil_temperature_c: null, date: '2026-05-01' },
        { temperature_c: 33, relative_humidity_pct: 80, precipitation_mm_hour: 0, soil_temperature_c: null, date: '2026-05-02' },
        { temperature_c: 34, relative_humidity_pct: 79, precipitation_mm_hour: 0, soil_temperature_c: null, date: '2026-05-03' }],
    },
  }} /></LocaleProvider>)
  expect(screen.getByText('Air temperature (°C)').closest('dt')?.nextElementSibling).toHaveTextContent('32.05 °C')
  expect(screen.getByText('01/05/2026 – 03/05/2026')).toBeVisible()
  expect(container.querySelector('.recharts-line-curve')).toBeInTheDocument()
})

it('labels the weather tooltip with the dd/mm/yyyy reading date', async () => {
  const point = (date: string) => ({ temperature_c: 32, relative_humidity_pct: 81, precipitation_mm_hour: 0, soil_temperature_c: null, date })
  const { container } = render(<LocaleProvider><EnvironmentalKinetics weather={{
    status: 'fresh', data: {
      location: { label: 'Bangkok' }, summary: { ...readings, precipitation_total_mm: 0 },
      points: [point('2026-05-01'), point('2026-05-02'), point('2026-05-03')],
    },
  }} /></LocaleProvider>)
  fireEvent.mouseMove(container.querySelector('.recharts-wrapper') as HTMLElement, { clientX: 320, clientY: 120 })
  await waitFor(() => expect(container.querySelector('.recharts-tooltip-label')).toHaveTextContent(/^02\/05\/2026$/))
})

it('renders the empty range without a trailing date', () => {
  render(<LocaleProvider><EnvironmentalKinetics weather={{
    status: 'fresh', data: {
      location: { label: 'Bangkok' }, summary: { ...readings, precipitation_total_mm: 0 }, points: [],
    },
  }} /></LocaleProvider>)
  expect(screen.getByText('Total rainfall equivalent: 0 mm')).toBeVisible()
})

it('shows the cached badge for stale weather and the loading state without a location', () => {
  const { rerender, container } = render(<LocaleProvider><EnvironmentalKinetics weather={{
    status: 'stale', data: { location: { label: 'Bangkok' }, summary: { ...readings, precipitation_total_mm: 0 }, points: [] },
  }} /></LocaleProvider>)
  expect(screen.getByText('Cached weather')).toBeVisible()

  rerender(<LocaleProvider><EnvironmentalKinetics weather={{ status: 'pending' }} /></LocaleProvider>)
  expect(screen.getByText('Loading…')).toBeVisible()
  expect(screen.queryByText('Cached weather')).not.toBeInTheDocument()
  expect(screen.queryByText('Bangkok')).not.toBeInTheDocument()
  // Only the NASA POWER pill remains; no empty location pill is rendered.
  expect(container.querySelectorAll('.db-tag')).toHaveLength(1)
})

it('distinguishes a retryable error from the unavailable state', () => {
  const { rerender } = render(<LocaleProvider><EnvironmentalKinetics weather={{ status: 'error', retry: () => {} }} /></LocaleProvider>)
  expect(screen.getByText('Weather data is unavailable.')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Retry' })).toBeVisible()

  rerender(<LocaleProvider><EnvironmentalKinetics weather={{ status: 'unavailable', data: null }} /></LocaleProvider>)
  expect(screen.getByText('Weather data is unavailable.')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument()
})

const windowed = (window: { start: string; end: string; max_days: number; capped: boolean } | undefined) => ({
  status: 'fresh' as const, data: {
    location: { label: 'Bangkok' }, summary: { ...readings, precipitation_total_mm: 0 },
    points: [{ ...readings, date: '2026-05-01' }], ...(window ? { window } : {}),
  },
})

it('shows the API window as dd/mm/yyyy and no cap text when it is not capped', () => {
  render(<LocaleProvider><EnvironmentalKinetics weather={windowed({ start: '2026-04-02', end: '2026-05-01', max_days: 30, capped: false })} /></LocaleProvider>)
  const foot = document.querySelector('.db-env-foot span')
  expect(foot).toHaveTextContent(/^02\/04\/2026 – 01\/05\/2026$/)
  expect(screen.queryByText(/capped/)).not.toBeInTheDocument()
})

it('adds a capped-at note in English and Thai when the window was capped', () => {
  const view = render(<LocaleProvider><EnvironmentalKinetics weather={windowed({ start: '2026-04-02', end: '2026-05-01', max_days: 30, capped: true })} /></LocaleProvider>)
  expect(document.querySelector('.db-env-foot span')).toHaveTextContent('02/04/2026 – 01/05/2026 · capped at 30 days')
  view.unmount()
  render(<LocaleContext value={{ locale: 'th', setLocale: () => undefined }}>
    <EnvironmentalKinetics weather={windowed({ start: '2026-04-02', end: '2026-05-01', max_days: 7, capped: true })} /></LocaleContext>)
  expect(document.querySelector('.db-env-foot span')).toHaveTextContent('02/04/2026 – 01/05/2026 · จำกัดที่ 7 วัน')
})

it('falls back to the reading dates and shows an empty range without readings when the API sends no window', () => {
  const view = render(<LocaleProvider><EnvironmentalKinetics weather={windowed(undefined)} /></LocaleProvider>)
  expect(document.querySelector('.db-env-foot span')).toHaveTextContent(/^01\/05\/2026 – 01\/05\/2026$/)
  view.unmount()
  render(<LocaleProvider><EnvironmentalKinetics weather={{ ...windowed(undefined), data: { ...windowed(undefined).data, points: [] } }} /></LocaleProvider>)
  expect(document.querySelector('.db-env-foot span')).toBeEmptyDOMElement()
})
