import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { expect, it, vi } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import { LocaleContext } from '../../shared/i18n/locale'
import { DashboardFilters } from './DashboardFilters'
import type { DashboardCriteria } from './dashboardCriteria'
import fixture from './__fixtures__/response.json'

const empty: DashboardCriteria = { region: [], province: [], sub_type: [], from: '', to: '' }
const choices = fixture.sections.filter_options
const tree = (criteria: DashboardCriteria, onApply: (query: string) => void, options?: typeof choices) =>
  <MemoryRouter><LocaleProvider><DashboardFilters criteria={criteria} options={options} onApply={onApply} /></LocaleProvider></MemoryRouter>
function open(criteria = empty, options: typeof choices | undefined = choices) {
  const onApply = vi.fn()
  const view = render(tree(criteria, onApply, options))
  return { onApply, view }
}
const pill = (label: string) => screen.getByLabelText(label)
const radio = (name: string) => screen.getByRole('radio', { name, hidden: true })
const check = (name: string, group = 'Region') =>
  within(screen.getByRole('group', { name: group, hidden: true })).getByRole('checkbox', { name, hidden: true })

it('ticks regions immediately, keeps the popover open, shows the count and keeps the provinces', async () => {
  const { onApply, view } = open({ ...empty, region: ['Central'], province: ['Chiang Mai'] })
  const user = userEvent.setup()
  expect(screen.queryByLabelText('Filter by Province')).not.toBeInTheDocument()
  expect(pill('Filter by Commodity')).toHaveTextContent('Commodity')
  const region = pill('Filter by Region: Central')
  expect(region).toHaveTextContent('Central')
  await user.click(region)
  const group = within(screen.getByRole('group', { name: 'Region' }))
  expect(group.getAllByRole('checkbox').map((item) => item.parentElement?.textContent)).toEqual(['All', 'Central', 'Northern'])
  expect(check('Central')).toBeChecked()
  expect(check('All')).not.toBeChecked()
  await user.click(check('Northern'))
  expect(onApply).toHaveBeenCalledExactlyOnceWith('region=Central&region=Northern&province=Chiang+Mai')
  expect(region.closest('details')).toHaveAttribute('open')
  view.rerender(tree({ ...empty, region: ['Central', 'Northern'], province: ['Chiang Mai'] }, onApply, choices))
  expect(region).toHaveTextContent('Region 2')
  expect(region).toHaveAccessibleName('Filter by Region 2: Central, Northern')
  expect(screen.getByText('2')).toHaveClass('ws-choice-count')
  await user.click(check('Central'))
  expect(onApply).toHaveBeenLastCalledWith('region=Northern&province=Chiang+Mai')
  expect(screen.queryByRole('button', { name: 'Apply filters' })).not.toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Clear filters' })).toHaveAttribute('href', '/dashboard')
})

it('clears a field with All, applies each commodity immediately and closes on Escape', async () => {
  const { onApply } = open({ ...empty, region: ['Central', 'Northern'], sub_type: ['Rice'] })
  const user = userEvent.setup()
  await user.click(pill('Filter by Commodity: Rice'))
  await user.click(check('Maize', 'Commodity'))
  expect(onApply).toHaveBeenLastCalledWith('region=Central&region=Northern&sub_type=Maize&sub_type=Rice')
  await user.click(pill('Filter by Region 2: Central, Northern'))
  await user.click(within(screen.getByRole('group', { name: 'Region' })).getByRole('checkbox', { name: 'All' }))
  expect(onApply).toHaveBeenLastCalledWith('sub_type=Rice')
  expect(pill('Filter by Region 2: Central, Northern').closest('details')).toHaveAttribute('open')
  await user.keyboard('{Escape}')
  expect(pill('Filter by Region 2: Central, Northern').closest('details')).not.toHaveAttribute('open')
})

it('keeps a value that is missing from the loaded options and ticks All when nothing is selected', () => {
  open({ ...empty, region: ['Southern'] }, { ...choices, regions: [] })
  expect(pill('Filter by Region: Southern')).toHaveTextContent('Southern')
  expect(pill('Filter by Region: Southern')).toHaveAccessibleName('Filter by Region: Southern')
  expect(check('Southern')).toBeChecked()
  expect(check('All')).not.toBeChecked()
  expect(check('All', 'Commodity')).toBeChecked()
})

it('removes a selected province with its chip and leaves the other filters', async () => {
  const { onApply } = open({ ...empty, region: ['Central'], province: ['Bangkok', 'Chiang Mai'] })
  const chips = within(screen.getByRole('list', { name: 'Selected provinces' }))
  expect(chips.getAllByRole('listitem').map((item) => item.textContent)).toEqual(['Bangkok', 'Chiang Mai'])
  await userEvent.click(screen.getByRole('button', { name: 'Remove Bangkok' }))
  expect(onApply).toHaveBeenCalledExactlyOnceWith('region=Central&province=Chiang+Mai')
})

it('shows no province chips without a selected province', () => {
  open()
  expect(screen.queryByRole('list', { name: 'Selected provinces' })).not.toBeInTheDocument()
})

it('shows no clear link when nothing is applied', () => {
  open()
  expect(screen.queryByRole('link', { name: 'Clear filters' })).not.toBeInTheDocument()
})

