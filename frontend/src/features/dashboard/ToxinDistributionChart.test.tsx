import { render, screen, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import ToxinDistributionChart from './ToxinDistributionChart'

const view = (counts: { '1': number; '2': number; '3': number; '4+': number }) => <LocaleProvider>
  <ToxinDistributionChart data={counts} />
</LocaleProvider>

const bars = (graph: HTMLElement) => Array.from(graph.querySelectorAll<SVGElement>('.recharts-bar-rectangle path'))

it('renders the legacy burden chart with exact percentages, colours and stable bucket order', () => {
  const { container } = render(view({ '1': 1, '2': 3, '3': 0, '4+': 0 }))
  const graph = screen.getByRole('region', { name: 'Toxins per positive sample' })

  // Exact percentages drive bar heights (25% vs 75%) and stay positive.
  expect(bars(graph)).toHaveLength(2)
  expect(Number(bars(graph)[0]?.getAttribute('height'))).toBeCloseTo(59.5)
  expect(Number(bars(graph)[1]?.getAttribute('height'))).toBeCloseTo(178.5)
  // Bars stay rounded (rendered as paths with arc corners, not rects) and carry the bucket colour.
  expect(container.querySelectorAll('.recharts-bar-rectangle rect')).toHaveLength(0)
  expect(bars(graph).map((bar) => bar.getAttribute('fill'))).toEqual(['var(--dashboard-chart-rate-1)', 'var(--dashboard-chart-rate-2)'])
  expect(bars(graph)[0]?.getAttribute('d')).toContain('A 4,4')

  // Axis ticks (both axes) inherit the muted stroke and the grid is horizontal-only.
  expect(graph.querySelector('.recharts-xAxis .recharts-cartesian-axis-tick-value')).toHaveAttribute('fill', 'var(--color-muted)')
  expect(graph.querySelector('.recharts-yAxis .recharts-cartesian-axis-tick-value')).toHaveAttribute('fill', 'var(--color-muted)')
  expect(graph.querySelectorAll('.recharts-cartesian-grid-vertical line')).toHaveLength(0)
  expect(graph.querySelector('.recharts-cartesian-grid line')).toHaveAttribute('stroke', 'var(--dashboard-chart-grid)')

  // Legend swatches are level 1..4 with the four buckets visible.
  const legend = screen.getByText('Positive samples · %').parentElement
  expect(legend).not.toBeNull()
  if (!legend) return
  const swatches = Array.from(legend.querySelectorAll<HTMLElement>('i[data-rate]'))
  expect(swatches.map((item) => item.getAttribute('data-rate'))).toEqual(['1', '2', '3', '4'])
  expect(within(legend).getByText('4+')).toBeVisible()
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
