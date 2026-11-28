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
  expect(screen.getByText('2026-05-01 – 2026-05-02')).toBeVisible()
  expect(screen.getByText('Precipitation (mm/h)').parentElement?.nextElementSibling).toHaveTextContent('0 mm/h')
  expect(screen.getByText('Soil temperature (°C)').parentElement?.nextElementSibling).toHaveTextContent('—')
  expect(screen.getByText('Total rainfall equivalent · 0 mm')).toBeVisible()
  expect(container.querySelector('.recharts-line-curve[stroke="var(--dashboard-air-line)"]')).toBeInTheDocument()
  expect(container.querySelector('.recharts-line-curve[stroke-dasharray="2 3"]')).toBeInTheDocument()
  const toggle = screen.getByRole('button', { name: 'Environmental Analysis' })
  await userEvent.click(toggle)
  expect(toggle).toHaveAttribute('aria-expanded', 'false')
  expect(container.querySelector('.recharts-line-curve')).not.toBeInTheDocument()
  await userEvent.click(toggle)
  expect(toggle).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByText('Total rainfall equivalent · 0 mm')).toBeVisible()
})
