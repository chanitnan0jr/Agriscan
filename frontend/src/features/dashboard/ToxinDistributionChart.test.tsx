import { render, screen, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import ToxinDistributionChart from './ToxinDistributionChart'

it('renders the legacy burden chart with stable bucket order and safely handles no positives', () => {
  const view = (counts: { '1': number; '2': number; '3': number; '4+': number }) => <LocaleProvider>
    <ToxinDistributionChart data={counts} />
  </LocaleProvider>
  const rendered = render(view({ '1': 1, '2': 3, '3': 0, '4+': 0 }))
  const graph = screen.getByRole('region', { name: 'Toxins per positive sample' })
  const bars = () => Array.from(graph.querySelectorAll<SVGElement>('.recharts-bar-rectangle path'))
  expect(bars()).toHaveLength(2)
  expect(Number(bars()[1]?.getAttribute('height'))).toBeCloseTo(Number(bars()[0]?.getAttribute('height')) * 3)
  expect(within(graph).getByText('4+')).toBeVisible()
  rendered.rerender(view({ '1': 0, '2': 0, '3': 0, '4+': 0 }))
  expect(bars()).toHaveLength(0)
})
