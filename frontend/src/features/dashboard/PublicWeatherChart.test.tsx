import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import PublicWeatherChart from './PublicWeatherChart'

const reading = (date: string, temperature_c: number | null, relative_humidity_pct: number | null = null) => ({
  date, temperature_c, relative_humidity_pct, precipitation_mm_hour: 0, soil_temperature_c: 27,
})

it('separates units, leaves explicit and calendar gaps, and draws isolated readings including a real zero', () => {
  render(<LocaleProvider><PublicWeatherChart points={[
    reading('2026-11-06', 24), reading('2026-11-01', 27, 70), reading('2026-11-02', null),
    reading('2026-11-03', 28), reading('2026-11-07', 26),
  ]} /></LocaleProvider>)

  const temp = screen.getByRole('figure', { name: 'Air temperature (°C), Soil temperature (°C)' })
  const humidity = screen.getByRole('figure', { name: 'Humidity (%)' })
  const rain = screen.getByRole('figure', { name: 'Precipitation (mm/h)' })
  const [air, soil] = Array.from(temp.getElementsByClassName('recharts-line-curve'))
  expect(air).toHaveAttribute('stroke', 'var(--dashboard-chart-air)')
  expect(soil).toHaveAttribute('stroke', 'var(--dashboard-chart-soil)')
  // Air is broken by the null on the 2nd and the absent days between the 3rd and 6th.
  expect(air?.getAttribute('d')).toMatch(/^M[^ML]+M[^ML]+M[^ML]+L[^ML]+$/)
  // Soil has no missing readings on reported days, so only the calendar gap splits its line.
  expect(soil?.getAttribute('d')).toMatch(/^M[^ML]+L[^ML]+L[^ML]+M[^ML]+L[^ML]+$/)
  const humidityDots = humidity.getElementsByClassName('recharts-line-dot')
  expect(humidityDots).toHaveLength(1)
  expect(humidityDots[0]).toHaveAttribute('stroke', 'var(--dashboard-chart-humidity)')
  expect(humidityDots[0]).toHaveAttribute('fill', 'var(--color-surface)')
  expect(humidityDots[0]).toHaveAttribute('stroke-dasharray', 'none')
  const rainDots = Array.from(rain.getElementsByClassName('recharts-line-dot'))
  expect(rainDots).toHaveLength(5)
  expect(new Set(rainDots.map((dot) => dot.getAttribute('cy'))).size).toBe(1)
  expect(rainDots[0]).toHaveAttribute('stroke', 'var(--dashboard-chart-rain)')
  expect(rainDots[0]).toHaveAttribute('stroke-dasharray', 'none')
  const rainAxis = rain.querySelector('.recharts-yAxis-tick-labels')
  expect(rainAxis?.querySelector('.recharts-cartesian-axis-tick-value')?.textContent).toBe('0')
  expect(within(temp).getByText('01/11')).toBeInTheDocument()
  expect(within(temp).getByText('07/11')).toBeInTheDocument()
})

it('starts the rain axis alone at zero even when the smallest reading is positive', () => {
  render(<LocaleProvider><PublicWeatherChart points={[
    { ...reading('2026-11-01', 27, 70), precipitation_mm_hour: 0.2 },
    { ...reading('2026-11-02', 28, 74), precipitation_mm_hour: 0.5 },
  ]} /></LocaleProvider>)
  const rain = screen.getByRole('figure', { name: 'Precipitation (mm/h)' })
  const ticks = rain.querySelectorAll('.recharts-yAxis-tick-labels .recharts-cartesian-axis-tick-value')
  expect(ticks[0]?.textContent).toBe('0')
  expect(Number(Array.from(ticks).at(-1)?.textContent)).toBeGreaterThanOrEqual(0.5)
  const temperatures = screen.getByRole('figure', { name: /^Air/ }).querySelectorAll('.recharts-yAxis-tick-labels .recharts-cartesian-axis-tick-value')
  expect(Number(temperatures[0]?.textContent)).toBeGreaterThan(20)
  const [firstDot, secondDot] = Array.from(rain.getElementsByClassName('recharts-line-dot'))
  expect(Number(firstDot?.getAttribute('cy'))).toBeLessThan(Number(ticks[0]?.getAttribute('y')))
  expect(Number(firstDot?.getAttribute('cy'))).toBeGreaterThan(Number(secondDot?.getAttribute('cy')))
})

it('plots a dot when the snapshot contains just one day', () => {
  render(<LocaleProvider><PublicWeatherChart points={[reading('2026-11-01', 27, 70)]} /></LocaleProvider>)
  const rain = screen.getByRole('figure', { name: 'Precipitation (mm/h)' })
  const dots = rain.getElementsByClassName('recharts-line-dot')
  expect(dots).toHaveLength(1)
  expect(dots[0]?.getAttribute('cx')).toMatch(/^\d+(\.\d+)?$/)
  expect(dots[0]?.getAttribute('cy')).toMatch(/^\d+(\.\d+)?$/)
})

it('shows no tooltip for a day without a reading', async () => {
  const user = userEvent.setup()
  render(<LocaleProvider><PublicWeatherChart points={[reading('2026-11-01', 27, 70), reading('2026-11-05', 28, 74)]} /></LocaleProvider>)
  const humidity = within(screen.getByRole('figure', { name: 'Humidity (%)' }))
  await user.tab()
  await user.tab()
  await user.keyboard('{ArrowRight}')
  expect(await humidity.findByText('02/11/2026')).not.toBeVisible()
  await user.keyboard('{ArrowRight}')
  expect(await humidity.findByText('05/11/2026')).toBeVisible()
  expect(within(humidity.getByRole('listitem')).getByText('74')).toBeVisible()
})

it('shows the full date and actual reading when exploring the plot', async () => {
  const user = userEvent.setup()
  render(<LocaleProvider><PublicWeatherChart points={[
    reading('2026-11-01', 27, 70), reading('2026-11-02', 28, 74), reading('2026-11-03', 26, 72),
  ]} /></LocaleProvider>)
  const humidity = within(screen.getByRole('figure', { name: 'Humidity (%)' }))
  await user.tab()
  await user.tab()
  await user.keyboard('{ArrowRight}')
  const date = await humidity.findByText('02/11/2026')
  expect(date).toBeVisible()
  expect(within(humidity.getByRole('listitem')).getByText('74')).toBeVisible()
  expect(humidity.getByRole('listitem')).toHaveAttribute('style', expect.stringContaining('color: var(--color-body)'))
  expect(date.closest('.recharts-default-tooltip')).toHaveAttribute('style', expect.stringContaining('background: var(--color-surface)'))
  await user.keyboard('{Escape}')
  expect(date).not.toBeVisible()

  await user.keyboard('{ArrowLeft}')
  const firstDay = await humidity.findByText('01/11/2026')
  expect(firstDay).toBeVisible()
  await user.tab()
  expect(firstDay).not.toBeVisible()

  await user.tab({ shift: true })
  await user.keyboard('{ArrowRight}')
  const reopened = await humidity.findByText('02/11/2026')
  expect(reopened).toBeVisible()
  const rain = within(screen.getByRole('figure', { name: 'Precipitation (mm/h)' }))
  await user.click(rain.getByText('Precipitation (mm/h)', { selector: 'figcaption span' }))
  expect(reopened).not.toBeVisible()
})
