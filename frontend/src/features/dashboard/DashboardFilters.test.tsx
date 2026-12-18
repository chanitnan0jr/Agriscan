import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { expect, it, vi } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import { DashboardFilters } from './DashboardFilters'
import fixture from './__fixtures__/response.json'

const empty = { region: '', province: '', sub_type: '', from: '', to: '' }
const choices = fixture.sections.filter_options
const tree = (criteria: typeof empty, onApply: (query: string) => void, options?: typeof choices) =>
  <MemoryRouter><LocaleProvider><DashboardFilters criteria={criteria} options={options} onApply={onApply} /></LocaleProvider></MemoryRouter>
function open(criteria = empty, options: typeof choices | undefined = choices) {
  const onApply = vi.fn()
  const view = render(tree(criteria, onApply, options))
  return { onApply, view }
}

it('collects selector changes as a draft and applies them together with Apply', async () => {
  const { onApply } = open({ ...empty, region: 'Central', province: 'Khon Kaen' })
  const province = screen.getByRole('combobox', { name: 'Province' })
  expect(province).toHaveValue('Khon Kaen')
  const region = screen.getByRole('combobox', { name: 'Region' })
  expect(within(region).getAllByRole('option').map((item) => item.textContent)).toEqual(['Region', 'Central', 'Northern'])
  await userEvent.selectOptions(province, 'Chiang Mai')
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Commodity' }), 'Rice')
  expect(onApply).not.toHaveBeenCalled()
  await userEvent.click(screen.getByRole('button', { name: 'Apply filters' }))
  expect(onApply).toHaveBeenCalledExactlyOnceWith('region=Central&province=Chiang+Mai&sub_type=Rice')
  expect(screen.getByRole('link', { name: 'Clear filters' })).toHaveAttribute('href', '/dashboard')
})

it('offers no clear link without applied criteria and drops an unapplied draft when the URL changes', async () => {
  const { onApply, view } = open()
  expect(screen.queryByRole('link', { name: 'Clear filters' })).not.toBeInTheDocument()
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Region' }), 'Northern')
  view.rerender(tree({ ...empty, province: 'Bangkok' }, onApply, choices))
  expect(screen.getByRole('combobox', { name: 'Region' })).toHaveValue('')
  expect(screen.getByRole('combobox', { name: 'Province' })).toHaveValue('Bangkok')
  expect(onApply).not.toHaveBeenCalled()
})

it('rejects an inverted date range until it is corrected and shows the applied range on the trigger', async () => {
  const { onApply } = open()
  const user = userEvent.setup()
  const dates = screen.getByLabelText('Date range')
  expect(dates).toHaveTextContent('All time')
  await user.click(dates)
  await user.type(screen.getByLabelText('Collected from'), '31/05/2026')
  await user.type(screen.getByLabelText('Collected through'), '01/05/2026')
  await user.click(screen.getByRole('button', { name: 'Apply filters' }))
  expect(screen.getByRole('alert')).toHaveTextContent('Check the dashboard filters and collection dates.')
  expect(onApply).not.toHaveBeenCalled()
  await user.clear(screen.getByLabelText('Collected from'))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Apply filters' }))
  expect(onApply).toHaveBeenCalledExactlyOnceWith('to=2026-05-01')
})

it.each([
  [{ from: '2026-05-02' }, '02/05/2026 – …'],
  [{ to: '2026-05-31' }, '… – 31/05/2026'],
  [{ from: '2026-05-31', to: '2026-05-31' }, '31/05/2026 – 31/05/2026'],
])('shows the applied date range %j on the trigger', (range, text) => {
  open({ ...empty, ...range })
  expect(screen.getByLabelText('Date range')).toHaveTextContent(text)
})

it('derives quarter shortcuts from the API date range and clears only the dates when deselected', async () => {
  const { onApply } = open({ ...empty, region: 'Central', from: '2026-01-01', to: '2026-03-31' }, {
    ...choices, date_range: { from: '2025-10-22', to: '2026-05-31' },
  })
  const quarter = screen.getByRole('combobox', { name: 'Quarter' })
  expect(quarter).toHaveValue('2026 Q1')
  expect(within(quarter).getAllByRole('option').map((item) => item.textContent)).toEqual(['Quarter', '2026 Q1', '2026 Q2', '2025 Q4'])
  await userEvent.selectOptions(quarter, '2025 Q4')
  expect(screen.getByLabelText('Collected from')).toHaveValue('01/10/2025')
  await userEvent.click(screen.getByRole('button', { name: 'Apply filters' }))
  expect(onApply).toHaveBeenLastCalledWith('region=Central&from=2025-10-01&to=2025-12-31')
  await userEvent.selectOptions(quarter, '')
  await userEvent.click(screen.getByRole('button', { name: 'Apply filters' }))
  expect(onApply).toHaveBeenLastCalledWith('region=Central')
})

it('keeps direct criteria available while choices are loading', () => {
  render(tree({ ...empty, region: 'Central' }, vi.fn()))
  expect(screen.getByRole('combobox', { name: 'Region' })).toHaveValue('Central')
  expect(screen.queryByRole('combobox', { name: 'Quarter' })).not.toBeInTheDocument()
  expect(screen.getByLabelText('Date range')).toHaveTextContent('All time')
})

it('shows both date fields as dd/mm/yyyy with a calendar button and applies a picked date as ISO', async () => {
  const { onApply } = open({ ...empty, from: '2026-05-02' })
  await userEvent.click(screen.getByLabelText('Date range'))
  const from = screen.getByLabelText('Collected from')
  expect(from).toHaveValue('02/05/2026')
  expect(from).toHaveAttribute('placeholder', 'dd/mm/yyyy')
  expect(screen.getAllByRole('button', { name: 'Open calendar' })).toHaveLength(2)
  await userEvent.click(screen.getAllByRole('button', { name: 'Open calendar' })[0] as HTMLElement)
  await userEvent.click(screen.getByRole('button', { name: 'Saturday, 9 May 2026' }))
  expect(from).toHaveValue('09/05/2026')
  await userEvent.click(screen.getByRole('button', { name: 'Apply filters' }))
  expect(onApply).toHaveBeenCalledExactlyOnceWith('from=2026-05-09')
})
