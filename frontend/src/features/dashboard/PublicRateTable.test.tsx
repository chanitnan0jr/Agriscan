import type { ReactNode } from 'react'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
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

it.each([
  ['en', 'Province', 'Dominant toxin', 'Samples'],
  ['th', 'จังหวัด', 'สารพิษเด่น', 'ตัวอย่าง'],
] as const)('includes labelled compact detail in the province row header in %s', (locale, name, detail, total) => {
  render(th(locale, <PublicRateTable caption={name} labels={{ name, detail, total }} rows={rows} />))
  const central = screen.getByRole('rowheader', { name: /^Central/ })
  expect(central).toHaveTextContent(`${detail}: AFB1`)
  const north = screen.getByRole('rowheader', { name: /^North/ })
  expect(north).toHaveTextContent(`${detail}: —`)
  expect(screen.getByRole('columnheader', { name: detail })).toBeInTheDocument()
  expect(screen.getByRole('cell', { name: 'AFB1' })).toBeInTheDocument()
})

it('renders published rows, missing detail as a labelled dash, and real zeros as 0', () => {
  render(th('en', <PublicRateTable caption="Provinces" labels={{ name: 'Province', detail: 'Dominant toxin', total: 'Samples' }} rows={rows} />))
  const table = screen.getByRole('table', { name: 'Provinces' })
  expect(within(table).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual(['Province', 'Dominant toxin', 'Samples', 'Positive', 'Positive share'])
  const body = within(table).getAllByRole('row').slice(1)
  const central = body[0]
  const north = body[1]
  const east = body[2]
  if (!central || !north || !east) throw new Error('missing rows')
  expect(within(central).getByRole('rowheader')).toHaveTextContent(/^Central/)
  expect(within(central).getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['AFB1', '20', '12', '60%'])
  const [missingDetail] = within(north).getAllByRole('cell')
  expect(missingDetail).toHaveTextContent('—No data')
  expect(within(north).getAllByText('No data', { selector: 'td .sr-only' })).toHaveLength(1)
  expect(north).toHaveTextContent('8')
  expect(within(north).getByRole('rowheader')).toHaveTextContent(/^North/)
  expect(within(north).getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['—No data', '8', '2', '25%'])
  expect(within(east).getByRole('rowheader')).toHaveTextContent(/^East/)
  expect(within(east).getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['—No data', '9', '0', '0%'])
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

it('sorts by descending share within each group size and uses the map risk colours', () => {
  const ranked = [
    { key: 'small-low', name: 'Small low', total: 4, positive: 1, pct: 25 },
    rows[2], rows[1],
    { key: 'small-high', name: 'Small high', total: 1, positive: 1, pct: 100 },
    { key: 'low', name: 'Low', total: 5, positive: 1, pct: 20 },
    rows[0],
  ].filter((row) => row !== undefined)
  render(th('en', <PublicRateTable caption="Provinces" labels={{ name: 'Province', total: 'Samples' }} rows={ranked} />))
  const table = screen.getByRole('table', { name: 'Provinces' })
  expect(within(table).getAllByRole('rowheader').map((cell) => cell.textContent)).toEqual(['Central', 'North', 'Low', 'East', 'Small high', 'Small low'])
  const bars = Array.from(table.getElementsByTagName('i'))
  expect(bars.map((bar) => bar.style.background)).toEqual(['high', 'medium', 'low', 'none', 'critical', 'medium'].map((level) => `var(--dashboard-chart-risk-${level})`))
  expect(bars.map((bar) => bar.parentElement?.getAttribute('data-small'))).toEqual([null, null, null, null, 'true', 'true'])
  expect(ranked.map((row) => row.name)).toEqual(['Small low', 'East', 'North', 'Small high', 'Low', 'Central'])
})

const dozen = Array.from({ length: 12 }, (_, index) => ({ key: String(index), name: `Group ${index + 1}`, total: 12_345, positive: 0, pct: 0 }))
const labels = { name: 'จังหวัด', total: 'ตัวอย่าง' }

it('shows ten of twelve rows, expands with the keyboard, and folds again with focus on the button', async () => {
  const user = userEvent.setup()
  render(th('th', <PublicRateTable caption="จังหวัด" labels={labels} rows={dozen} />))
  const table = screen.getByRole('table', { name: 'จังหวัด' })
  const show = screen.getByRole('button', { name: 'แสดงทั้งหมด 12 · จังหวัด' })
  expect(show).toHaveAttribute('aria-expanded', 'false')
  expect(show).toHaveAttribute('aria-controls', table.id)
  expect(table.id).not.toBe('')
  expect(within(table).getAllByRole('rowheader')).toHaveLength(10)
  expect(within(table).queryByRole('rowheader', { name: 'Group 12' })).toBeNull()
  await user.tab()
  expect(show).toHaveFocus()
  await user.keyboard('{Enter}')
  const fold = screen.getByRole('button', { name: 'แสดง 10 จาก 12 · จังหวัด' })
  expect(fold).toHaveFocus()
  expect(fold).toHaveAttribute('aria-expanded', 'true')
  expect(within(table).getAllByRole('rowheader')).toHaveLength(12)
  expect(within(table).getByRole('row', { name: /Group 12/ })).toHaveTextContent('12,34500%')
  await user.keyboard(' ')
  expect(show).toHaveFocus()
  expect(show).toHaveAttribute('aria-expanded', 'false')
  expect(within(table).getAllByRole('rowheader')).toHaveLength(10)
})

it.each([0, 10])('shows every row without a toggle for %i groups', (size) => {
  render(th('en', <PublicRateTable caption="Provinces" labels={labels} rows={dozen.slice(0, size)} />))
  expect(screen.getAllByRole('row')).toHaveLength(size + 1)
  expect(screen.queryByRole('button')).toBeNull()
})
