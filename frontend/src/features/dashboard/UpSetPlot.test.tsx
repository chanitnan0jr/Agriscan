import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import { useLocale } from '../../shared/i18n/locale'
import UpSetPlot from './UpSetPlot'

function LocaleSwitcher() {
  const { locale, setLocale } = useLocale()
  return <button type="button" onClick={() => setLocale(locale === 'en' ? 'th' : 'en')}>switch</button>
}

const rows = [
  { toxins: ['AFB1'], sample_count: 1200, pct: 40 },
  { toxins: ['ZEA', 'AFB1'], sample_count: 600, pct: 20 },
  { toxins: ['DON'], sample_count: 600, pct: 20 },
  { toxins: ['ZEA', 'DON', 'FB1'], sample_count: 300, pct: 10.5 },
]
const many = Array.from({ length: 13 }, (_, index) => ({ toxins: ['T' + index], sample_count: 20 - index, pct: 5 }))

const view = (data: typeof rows) => <LocaleProvider><LocaleSwitcher /><UpSetPlot rows={data} /></LocaleProvider>
const column = (name: RegExp) => screen.getByRole('radio', { name }).closest('label')
const cells = (name: RegExp) => [...(column(name)?.querySelectorAll('[data-cell]') ?? [])]
const members = (name: RegExp) => cells(name).filter((cell) => cell.hasAttribute('data-member')).map((cell) => cell.getAttribute('data-cell'))
const bar = (name: RegExp) => column(name)?.querySelector<HTMLElement>('.upset-bar')
const link = (name: RegExp) => column(name)?.querySelector<HTMLElement>('.upset-link')
const labels = () => [...screen.getByTestId('upset-toxins').children]
const bold = () => labels().filter((label) => label.hasAttribute('data-member')).map((label) => label.textContent)

it('orders the toxin rows by the samples that contain them, ties by name', () => {
  render(view(rows))
  // AFB1 1800, then DON and ZEA tie at 900, then FB1 300.
  expect(labels().map((label) => label.textContent)).toEqual(['AFB1', 'DON', 'ZEA', 'FB1'])
  expect(cells(/^AFB1:/).map((cell) => cell.getAttribute('data-cell'))).toEqual(['AFB1', 'DON', 'ZEA', 'FB1'])
})

it('fills the member cells and joins them with one line from the first to the last', () => {
  render(view(rows))
  expect(members(/^AFB1:/)).toEqual(['AFB1'])
  expect(members(/^ZEA \+ AFB1:/)).toEqual(['AFB1', 'ZEA'])
  expect(members(/^ZEA \+ DON \+ FB1:/)).toEqual(['DON', 'ZEA', 'FB1'])
  expect(link(/^AFB1:/)).toBeNull()
  expect(link(/^ZEA \+ AFB1:/)?.style.top).toBe('calc(var(--upset-row) * 0.5)')
  expect(link(/^ZEA \+ AFB1:/)?.style.height).toBe('calc(var(--upset-row) * 2)')
  expect(link(/^ZEA \+ DON \+ FB1:/)?.style.top).toBe('calc(var(--upset-row) * 1.5)')
  expect(link(/^ZEA \+ DON \+ FB1:/)?.style.height).toBe('calc(var(--upset-row) * 2)')
})

it('draws bars relative to the largest count with the count on top', () => {
  render(view(rows))
  expect([/^AFB1:/, /^ZEA \+ AFB1:/, /^ZEA \+ DON \+ FB1:/].map((name) => bar(name)?.style.height)).toEqual(['100%', '50%', '25%'])
  expect(bar(/^AFB1:/)).toHaveTextContent('1,200')
})

it('keeps every bar empty when all counts are zero', () => {
  render(view([{ toxins: ['AFB1'], sample_count: 0, pct: 0 }]))
  expect(bar(/^AFB1:/)?.style.height).toBe('0%')
})

it('is one named radio group that starts on the first column and says it in words', () => {
  render(view(rows))
  const group = within(screen.getByRole('group', { name: 'Toxin combinations' }))
  const radios = group.getAllByRole('radio')
  expect(radios).toHaveLength(4)
  expect(new Set(radios.map((radio) => radio.getAttribute('name'))).size).toBe(1)
  expect(radios[0]).toBeChecked()
  expect(radios[1]).toHaveAccessibleName('ZEA + AFB1: 600 samples, 20%')
  expect(screen.getByText('AFB1 · 1,200 samples · 40% of positive samples')).toBeVisible()
  expect(column(/^AFB1:/)).toHaveAttribute('data-selected')
  expect(bold()).toEqual(['AFB1'])
  expect(screen.getByRole('heading', { name: 'Common Co-occurrences' })).toBeVisible()
  expect(screen.getByText(/a single dot is a toxin found alone/)).toBeVisible()
})

