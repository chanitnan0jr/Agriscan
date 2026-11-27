import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { expect, it, vi } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import { DashboardFilters } from './DashboardFilters'
import fixture from './__fixtures__/response.json'

it('uses private filter options, commits only on submit and offers an all-time reset', async () => {
  const apply = vi.fn()
  const user = userEvent.setup()
  render(<MemoryRouter><LocaleProvider><DashboardFilters
    criteria={{ region: 'Central', province: 'Khon Kaen', sub_type: '', from: '2026-05-01', to: '2026-05-31' }}
    options={fixture.sections.filter_options} onApply={apply} />
  </LocaleProvider></MemoryRouter>)
  const province = screen.getByRole('combobox', { name: 'Province' })
  expect(province).toHaveValue('Khon Kaen')
  const region = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Region' })
  expect(within(region).getAllByRole('option', { name: 'All' })).toHaveLength(1)
  expect(within(region).getAllByRole('option', { name: 'Central' })).toHaveLength(1)
  expect(region).toHaveValue('Central')
  expect(region).toHaveClass('min-h-10')
  region.disabled = true
  let prevented = false
  const submit = vi.fn((event: Event) => {
    prevented = event.defaultPrevented
    event.preventDefault()
  })
  document.addEventListener('submit', submit, { once: true })
  await user.selectOptions(province, 'Chiang Mai')
  expect(apply).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Apply filters' }))
  expect(apply).toHaveBeenCalledExactlyOnceWith('province=Chiang+Mai&from=2026-05-01&to=2026-05-31')
  expect(submit).toHaveBeenCalledOnce()
  expect(prevented).toBe(true)
  expect(screen.getByRole('link', { name: 'All time' })).toHaveAttribute('href', '/dashboard')
})

it('preserves a direct filter during loading and rejects a reversed range without applying it', async () => {
  const apply = vi.fn()
  const user = userEvent.setup()
  render(<MemoryRouter initialEntries={['/dashboard?region=Central']}><LocaleProvider><DashboardFilters
    criteria={{ region: 'Central', province: '', sub_type: '', from: '2026-05-31', to: '2026-05-01' }}
    onApply={apply} />
  </LocaleProvider></MemoryRouter>)
  expect(screen.getByRole('combobox', { name: 'Region' })).toHaveValue('Central')
  expect(within(screen.getByRole('combobox', { name: 'Region' })).getAllByRole('option').map((item) => item.textContent)).toEqual(['All', 'Central'])
  expect(within(screen.getByRole('combobox', { name: 'Province' })).getAllByRole('option').map((item) => item.textContent)).toEqual(['All'])
  await user.click(screen.getByRole('button', { name: 'Apply filters' }))
  expect(screen.getByRole('alert')).toHaveTextContent('Check the dashboard filters and collection dates.')
  expect(apply).not.toHaveBeenCalled()
  await user.click(screen.getByRole('link', { name: 'All time' }))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})
