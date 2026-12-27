import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, MemoryRouter, useNavigate, useSearchParams } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import { LocaleContext, type Locale } from '../../shared/i18n/locale'
import { DashboardFilters } from './DashboardFilters'
import { parseDashboardCriteria } from './dashboardCriteria'
import fixture from './__fixtures__/response.json'

const choices = fixture.sections.filter_options
const withQuarters = { ...choices, date_range: { from: '2025-10-22', to: '2026-05-31' } }

let slow: Promise<void> | undefined

// While set, a navigation stays on its way, as on a page that takes long to render.
function slowPage() {
  let arrive = () => {}
  slow = new Promise<void>((resolve) => { arrive = resolve })
  return () => act(async () => {
    slow = undefined
    arrive()
  })
}

afterEach(() => { slow = undefined })

function Host({ options, onApply }: { options: typeof choices | undefined; onApply: (query: string) => void }) {
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const { criteria, valid } = parseDashboardCriteria(params)
  if (slow) throw slow
  return <>
    <DashboardFilters criteria={criteria} valid={valid} options={options}
      onApply={(query) => { onApply(query); setParams(query) }} />
    <output aria-label="address">{params.toString()}</output>
    <Link to="/dashboard?province=Bangkok&from=2026-05-02">Elsewhere</Link>
    <button type="button" onClick={() => { void navigate(-1) }}>Back</button>
  </>
}

/** Opens the page on the last of these queries, in a real router: a filter counts as applied once it is in the address. */
function open(queries: string | string[] = '', { options = choices, locale = 'en' }: { options?: typeof choices | null; locale?: Locale } = {}) {
  const onApply = vi.fn<(query: string) => void>()
  render(
    <MemoryRouter initialEntries={[queries].flat().map((query) => '/dashboard?' + query)}>
      <LocaleContext value={{ locale, setLocale: () => undefined }}><Host options={options ?? undefined} onApply={onApply} /></LocaleContext>
    </MemoryRouter>,
  )
  return { onApply, address: () => screen.getByRole('status', { name: 'address' }).textContent }
}
const pill = (label: string) => screen.getByLabelText(label)
const radio = (name: string) => screen.getByRole('radio', { name, hidden: true })
const check = (name: string, group = 'Region') =>
  within(screen.getByRole('group', { name: group, hidden: true })).getByRole('checkbox', { name, hidden: true })

it('ticks regions immediately, keeps the popover open, shows the count and keeps the provinces', async () => {
  const { onApply } = open('region=Central&province=Chiang+Mai')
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
  expect(region).toHaveTextContent('Region 2')
  expect(region).toHaveAccessibleName('Filter by Region 2: Central, Northern')
  expect(screen.getByText('2')).toHaveClass('ws-choice-count')
  await user.click(check('Central'))
  expect(onApply).toHaveBeenLastCalledWith('region=Northern&province=Chiang+Mai')
  expect(screen.queryByRole('button', { name: 'Apply filters' })).not.toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Clear filters' })).toHaveAttribute('href', '/dashboard')
})

it('clears a field with All, applies each commodity immediately and closes on Escape', async () => {
  const { onApply } = open('region=Central&region=Northern&sub_type=Rice')
  const user = userEvent.setup()
  await user.click(pill('Filter by Commodity: Rice'))
  await user.click(check('Maize', 'Commodity'))
  expect(onApply).toHaveBeenLastCalledWith('region=Central&region=Northern&sub_type=Maize&sub_type=Rice')
  await user.click(pill('Filter by Region 2: Central, Northern'))
  await user.click(within(screen.getByRole('group', { name: 'Region' })).getByRole('checkbox', { name: 'All' }))
  expect(onApply).toHaveBeenLastCalledWith('sub_type=Maize&sub_type=Rice')
  expect(pill('Filter by Region').closest('details')).toHaveAttribute('open')
  await user.keyboard('{Escape}')
  expect(pill('Filter by Region').closest('details')).not.toHaveAttribute('open')
})

