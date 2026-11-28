import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { expect, it, vi } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import { DashboardFilters } from './DashboardFilters'
import fixture from './__fixtures__/response.json'

const empty = { region: '', province: '', sub_type: '', from: '', to: '' }
const choices = fixture.sections.filter_options
function open(criteria = empty, options = choices) {
  const onApply = vi.fn()
  render(<MemoryRouter><LocaleProvider><DashboardFilters criteria={criteria} options={options} onApply={onApply} /></LocaleProvider></MemoryRouter>)
  return onApply
}

it('applies a legacy selector immediately and exposes a reset link', async () => {
  const apply = open({ ...empty, region: 'Central', province: 'Khon Kaen' })
  const province = screen.getByRole('combobox', { name: 'Province' })
  expect(province).toHaveValue('Khon Kaen')
  const region = screen.getByRole('combobox', { name: 'Region' })
  expect(within(region).getAllByRole('option').map((item) => item.textContent)).toEqual(['Region', 'Central', 'Northern'])
  expect(region).toHaveValue('Central')
  await userEvent.selectOptions(province, 'Chiang Mai')
  expect(apply).toHaveBeenCalledExactlyOnceWith('region=Central&province=Chiang+Mai')
  await userEvent.click(screen.getByRole('button', { name: 'Date range' }))
  const clear = screen.getByRole('link', { name: 'Clear filters' })
  expect(clear).toHaveAttribute('href', '/dashboard')
  await userEvent.click(clear)
  expect(screen.queryByRole('form')).not.toBeInTheDocument()
})

it('opens dates on demand, rejects invalid dates, and dismisses with Escape', async () => {
  const apply = open({ ...empty, from: '2026-05-31', to: '2026-05-01' })
  const user = userEvent.setup()
  const dates = screen.getByRole('button', { name: 'Date range' })
  expect(dates).toHaveTextContent('2026-05-31 – 2026-05-01')
  expect(dates).toHaveAttribute('aria-expanded', 'false')
  await user.click(dates)
  expect(dates).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByLabelText('Collected from')).toHaveFocus()
  await user.click(screen.getByRole('button', { name: 'Apply filters' }))
  expect(screen.getByRole('alert')).toHaveTextContent('Check the dashboard filters and collection dates.')
  expect(apply).not.toHaveBeenCalled()
  await user.keyboard('{Escape}')
  expect(dates).toHaveFocus()
  expect(screen.queryByRole('form')).not.toBeInTheDocument()
  await user.click(dates)
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  await user.clear(screen.getByLabelText('Collected from'))
  await user.click(screen.getByRole('button', { name: 'Apply filters' }))
  expect(apply).toHaveBeenCalledExactlyOnceWith('to=2026-05-01')
  expect(dates).toHaveAttribute('aria-expanded', 'false')
})

it('derives quarter shortcuts from the API date range and clears only dates when a quarter is deselected', async () => {
  const apply = open({ ...empty, region: 'Central', from: '2026-01-01', to: '2026-03-31' }, {
    ...choices, date_range: { from: '2025-10-22', to: '2026-05-31' },
  })
  const quarter = screen.getByRole('combobox', { name: 'Quarter' })
  expect(quarter).toHaveValue('2026 Q1')
  expect(within(quarter).getAllByRole('option').map((item) => item.textContent)).toEqual(['Quarter', '2026 Q1', '2026 Q2', '2025 Q4'])
  await userEvent.selectOptions(quarter, '2025 Q4')
  expect(apply).toHaveBeenLastCalledWith('region=Central&from=2025-10-01&to=2025-12-31')
  await userEvent.selectOptions(quarter, '')
  expect(apply).toHaveBeenLastCalledWith('region=Central')
})

it('keeps direct criteria available while choices are loading', () => {
  render(<MemoryRouter><LocaleProvider><DashboardFilters criteria={{ ...empty, region: 'Central' }} onApply={vi.fn()} /></LocaleProvider></MemoryRouter>)
  expect(screen.getByRole('combobox', { name: 'Region' })).toHaveValue('Central')
  expect(screen.queryByRole('combobox', { name: 'Quarter' })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Date range' })).toHaveTextContent('All time')
})

it('does not apply a partial date form and labels the unfiltered date range', async () => {
  const apply = open()
  const user = userEvent.setup()
  const dates = screen.getByRole('button', { name: 'Date range' })
  expect(dates).toHaveTextContent('All time')
  dates.focus()
  await user.keyboard('{Escape}')
  expect(dates).toHaveAttribute('aria-expanded', 'false')
  await user.click(dates)
  const from = screen.getByLabelText<HTMLInputElement>('Collected from')
  const to = screen.getByLabelText<HTMLInputElement>('Collected through')
  to.focus()
  from.disabled = true
  await user.click(screen.getByRole('button', { name: 'Apply filters' }))
  expect(apply).not.toHaveBeenCalled()
  from.disabled = false
  to.disabled = true
  await user.click(screen.getByRole('button', { name: 'Apply filters' }))
  expect(apply).not.toHaveBeenCalled()
  expect(screen.queryByRole('link', { name: 'Clear filters' })).not.toBeInTheDocument()
})

it.each([
  [{ from: '2026-05-02' }, '2026-05-02 – …'],
  [{ to: '2026-05-31' }, '… – 2026-05-31'],
])('announces the applied partial date range %j', (range, text) => {
  open({ ...empty, ...range })
  expect(screen.getByRole('button', { name: 'Date range' })).toHaveAccessibleDescription(text)
})

it('closes the date editor when keyboard focus leaves without applying the draft', async () => {
  const apply = open()
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'Date range' }))
  await user.tab()
  expect(screen.getByLabelText('Collected through')).toHaveFocus()
  await user.tab()
  expect(screen.getByRole('button', { name: 'Apply filters' })).toHaveFocus()
  await user.tab()
  expect(screen.getByRole('combobox', { name: 'Commodity' })).toHaveFocus()
  expect(screen.queryByRole('form')).not.toBeInTheDocument()
  expect(apply).not.toHaveBeenCalled()
})
