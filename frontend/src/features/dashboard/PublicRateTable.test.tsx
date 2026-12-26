import type { ReactNode } from 'react'
import { render, screen, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import { LocaleContext, type Locale } from '../../shared/i18n/locale'
function th(locale: Locale, node: ReactNode) {
  return <LocaleContext value={{ locale, setLocale: () => undefined }}>{node}</LocaleContext>
}
import { PublicRateTable } from './PublicRateTable'

const rows = [
  { key: 'a', name: 'Central', detail: 'AFB1', total: 20, positive: 12, pct: 60 },
  { key: 'b', name: 'North', detail: null, total: 8, positive: 2, pct: 25 },
  { key: 'c', name: 'East', total: 9, positive: 0, pct: 0 },
]

it('renders published rows, missing detail as a labelled dash, and real zeros as 0', () => {
  render(th('en', <PublicRateTable caption="Provinces" labels={{ name: 'Province', detail: 'Dominant toxin', total: 'Samples' }} rows={rows} />))
  const table = screen.getByRole('table', { name: 'Provinces' })
  expect(within(table).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual(['Province', 'Dominant toxin', 'Samples', 'Positive', 'Positive share'])
  const body = within(table).getAllByRole('row').slice(1)
  const central = body[0]
  const north = body[1]
  const east = body[2]
  if (!central || !north || !east) throw new Error('missing rows')
  expect(central).toHaveTextContent('Central' + 'AFB1' + '20' + '12' + '60%')
  expect(within(north).getAllByText('No data')).toHaveLength(1)
  expect(north).toHaveTextContent('8')
  expect(north).toHaveTextContent('North' + '—No data' + '8' + '2' + '25%')
  expect(east).toHaveTextContent('East' + '—No data' + '9' + '0' + '0%')
})

it('omits the detail column when not labelled and draws a bar for every share', () => {
  const { container } = render(th('th', <PublicRateTable caption="ภูมิภาค" labels={{ name: 'ภูมิภาค', total: 'ตัวอย่าง' }} rows={rows} />))
  expect(screen.getAllByRole('columnheader')).toHaveLength(4)
  expect(screen.queryByText('AFB1')).toBeNull()
  const bars = container.querySelectorAll('.public-bar > i')
  expect(bars).toHaveLength(3)
  expect(bars[0]).toHaveStyle({ inlineSize: '60%' })
  expect(bars[1]).toHaveStyle({ inlineSize: '25%' })
  expect(bars[2]).toHaveStyle({ inlineSize: '0%' })
})