it('keeps a value that is missing from the loaded options and ticks All when nothing is selected', () => {
  open('region=Southern', { options: { ...choices, regions: [] } })
  expect(pill('Filter by Region: Southern')).toHaveTextContent('Southern')
  expect(pill('Filter by Region: Southern')).toHaveAccessibleName('Filter by Region: Southern')
  expect(check('Southern')).toBeChecked()
  expect(check('All')).not.toBeChecked()
  expect(check('All', 'Commodity')).toBeChecked()
})

it('removes a selected province with its chip and leaves the other filters', async () => {
  const { onApply } = open('region=Central&province=Bangkok&province=Chiang+Mai')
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
  open()
  const user = userEvent.setup()
  await user.click(pill('Date range: All time'))
  await user.type(screen.getByLabelText('Collected from'), '31/05/2026')
  await user.type(screen.getByLabelText('Collected through'), '01/05/2026')
  expect(screen.getByRole('alert')).toBeVisible()
  fireEvent.click(screen.getByRole('link', { name: 'Elsewhere' })) // no press beside the pop-up, which would close it
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(screen.getByLabelText('Collected from')).toHaveValue('02/05/2026')
  expect(screen.getByLabelText('Collected from')).toBeVisible()
  expect(screen.getByLabelText('Collected through')).toHaveValue('')
})

it.each([
  ['from=2026-05-02', '02/05/2026 — …'],
  ['to=2026-05-31', '… — 31/05/2026'],
  ['from=2026-05-31&to=2026-05-31', '31/05/2026 — 31/05/2026'],
])('shows the applied date range %s on the trigger', (query, text) => {
  open(query)
  expect(pill(`Date range: ${text}`)).toHaveTextContent(text)
  expect(pill(`Date range: ${text}`)).toHaveAccessibleName(`Date range: ${text}`)
})

it('derives quarter shortcuts from the API date range, applies them at once and clears only the dates when deselected', async () => {
  const { onApply } = open('region=Central&from=2026-01-01&to=2026-03-31', { options: withQuarters })
  const user = userEvent.setup()
  const quarter = pill('Filter by Quarter: 2026 Q1')
  expect(quarter).toHaveTextContent('2026 Q1')
  expect(quarter).toHaveAccessibleName('Filter by Quarter: 2026 Q1')
  await user.click(quarter)
  const group = within(screen.getByRole('group', { name: 'Quarter' }))
  expect(group.getAllByRole('radio').map((item) => item.parentElement?.textContent)).toEqual(['All', '2026 Q1', '2026 Q2', '2025 Q4'])
  await user.click(radio('2025 Q4'))
  expect(onApply).toHaveBeenLastCalledWith('region=Central&from=2025-10-01&to=2025-12-31')
  expect(pill('Date range: 01/10/2025 — 31/12/2025')).toHaveTextContent('01/10/2025 — 31/12/2025')
  expect(quarter).toHaveAccessibleName('Filter by Quarter: 2025 Q4')
  await user.click(quarter)
  await user.click(group.getByRole('radio', { name: 'All' }))
  expect(onApply).toHaveBeenLastCalledWith('region=Central')
  expect(quarter).toHaveAccessibleName('Filter by Quarter')
})

it('keeps direct criteria available while choices are loading and hides quarters', () => {
  open('region=Central', { options: null })
  expect(pill('Filter by Region: Central')).toHaveTextContent('Central')
  expect(screen.queryByLabelText('Filter by Quarter')).not.toBeInTheDocument()
  expect(pill('Date range: All time')).toHaveTextContent('All time')
})

it('shows both date fields as dd/mm/yyyy with a calendar button and applies a picked date as ISO', async () => {
  const { onApply } = open('from=2026-05-02')
  await userEvent.click(pill('Date range: 02/05/2026 — …'))
  const from = screen.getByLabelText('Collected from')
  expect(from).toHaveValue('02/05/2026')
  expect(from).toHaveAttribute('placeholder', 'dd/mm/yyyy')
  expect(screen.getByRole('button', { name: 'Open calendar Collected from' })).toBeVisible()
  expect(screen.getByRole('button', { name: 'Open calendar Collected through' })).toBeVisible()
  await userEvent.click(screen.getByRole('button', { name: 'Open calendar Collected from' }))
  await userEvent.click(screen.getByRole('button', { name: 'Saturday, 9 May 2026' }))
  expect(from).toHaveValue('09/05/2026')
  expect(onApply).toHaveBeenCalledExactlyOnceWith('from=2026-05-09')
})