it('selects a column by click', async () => {
  render(view(rows))
  await userEvent.click(screen.getByRole('radio', { name: /^ZEA \+ DON/ }))
  expect(screen.getByRole('radio', { name: /^ZEA \+ DON/ })).toBeChecked()
  expect(screen.getByText('ZEA + DON + FB1 · 300 samples · 10.5% of positive samples')).toBeVisible()
  expect(column(/^ZEA \+ DON/)).toHaveAttribute('data-selected')
  expect(column(/^AFB1:/)).not.toHaveAttribute('data-selected')
  expect(bold()).toEqual(['DON', 'ZEA', 'FB1'])
})

it('has one tab stop and moves the selection with the arrow keys', async () => {
  render(view(rows))
  await userEvent.tab()
  await userEvent.tab()
  expect(screen.getByRole('radio', { name: /^AFB1:/ })).toHaveFocus()
  await userEvent.keyboard('{ArrowRight}')
  expect(screen.getByRole('radio', { name: /^ZEA \+ AFB1/ })).toBeChecked()
  expect(screen.getByText(/^ZEA \+ AFB1 · 600 samples/)).toBeVisible()
  await userEvent.tab()
  expect(screen.getByText('Show as table')).toHaveFocus()
})

it('selects a column when the pointer moves over it', async () => {
  render(view(rows))
  await userEvent.hover(within(screen.getByRole('group', { name: 'Toxin combinations' })).getByText('300'))
  expect(screen.getByRole('radio', { name: /^ZEA \+ DON/ })).toBeChecked()
})

it('keeps the chosen combination when the data changes and falls back to the first when it is gone', async () => {
  const { rerender } = render(view(rows))
  await userEvent.click(screen.getByRole('radio', { name: /^DON:/ }))
  rerender(view([...rows].reverse()))
  expect(screen.getByRole('radio', { name: /^DON:/ })).toBeChecked()
  rerender(view(rows.slice(0, 2)))
  expect(screen.getByRole('radio', { name: /^AFB1:/ })).toBeChecked()
})

it('lists the same numbers in a table behind a disclosure', async () => {
  render(view(rows))
  const details = screen.getByText('Show as table').closest('details')
  expect(details).not.toHaveAttribute('open')
  await userEvent.click(screen.getByText('Show as table'))
  expect(details).toHaveAttribute('open')
  const [head, ...body] = screen.getAllByRole('row')
  expect(within(head!).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual(['Rank', 'Combination', 'Samples', 'Share'])
  expect(body.map((row) => [...row.children].map((cell) => cell.textContent))).toEqual([
    ['1', 'AFB1', '1,200', '40%'],
    ['2', 'ZEA + AFB1', '600', '20%'],
    ['3', 'DON', '600', '20%'],
    ['4', 'ZEA + DON + FB1', '300', '10.5%'],
  ])
  expect(within(body[0]!).getByRole('rowheader')).toHaveTextContent('AFB1')
  const scroll = screen.getByRole('group', { name: 'Common Co-occurrences' })
  expect(scroll).toHaveAttribute('tabindex', '0')
  expect(within(scroll).getByRole('table')).toBeInTheDocument()
})

it('shows at most twelve combinations and says so only when there are more', () => {
  const { rerender } = render(view(many.slice(0, 12)))
  expect(screen.getAllByRole('radio')).toHaveLength(12)
  expect(screen.queryByText(/most common combinations/)).not.toBeInTheDocument()
  rerender(view(many))
  expect(screen.getAllByRole('radio')).toHaveLength(12)
  expect(screen.getAllByRole('row')).toHaveLength(13)
  expect(screen.queryByRole('radio', { name: /^T12:/ })).not.toBeInTheDocument()
  expect(labels()).toHaveLength(12)
  expect(screen.getByText('Showing the 12 most common combinations.')).toBeVisible()
})

it('shows the empty note instead of the plot when there are no combinations', () => {
  render(view([]))
  expect(screen.getByRole('heading', { name: 'Common Co-occurrences' })).toBeVisible()
  expect(screen.getByText('No data in this section.')).toBeVisible()
  expect(screen.queryByRole('group')).not.toBeInTheDocument()
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
})

it('is localized to Thai', async () => {
  render(view([...rows, ...many]))
  await userEvent.click(screen.getByRole('button', { name: 'switch' }))
  expect(screen.getByRole('group', { name: 'ชุดสารพิษที่พบร่วมกัน' })).toBeInTheDocument()
  expect(screen.getByRole('radio', { name: 'AFB1: 1,200 ตัวอย่าง, 40%' })).toBeChecked()
  expect(screen.getByText('AFB1 · 1,200 ตัวอย่าง · 40% ของตัวอย่างที่ตรวจพบ')).toBeVisible()
  expect(screen.getByText('แสดง 12 ชุดสารที่พบบ่อยที่สุด')).toBeVisible()
  expect(screen.getByText('แสดงเป็นตาราง')).toBeVisible()
  await userEvent.click(screen.getByText('แสดงเป็นตาราง'))
  expect(screen.getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual(['อันดับ', 'ชุดสาร', 'ตัวอย่าง', 'สัดส่วน'])
  const scroll = screen.getByRole('group', { name: 'ชุดสารที่พบร่วมกันบ่อย' })
  expect(scroll).toHaveAttribute('tabindex', '0')
})
