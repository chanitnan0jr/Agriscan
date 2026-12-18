import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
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
  expect(screen.getByText('2026-05-01 – 2026-05-02')).toBeVisible()
  expect(screen.getByText('Precipitation (mm/h)').nextElementSibling).toHaveTextContent('0 mm/h')
  expect(screen.getByText('Soil temperature (°C)').nextElementSibling).toHaveTextContent('—')
  expect(screen.getByText('Total rainfall equivalent · 0 mm')).toBeVisible()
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

  const toggle = screen.getByRole('button', { name: 'Environmental Analysis' })
  await userEvent.click(toggle)
  expect(toggle).toHaveAttribute('aria-expanded', 'false')
  expect(container.querySelector('.recharts-line-curve')).not.toBeInTheDocument()
  await userEvent.click(toggle)
  expect(toggle).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByText('Total rainfall equivalent · 0 mm')).toBeVisible()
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
  expect(screen.getByText('Air temperature (°C)').nextElementSibling).toHaveTextContent('32.05 °C')
  expect(screen.getByText('2026-05-01 – 2026-05-03')).toBeVisible()
  expect(container.querySelector('.recharts-line-curve')).toBeInTheDocument()
})

it('renders the empty range without a trailing date', () => {
  render(<LocaleProvider><EnvironmentalKinetics weather={{
    status: 'fresh', data: {
      location: { label: 'Bangkok' }, summary: { ...readings, precipitation_total_mm: 0 }, points: [],
    },
  }} /></LocaleProvider>)
  expect(screen.getByText('Total rainfall equivalent · 0 mm')).toBeVisible()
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
  // Only the NASA POWER badge remains; no empty location badge is rendered.
  expect(container.querySelectorAll('span[data-tone="neutral"]')).toHaveLength(1)
})

it('distinguishes a retryable error from the unavailable state', () => {
  const { rerender } = render(<LocaleProvider><EnvironmentalKinetics weather={{ status: 'error', retry: () => {} }} /></LocaleProvider>)
  expect(screen.getByText('Weather data is unavailable.')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Retry' })).toBeVisible()

  rerender(<LocaleProvider><EnvironmentalKinetics weather={{ status: 'unavailable', data: null }} /></LocaleProvider>)
  expect(screen.getByText('Weather data is unavailable.')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument()
})
