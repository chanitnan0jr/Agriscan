import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { expect, it, vi } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import { SampleFilters } from './SampleFilters'

it('applies normalized controls, rejects an inverted date range, and clears the local error', async () => {
  const user = userEvent.setup()
  const apply = vi.fn()
  render(
    <MemoryRouter><LocaleProvider>
      <SampleFilters criteria={new URLSearchParams('status=pending&from=2026-05-01&to=2026-04-01&page_size=10')} onApply={apply} />
    </LocaleProvider></MemoryRouter>,
  )
  expect(screen.getByRole('combobox', { name: 'Status' })).toHaveValue('pending')
  expect(screen.getByRole('spinbutton', { name: 'Rows per page' })).toHaveValue(10)
  await user.click(screen.getByRole('button', { name: 'Apply filters' }))
  expect(screen.getByRole('alert')).toHaveTextContent('Check the filters')
  expect(apply).not.toHaveBeenCalled()
  await user.click(screen.getByRole('link', { name: 'Clear filters' }))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  const region = screen.getByRole<HTMLInputElement>('textbox', { name: 'Region' })
  region.disabled = true
  await user.clear(screen.getByLabelText('Collected through'))
  await user.type(screen.getByRole('textbox', { name: /Search by sample ID/ }), 'Rice')
  await user.click(screen.getByRole('button', { name: 'Apply filters' }))
  const criteria = apply.mock.calls[0]?.[0]
  expect(criteria?.toString()).toBe('search=Rice&status=pending&from=2026-05-01&page_size=10')
})

it('restores explicit URL inputs and keeps submission in the SPA', async () => {
  const user = userEvent.setup()
  const apply = vi.fn()
  render(
    <MemoryRouter><LocaleProvider>
      <SampleFilters criteria={new URLSearchParams('search=Rice&province=Bangkok&region=Central&sub_type=Rice&food_feed_type=feed&status=flagged&from=2026-05-01&to=2026-05-31&sort=sample_id_asc&page_size=50')} onApply={apply} />
    </LocaleProvider></MemoryRouter>,
  )
  const form = screen.getByRole('form', { name: 'Apply filters' })
  let event: Event | undefined
  form.addEventListener('submit', (submitted) => { event = submitted })
  expect(screen.getByRole('textbox', { name: 'Region' })).toHaveValue('Central')
  expect(screen.getByRole('combobox', { name: 'Food or feed' })).toHaveValue('feed')
  expect(screen.getByRole('combobox', { name: 'Sort by' })).toHaveValue('sample_id_asc')
  await user.click(screen.getByRole('button', { name: 'Apply filters' }))
  expect(event?.defaultPrevented).toBe(true)
  expect(apply.mock.calls[0]?.[0]?.toString()).toBe('search=Rice&region=Central&province=Bangkok&sub_type=Rice&food_feed_type=feed&status=flagged&from=2026-05-01&to=2026-05-31&sort=sample_id_asc&page_size=50')
})

it('uses the standard page size on a bare list URL', () => {
  render(
    <MemoryRouter><LocaleProvider>
      <SampleFilters criteria={new URLSearchParams()} onApply={vi.fn()} />
    </LocaleProvider></MemoryRouter>,
  )
  expect(screen.getByRole('spinbutton', { name: 'Rows per page' })).toHaveValue(25)
})