it('applies a valid date at once, rejects an inverted range without applying it, and recovers when corrected', async () => {
  const { onApply } = open()
  const user = userEvent.setup()
  const dates = pill('Date range: All time')
  expect(dates).toHaveTextContent('All time')
  expect(dates).toHaveAccessibleName('Date range: All time')
  await user.click(dates)
  await user.type(screen.getByLabelText('Collected from'), '31/05/2026')
  expect(onApply).toHaveBeenLastCalledWith('from=2026-05-31')
  onApply.mockClear()
  await user.type(screen.getByLabelText('Collected through'), '01/05/2026')
  expect(screen.getByRole('alert')).toHaveTextContent('Check the dashboard filters and collection dates.')
  expect(onApply).not.toHaveBeenCalled()
  await user.clear(screen.getByLabelText('Collected from'))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(onApply).toHaveBeenCalledExactlyOnceWith('to=2026-05-01')
})

it('drops an unapplied draft and the alert when the applied dates change from outside', async () => {
  const { onApply, view } = open()
  const user = userEvent.setup()
  await user.click(pill('Date range: All time'))
  await user.type(screen.getByLabelText('Collected from'), '31/05/2026')
  await user.type(screen.getByLabelText('Collected through'), '01/05/2026')
  expect(screen.getByRole('alert')).toBeVisible()
  view.rerender(tree({ ...empty, province: ['Bangkok'], from: '2026-05-02' }, onApply, choices))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(screen.getByLabelText('Collected from')).toHaveValue('02/05/2026')
  expect(screen.getByLabelText('Collected through')).toHaveValue('')
})

it.each([
  [{ from: '2026-05-02' }, '02/05/2026 — …'],
  [{ to: '2026-05-31' }, '… — 31/05/2026'],
  [{ from: '2026-05-31', to: '2026-05-31' }, '31/05/2026 — 31/05/2026'],
])('shows the applied date range %j on the trigger', (range, text) => {
  open({ ...empty, ...range })
  expect(pill(`Date range: ${text}`)).toHaveTextContent(text)
  expect(pill(`Date range: ${text}`)).toHaveAccessibleName(`Date range: ${text}`)
})

it('derives quarter shortcuts from the API date range, applies them at once and clears only the dates when deselected', async () => {
  const { onApply } = open({ ...empty, region: ['Central'], from: '2026-01-01', to: '2026-03-31' }, {
    ...choices, date_range: { from: '2025-10-22', to: '2026-05-31' },
  })
  const user = userEvent.setup()
  const quarter = pill('Filter by Quarter: 2026 Q1')
  expect(quarter).toHaveTextContent('2026 Q1')
  expect(quarter).toHaveAccessibleName('Filter by Quarter: 2026 Q1')
  await user.click(quarter)
  const group = within(screen.getByRole('group', { name: 'Quarter' }))
  expect(group.getAllByRole('radio').map((item) => item.parentElement?.textContent)).toEqual(['All', '2026 Q1', '2026 Q2', '2025 Q4'])
  await user.click(radio('2025 Q4'))
  expect(onApply).toHaveBeenLastCalledWith('region=Central&from=2025-10-01&to=2025-12-31')
  expect(pill('Date range: 01/01/2026 — 31/03/2026')).toHaveTextContent('01/01/2026 — 31/03/2026')
  expect(quarter).toHaveAccessibleName('Filter by Quarter: 2025 Q4')
  await user.click(quarter)
  await user.click(group.getByRole('radio', { name: 'All' }))
  expect(onApply).toHaveBeenLastCalledWith('region=Central')
  expect(quarter).toHaveAccessibleName('Filter by Quarter')
})

it('keeps direct criteria available while choices are loading and hides quarters', () => {
  render(tree({ ...empty, region: ['Central'] }, vi.fn()))
  expect(pill('Filter by Region: Central')).toHaveTextContent('Central')
  expect(screen.queryByLabelText('Filter by Quarter')).not.toBeInTheDocument()
  expect(pill('Date range: All time')).toHaveTextContent('All time')
})

it('shows both date fields as dd/mm/yyyy with a calendar button and applies a picked date as ISO', async () => {
  const { onApply } = open({ ...empty, from: '2026-05-02' })
  await userEvent.click(pill('Date range: 02/05/2026 — …'))
  const from = screen.getByLabelText('Collected from')
  expect(from).toHaveValue('02/05/2026')
  expect(from).toHaveAttribute('placeholder', 'dd/mm/yyyy')
  expect(screen.getAllByRole('button', { name: 'Open calendar' })).toHaveLength(2)
  await userEvent.click(screen.getAllByRole('button', { name: 'Open calendar' })[0] as HTMLElement)
  await userEvent.click(screen.getByRole('button', { name: 'Saturday, 9 May 2026' }))
  expect(from).toHaveValue('09/05/2026')
  expect(onApply).toHaveBeenCalledExactlyOnceWith('from=2026-05-09')
})

it('closes a popover with Escape and labels the pills in Thai', async () => {
  const onApply = vi.fn()
  render(<MemoryRouter><LocaleContext value={{ locale: 'th', setLocale: () => undefined }}>
    <DashboardFilters criteria={empty} options={choices} onApply={onApply} />
  </LocaleContext></MemoryRouter>)
  const user = userEvent.setup()
  expect(screen.getByRole('form', { name: 'ตัวกรองแดชบอร์ด' })).toBeVisible()
  const region = screen.getByLabelText('กรองตาม ภูมิภาค')
  await user.click(region)
  expect(region.closest('details')).toHaveAttribute('open')
  await user.keyboard('{Escape}')
  expect(region.closest('details')).not.toHaveAttribute('open')
  expect(region).toHaveFocus()
  expect(screen.getByLabelText('ช่วงวันที่: ทุกช่วงเวลา')).toHaveAccessibleName('ช่วงวันที่: ทุกช่วงเวลา')
})

it('never submits the form natively', () => {
  const { onApply } = open()
  expect(fireEvent.submit(screen.getByRole('form', { name: 'Dashboard Filters' }))).toBe(false)
  expect(onApply).not.toHaveBeenCalled()
})