it('closes a popover with Escape and labels the pills in Thai', async () => {
  open('', { locale: 'th' })
  const user = userEvent.setup()
  expect(screen.getByRole('form', { name: 'ตัวกรองแดชบอร์ด' })).toBeVisible()
  const region = screen.getByLabelText('กรองตาม ภูมิภาค')
  await user.click(region)
  expect(region.closest('details')).toHaveAttribute('open')
  await user.keyboard('{Escape}')
  expect(region.closest('details')).not.toHaveAttribute('open')
  expect(region).toHaveFocus()
  expect(screen.getByLabelText('ช่วงวันที่: ทุกช่วงเวลา')).toHaveAccessibleName('ช่วงวันที่: ทุกช่วงเวลา')
  await user.click(screen.getByLabelText('ช่วงวันที่: ทุกช่วงเวลา'))
  expect(screen.getByRole('button', { name: 'เปิดปฏิทิน วันที่เก็บตั้งแต่' })).toBeVisible()
  expect(screen.getByRole('button', { name: 'เปิดปฏิทิน วันที่เก็บถึง' })).toBeVisible()
})

it('never submits the form natively', () => {
  const { onApply } = open()
  expect(fireEvent.submit(screen.getByRole('form', { name: 'Dashboard Filters' }))).toBe(false)
  expect(onApply).not.toHaveBeenCalled()
})

const dateBox = (name: string) => screen.getByRole('textbox', { name, hidden: true })

it('applies region, commodity and province-chip changes with the last applied dates while a refused range stays in the boxes', async () => {
  const { onApply, address } = open('region=Central&province=Bangkok&from=2026-05-01')
  const user = userEvent.setup()
  await user.click(pill('Date range: 01/05/2026 — …'))
  await user.type(screen.getByLabelText('Collected through'), '01042026')
  expect(screen.getByRole('textbox', { name: 'Collected through' })).toHaveValue('01/04/2026')
  expect(screen.getByRole('alert')).toHaveTextContent('Check the dashboard filters and collection dates.')
  expect(onApply).not.toHaveBeenCalled()

  await user.click(pill('Filter by Region: Central'))
  await user.click(check('Northern'))
  expect(onApply).toHaveBeenLastCalledWith('region=Central&region=Northern&province=Bangkok&from=2026-05-01')
  expect(address()).toBe('region=Central&region=Northern&province=Bangkok&from=2026-05-01')

  await user.click(pill('Filter by Commodity'))
  await user.click(check('Maize', 'Commodity'))
  expect(onApply).toHaveBeenLastCalledWith('region=Central&region=Northern&province=Bangkok&sub_type=Maize&from=2026-05-01')
  expect(address()).toBe('region=Central&region=Northern&province=Bangkok&sub_type=Maize&from=2026-05-01')

  await user.click(screen.getByRole('button', { name: 'Remove Bangkok' }))
  expect(onApply).toHaveBeenLastCalledWith('region=Central&region=Northern&sub_type=Maize&from=2026-05-01')
  expect(address()).toBe('region=Central&region=Northern&sub_type=Maize&from=2026-05-01')

  expect(dateBox('Collected from')).toHaveValue('01/05/2026')
  expect(dateBox('Collected through')).toHaveValue('01/04/2026')
  expect(screen.getAllByRole('alert')).toHaveLength(1)
  expect(screen.getByRole('alert')).toHaveTextContent('Check the dashboard filters and collection dates.')
})

