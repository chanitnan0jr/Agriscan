import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import { useLocale } from '../../shared/i18n/locale'
import ToxinDistributionChart from './ToxinDistributionChart'

function LocaleSwitcher() {
  const { setLocale } = useLocale()
  return <button type="button" onClick={() => setLocale('th')}>switch</button>
}

const view = (counts: { '1': number; '2': number; '3': number; '4+': number }) => <LocaleProvider>
  <ToxinDistributionChart data={counts} />
</LocaleProvider>

const bars = (graph: HTMLElement) => Array.from(graph.querySelectorAll<SVGElement>('.recharts-bar-rectangle path'))

it('renders the legacy burden chart with exact percentages, colours and stable bucket order', () => {
  const { container } = render(view({ '1': 1, '2': 3, '3': 0, '4+': 0 }))
  const graph = screen.getByRole('region', { name: 'Toxins per positive sample' })

  // Exact percentages drive bar heights (25% vs 75%) and stay positive.
  expect(bars(graph)).toHaveLength(2)
  expect(Number(bars(graph)[0]?.getAttribute('height'))).toBeCloseTo(54.5)
  expect(Number(bars(graph)[1]?.getAttribute('height'))).toBeCloseTo(163.5)
  // Bars stay rounded (rendered as paths with arc corners, not rects) and carry the bucket colour.
  expect(container.querySelectorAll('.recharts-bar-rectangle rect')).toHaveLength(0)
  expect(bars(graph).map((bar) => bar.getAttribute('fill'))).toEqual(['var(--dashboard-chart-rate-1)', 'var(--dashboard-chart-rate-2)'])
  expect(bars(graph)[0]?.getAttribute('d')).toContain('A 12,12')

  // Axis ticks (both axes) inherit the muted stroke and the grid is horizontal-only.
  expect(graph.querySelector('.recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value')).toHaveAttribute('fill', 'var(--color-muted)')
  expect(Array.from(graph.querySelectorAll('.recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value')).map((tick) => tick.textContent))
    .toEqual(['1 Toxin', '2 Toxins', '3 Toxins', '4+ Toxins'])
  expect(graph.querySelectorAll('.recharts-cartesian-axis-line')).toHaveLength(0)
  const titles = Array.from(graph.querySelectorAll('.recharts-label')).map((label) => label.textContent)
  expect(titles).toEqual(['Number of toxins per sample', '% of positive samples'])
  expect(graph.querySelector('.recharts-yAxis-tick-labels .recharts-cartesian-axis-tick-value')).toHaveAttribute('fill', 'var(--color-muted)')
  expect(graph.querySelectorAll('.recharts-cartesian-grid-vertical line')).toHaveLength(0)
  expect(graph.querySelector('.recharts-cartesian-grid line')).toHaveAttribute('stroke', 'var(--dashboard-chart-grid)')

  // Legend swatches are level 1..4 with the four buckets visible.
  const legend = screen.getByText('Toxins per sample:').parentElement
  expect(legend).not.toBeNull()
  if (!legend) return
  const swatches = Array.from(legend.querySelectorAll<HTMLElement>('i[data-rate]'))
  expect(swatches.map((item) => item.getAttribute('data-rate'))).toEqual(['1', '2', '3', '4'])
  expect(within(legend).getByText('4+')).toBeVisible()
  expect(screen.queryByText(/threshold/i)).not.toBeInTheDocument()
})

it('derives a rounded percentage from a non-round total', () => {
  render(view({ '1': 1, '2': 1, '3': 1, '4+': 0 }))
  const graph = screen.getByRole('region', { name: 'Toxins per positive sample' })
  // 1000 * 1 / 3 rounds to 333 -> 33.3, so all three bars share one height.
  const heights = bars(graph).map((bar) => bar.getAttribute('height'))
  expect(heights).toHaveLength(3)
  expect(new Set(heights).size).toBe(1)
  expect(Number(heights[0])).toBeGreaterThan(0)
})

it('renders no bars when every bucket is empty', () => {
  const { rerender, container } = render(view({ '1': 1, '2': 3, '3': 0, '4+': 0 }))
  rerender(view({ '1': 0, '2': 0, '3': 0, '4+': 0 }))
  expect(container.querySelectorAll('.recharts-bar-rectangle path')).toHaveLength(0)
})

it('labels the buckets in Thai', async () => {
  render(<LocaleProvider><LocaleSwitcher /><ToxinDistributionChart data={{ '1': 1, '2': 1, '3': 0, '4+': 0 }} /></LocaleProvider>)
  await userEvent.click(screen.getByRole('button', { name: 'switch' }))
  expect(screen.getByText('จำนวนสารต่อตัวอย่าง:')).toBeVisible()
  expect(screen.getAllByText('2 ชนิด').length).toBeGreaterThan(0)
})

it('names the bucket in a tooltip with the colours of the theme', async () => {
  render(view({ '1': 1, '2': 3, '3': 0, '4+': 0 }))
  const graph = screen.getByRole('region', { name: 'Toxins per positive sample' })
  fireEvent.mouseMove(graph.querySelector('.recharts-wrapper') as HTMLElement, { clientX: 270, clientY: 116 })
  await waitFor(() => expect(graph.querySelector('.recharts-tooltip-wrapper')).toHaveTextContent(/^2 ToxinsPositive samples : 75%$/))
  expect(graph.querySelector('.recharts-default-tooltip')).toHaveAttribute('style', expect.stringContaining('background: var(--color-surface)'))
  expect(graph.querySelector('.recharts-tooltip-item')).toHaveAttribute('style', expect.stringContaining('color: var(--color-body)'))
  expect(graph.querySelector('.recharts-tooltip-cursor')).toHaveAttribute('fill', 'var(--dashboard-chart-grid)')
})