it('never leaves a refused range or its warning behind after Clear filters, even when Clear is still on its way', async () => {
  const { address } = open('region=Central')
  const user = userEvent.setup()
  const finish = slowPage()
  await user.click(pill('Date range: All time'))
  await user.type(screen.getByLabelText('Collected from'), '31052026')
  expect(screen.getByLabelText('Collected from')).toHaveValue('31/05/2026')
  expect(address()).toBe('region=Central')
  expect(pill('Date range: 31/05/2026 — …')).toHaveTextContent('31/05/2026 — …')

  await user.type(screen.getByLabelText('Collected through'), '01052026')
  expect(screen.getByRole('alert')).toHaveTextContent('Check the dashboard filters and collection dates.')

  await user.click(screen.getByRole('link', { name: 'Clear filters' }))
  expect(address()).toBe('region=Central')
  await finish()
  expect(address()).toBe('')
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(screen.getByLabelText('Date range: All time')).toHaveAccessibleName('Date range: All time')
  expect(dateBox('Collected from')).toHaveValue('')
  expect(dateBox('Collected through')).toHaveValue('')

  await user.click(pill('Filter by Region'))
  await user.click(check('Northern'))
  expect(address()).toBe('region=Northern')
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(dateBox('Collected from')).toHaveValue('')
  expect(dateBox('Collected through')).toHaveValue('')
})

it('follows Back to the URL dates after an unapplied refused range, also across a slow navigation', async () => {
  const { onApply, address } = open(['', 'from=2026-05-31'])
  const user = userEvent.setup()
  await user.click(pill('Date range: 31/05/2026 — …'))
  await user.type(screen.getByLabelText('Collected through'), '01052026')
  expect(screen.getByRole('textbox', { name: 'Collected through' })).toHaveValue('01/05/2026')
  expect(screen.getByRole('alert')).toBeVisible()

  const finish = slowPage()
  await user.click(screen.getByRole('button', { name: 'Back' }))
  expect(address()).toBe('from=2026-05-31')
  await finish()

  expect(address()).toBe('')
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(dateBox('Collected from')).toHaveValue('')
  expect(dateBox('Collected through')).toHaveValue('')

  await user.click(pill('Date range: All time'))
  await user.type(screen.getByLabelText('Collected from'), '05062026')
  expect(onApply).toHaveBeenLastCalledWith('from=2026-06-05')
  expect(address()).toBe('from=2026-06-05')
  expect(screen.getByLabelText('Collected from')).toHaveValue('05/06/2026')
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

it('lets a quarter replace a refused range and removes the warning and stale draft in its boxes', async () => {
  const { onApply } = open('from=2026-05-31', { options: withQuarters })
  const user = userEvent.setup()
  await user.click(pill('Date range: 31/05/2026 — …'))
  await user.type(screen.getByLabelText('Collected through'), '01052026')
  expect(screen.getByRole('alert')).toBeVisible()
  expect(screen.getByLabelText('Filter by Quarter')).toHaveAccessibleName('Filter by Quarter')

  await user.click(pill('Filter by Quarter'))
  await user.click(radio('2025 Q4'))
  expect(onApply).toHaveBeenLastCalledWith('from=2025-10-01&to=2025-12-31')
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(pill('Filter by Quarter: 2025 Q4')).toHaveAccessibleName('Filter by Quarter: 2025 Q4')
  expect(dateBox('Collected from')).toHaveValue('01/10/2025')
  expect(dateBox('Collected through')).toHaveValue('31/12/2025')
})

it.each([
  { label: 'Collected from', cut: '01/10/202', quarter: '2025 Q4', query: 'from=2025-10-01&to=2025-12-31', boxes: ['01/10/2025', '31/12/2025'] },
  { label: 'Collected through', cut: '31/03/202', quarter: '2026 Q1', query: 'from=2026-01-01&to=2026-03-31', boxes: ['01/01/2026', '31/03/2026'] },
])('lets a quarter replace a text that is no date, though "$label" stays the same', async ({ label, cut, quarter, query, boxes }) => {
  const { address } = open('from=2025-10-01&to=2026-03-31', { options: withQuarters })
  const user = userEvent.setup()
  await user.click(pill('Date range: 01/10/2025 — 31/03/2026'))
  await user.type(screen.getByLabelText(label), '{Backspace}')
  await user.click(pill('Filter by Quarter'))
  expect(dateBox(label)).toHaveValue(cut)
  expect(screen.getByText('Enter a real date as dd/mm/yyyy.')).toHaveRole('alert')

  await user.click(radio(quarter))
  expect(address()).toBe(query)
  expect(dateBox('Collected from')).toHaveValue(boxes[0])
  expect(dateBox('Collected through')).toHaveValue(boxes[1])
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

it('builds a second filter change on what was already sent while its navigation is still on its way', async () => {
  const { onApply, address } = open()
  const user = userEvent.setup()
  const finish = slowPage()
  await user.click(pill('Filter by Region'))
  await user.click(check('Northern'))
  expect(onApply).toHaveBeenLastCalledWith('region=Northern')
  expect(address()).toBe('')
  expect(check('Northern')).toBeChecked()

  await user.click(pill('Filter by Commodity'))
  await user.click(check('Maize', 'Commodity'))
  expect(onApply).toHaveBeenLastCalledWith('region=Northern&sub_type=Maize')
  expect(address()).toBe('')
  await finish()
  expect(address()).toBe('region=Northern&sub_type=Maize')
})

it('shows the warning exactly while the range in the boxes is refused, in Thai too', async () => {
  const { onApply, address } = open('', { locale: 'th' })
  const user = userEvent.setup()
  await user.click(pill('ช่วงวันที่: ทุกช่วงเวลา'))
  await user.type(screen.getByLabelText('วันที่เก็บตั้งแต่'), '31052026')
  expect(address()).toBe('from=2026-05-31')
  await user.type(screen.getByLabelText('วันที่เก็บถึง'), '01052026')
  expect(screen.getByRole('alert')).toHaveTextContent('ตรวจสอบตัวกรองและช่วงวันที่เก็บตัวอย่าง')

  await user.clear(screen.getByLabelText('วันที่เก็บถึง'))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  await user.type(screen.getByLabelText('วันที่เก็บถึง'), '05062026')
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(onApply).toHaveBeenLastCalledWith('from=2026-05-31&to=2026-06-05')
  expect(address()).toBe('from=2026-05-31&to=2026-06-05')
})

it('empties a text that is no date on Clear filters, and says until then that it is none', async () => {
  const { onApply, address } = open('region=Central')
  const user = userEvent.setup()
  await user.click(pill('Date range: All time'))
  await user.type(dateBox('Collected from'), '31022026')
  await user.click(dateBox('Collected through'))
  expect(screen.getByRole('alert')).toHaveTextContent('Enter a real date as dd/mm/yyyy.')
  expect(onApply).not.toHaveBeenCalled()

  await user.click(screen.getByRole('link', { name: 'Clear filters' }))
  expect(address()).toBe('')
  expect(dateBox('Collected from')).toHaveValue('')
  expect(screen.queryByText('Enter a real date as dd/mm/yyyy.')).not.toBeInTheDocument()
})

it.each([
  ['Escape', async (user: ReturnType<typeof userEvent.setup>) => { await user.keyboard('{Escape}') }],
  ['a press beside it', async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(screen.getByRole('button', { name: 'Back' }))
  }],
  ['Tab out of the last field', async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(screen.getByRole('button', { name: 'Open calendar Collected through' }))
    await user.tab()
  }],
] as const)('keeps a hint under the bar after %s closes a date that is no date, and leaves the last applied dates', async (_way, leave) => {
  const { onApply, address } = open('from=2026-05-02')
  const user = userEvent.setup()
  const dates = pill('Date range: 02/05/2026 — …')
  await user.click(dates)
  await user.type(screen.getByLabelText('Collected from'), '{Control>}a{/Control}31022026')
  expect(onApply).not.toHaveBeenCalled()
  await leave(user)
  expect(dates.closest('details')).not.toHaveAttribute('open')
  expect(screen.getByText('Check the dashboard filters and collection dates.')).toHaveRole('alert')
  expect(screen.getByText('Check the dashboard filters and collection dates.')).toHaveClass('db-filters-alert')
  expect(address()).toBe('from=2026-05-02')
  expect(pill('Date range: 02/05/2026 — …')).toHaveAccessibleName('Date range: 02/05/2026 — …')
  if (_way === 'Escape') expect(dates).toHaveFocus()
  if (_way === 'a press beside it') expect(screen.getByRole('button', { name: 'Back' })).toHaveFocus()
  if (_way === 'Tab out of the last field') expect(pill('Filter by Commodity')).toHaveFocus()

  await user.click(dates)
  expect(dates.closest('details')).toHaveAttribute('open')
  expect(screen.getByLabelText('Collected from')).toHaveValue('31/02/2026')
  await user.clear(screen.getByLabelText('Collected from'))
  await user.type(screen.getByLabelText('Collected from'), '09052026')
  expect(onApply).toHaveBeenLastCalledWith('from=2026-05-09')
  await user.keyboard('{Escape}')
  expect(screen.queryByText('Check the dashboard filters and collection dates.')).not.toBeInTheDocument()
})

it('drops the closed-date hint when the text is emptied or the filters are cleared, in Thai too', async () => {
  const { address } = open('region=Central', { locale: 'th' })
  const user = userEvent.setup()
  const dates = pill('ช่วงวันที่: ทุกช่วงเวลา')
  await user.click(dates)
  await user.type(screen.getByLabelText('วันที่เก็บตั้งแต่'), '31022026')
  await user.keyboard('{Escape}')
  expect(dates).toHaveFocus()
  expect(screen.getByText('ตรวจสอบตัวกรองและช่วงวันที่เก็บตัวอย่าง')).toHaveRole('alert')

  await user.click(dates)
  await user.clear(screen.getByLabelText('วันที่เก็บตั้งแต่'))
  await user.keyboard('{Escape}')
  expect(screen.queryByText('ตรวจสอบตัวกรองและช่วงวันที่เก็บตัวอย่าง')).not.toBeInTheDocument()

  await user.click(dates)
  await user.type(screen.getByLabelText('วันที่เก็บตั้งแต่'), '31022026')
  await user.keyboard('{Escape}')
  expect(screen.getByText('ตรวจสอบตัวกรองและช่วงวันที่เก็บตัวอย่าง')).toBeVisible()
  await user.click(screen.getByRole('link', { name: 'ล้างตัวกรอง' }))
  expect(address()).toBe('')
  expect(screen.queryByText('ตรวจสอบตัวกรองและช่วงวันที่เก็บตัวอย่าง')).not.toBeInTheDocument()
  expect(dateBox('วันที่เก็บตั้งแต่')).toHaveValue('')
})

it('leaves the warning to the page while the address itself cannot be used', async () => {
  open('from=2026-05-31&from=2026-05-30')
  const user = userEvent.setup()
  await user.click(pill('Date range: 31/05/2026 — …'))
  await user.type(dateBox('Collected through'), '01042026')
  expect(dateBox('Collected through')).toHaveValue('01/04/2026')
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

it('applies other filters beside dates in the address that cannot be used', async () => {
  const { address } = open('from=2026-05-31&to=2026-05-01')
  const user = userEvent.setup()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  await user.click(pill('Filter by Region'))
  await user.click(check('Northern'))
  expect(address()).toBe('region=Northern&from=2026-05-31&to=2026-05-01')
  expect(check('Northern')).toBeChecked()
})

const quarterRadio = (name: string) =>
  within(screen.getByRole('group', { name: 'Quarter', hidden: true })).getByRole('radio', { name, hidden: true })

it('steps through quarters with arrow keys while open and focused on the checked radio, closing only on Enter or Escape', async () => {
  const { onApply, address } = open('region=Central&from=2026-01-01&to=2026-03-31', { options: withQuarters })
  const user = userEvent.setup()
  const quarter = pill('Filter by Quarter: 2026 Q1')
  await user.click(quarter)
  const details = quarter.closest('details')
  expect(details).toHaveAttribute('open')

  act(() => quarterRadio('2026 Q1').focus())
  expect(quarterRadio('2026 Q1')).toHaveFocus()

  await user.keyboard('{ArrowDown}')
  expect(details).toHaveAttribute('open')
  expect(quarterRadio('2026 Q2')).toBeChecked()
  expect(quarterRadio('2026 Q2')).toHaveFocus()
  expect(onApply).toHaveBeenLastCalledWith('region=Central&from=2026-04-01&to=2026-06-30')
  expect(address()).toBe('region=Central&from=2026-04-01&to=2026-06-30')

  await user.keyboard('{ArrowDown}')
  expect(details).toHaveAttribute('open')
  expect(quarterRadio('2025 Q4')).toBeChecked()
  expect(quarterRadio('2025 Q4')).toHaveFocus()
  expect(onApply).toHaveBeenLastCalledWith('region=Central&from=2025-10-01&to=2025-12-31')

  await user.keyboard('{ArrowUp}')
  expect(details).toHaveAttribute('open')
  expect(quarterRadio('2026 Q2')).toBeChecked()
  expect(quarterRadio('2026 Q2')).toHaveFocus()

  await user.keyboard('{ArrowLeft}')
  expect(details).toHaveAttribute('open')
  expect(quarterRadio('2026 Q1')).toBeChecked()
  expect(quarterRadio('2026 Q1')).toHaveFocus()

  await user.keyboard('{ArrowUp}')
  expect(details).toHaveAttribute('open')
  expect(quarterRadio('All')).toBeChecked()
  expect(quarterRadio('All')).toHaveFocus()
  expect(onApply).toHaveBeenLastCalledWith('region=Central')

  const callsBeforeEnter = onApply.mock.calls.length
  expect(fireEvent.keyDown(quarterRadio('All'), { key: 'Enter' })).toBe(false)
  expect(details).not.toHaveAttribute('open')
  expect(quarter).toHaveFocus()

  // Enter through user-event also closes without applying or submitting anything.
  await user.click(quarter)
  act(() => quarterRadio('All').focus())
  await user.keyboard('{Enter}')
  expect(details).not.toHaveAttribute('open')
  expect(quarter).toHaveFocus()
  expect(onApply).toHaveBeenCalledTimes(callsBeforeEnter)
  expect(address()).toBe('region=Central')
  expect(quarter).toHaveAccessibleName('Filter by Quarter')

  await user.click(quarter)
  act(() => quarterRadio('2026 Q1').focus())
  await user.keyboard('{ArrowDown}')
  expect(details).toHaveAttribute('open')
  expect(quarterRadio('2026 Q2')).toBeChecked()
  const callsBeforeEscape = onApply.mock.calls.length
  await user.keyboard('{Escape}')
  expect(details).not.toHaveAttribute('open')
  expect(quarter).toHaveFocus()
  expect(onApply).toHaveBeenCalledTimes(callsBeforeEscape)
})

it('closes the quarter popover on a pointer pick of the input, label text, chosen quarter or touch and focuses the trigger', async () => {
  const { onApply } = open('from=2026-01-01&to=2026-03-31', { options: withQuarters })
  const user = userEvent.setup()
  const quarter = pill('Filter by Quarter: 2026 Q1')
  const details = quarter.closest('details')

  await user.click(quarter)
  await user.click(screen.getByText('2025 Q4', { selector: 'label' }))
  expect(onApply).toHaveBeenCalledExactlyOnceWith('from=2025-10-01&to=2025-12-31')
  expect(details).not.toHaveAttribute('open')
  expect(quarter).toHaveFocus()
  expect(quarter).toHaveAccessibleName('Filter by Quarter: 2025 Q4')

  onApply.mockClear()
  await user.click(quarter)
  await user.click(quarterRadio('2025 Q4'))
  expect(details).not.toHaveAttribute('open')
  expect(quarter).toHaveFocus()

  await user.click(quarter)
  await user.click(screen.getByText('2025 Q4', { selector: 'label' }))
  expect(details).not.toHaveAttribute('open')
  expect(quarter).toHaveFocus()

  await user.click(quarter)
  await user.pointer({ keys: '[TouchA]', target: quarterRadio('2026 Q2') })
  expect(onApply).toHaveBeenCalledWith('from=2026-04-01&to=2026-06-30')
  expect(details).not.toHaveAttribute('open')
  expect(quarter).toHaveFocus()

  await user.click(quarter)
  await user.pointer({ keys: '[TouchA]', target: screen.getByText('2026 Q2', { selector: 'label' }) })
  expect(details).not.toHaveAttribute('open')
  expect(quarter).toHaveFocus()
})

it('keeps the quarter list open for a click without a pointer, as assistive technology sends it', async () => {
  const { onApply } = open('from=2026-01-01&to=2026-03-31', { options: withQuarters })
  const quarter = pill('Filter by Quarter: 2026 Q1')
  const user = userEvent.setup()
  await user.click(quarter)
  fireEvent.click(quarterRadio('2026 Q2'))
  expect(onApply).toHaveBeenCalledExactlyOnceWith('from=2026-04-01&to=2026-06-30')
  expect(quarter.closest('details')).toHaveAttribute('open')

  // Also after a pick with the pointer, which closed it.
  await user.click(quarterRadio('2026 Q1'))
  expect(quarter.closest('details')).not.toHaveAttribute('open')
  await user.click(quarter)
  fireEvent.click(quarterRadio('2025 Q4'))
  expect(onApply).toHaveBeenLastCalledWith('from=2025-10-01&to=2025-12-31')
  expect(quarter.closest('details')).toHaveAttribute('open')
})

it('does not treat an arrow key after an uncompleted pointer press on the quarter list as a pointer pick', async () => {
  open('from=2026-01-01&to=2026-03-31', { options: withQuarters })
  const user = userEvent.setup()
  const quarter = pill('Filter by Quarter: 2026 Q1')
  const details = quarter.closest('details')
  await user.click(quarter)

  fireEvent.pointerDown(quarterRadio('2026 Q2'))
  act(() => quarterRadio('2026 Q1').focus())
  await user.keyboard('{ArrowDown}')
  expect(details).toHaveAttribute('open')
  expect(quarterRadio('2026 Q2')).toBeChecked()
  expect(quarterRadio('2026 Q2')).toHaveFocus()
})

it('applies consecutive quarter arrow steps while a navigation is still on its way, then closes on Enter', async () => {
  const { onApply, address } = open('region=Central&from=2026-01-01&to=2026-03-31', { options: withQuarters })
  const user = userEvent.setup()
  const quarter = pill('Filter by Quarter: 2026 Q1')
  await user.click(quarter)
  const details = quarter.closest('details')
  const finish = slowPage()
  act(() => quarterRadio('2026 Q1').focus())

  await user.keyboard('{ArrowDown}')
  expect(address()).toBe('region=Central&from=2026-01-01&to=2026-03-31')
  expect(details).toHaveAttribute('open')
  expect(quarterRadio('2026 Q2')).toBeChecked()
  expect(quarterRadio('2026 Q2')).toHaveFocus()

  await user.keyboard('{ArrowDown}')
  expect(details).toHaveAttribute('open')
  expect(quarterRadio('2025 Q4')).toBeChecked()
  expect(quarterRadio('2025 Q4')).toHaveFocus()
  expect(onApply).toHaveBeenLastCalledWith('region=Central&from=2025-10-01&to=2025-12-31')

  await finish()
  expect(address()).toBe('region=Central&from=2025-10-01&to=2025-12-31')
  expect(details).toHaveAttribute('open')
  expect(quarterRadio('2025 Q4')).toHaveFocus()

  await user.keyboard('{Enter}')
  expect(details).not.toHaveAttribute('open')
  expect(quarter).toHaveFocus()
  expect(address()).toBe('region=Central&from=2025-10-01&to=2025-12-31')
})
