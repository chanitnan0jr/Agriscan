import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import { LocaleContext, type Locale } from '../../shared/i18n/locale'
import { AuditFilters } from './AuditFilters'

function open(query = '', locale: Locale = 'en') {
  const onChange = vi.fn<(next: URLSearchParams) => void>()
  const onRemoved = vi.fn()
  render(
    <MemoryRouter>
      <LocaleContext value={{ locale, setLocale: () => undefined }}>
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <AuditFilters criteria={new URLSearchParams(query)} token="token" onChange={onChange} onRemoved={onRemoved} focusRequest={0} />
        </QueryClientProvider>
      </LocaleContext>
    </MemoryRouter>,
  )
  return { onChange, onRemoved, last: () => onChange.mock.lastCall?.[0].toString() }
}

afterEach(() => vi.restoreAllMocks())

it('toggles activity groups', async () => {
  const { last } = open('group=import')
  expect(screen.getByRole('checkbox', { name: 'Import' })).toBeChecked()
  await userEvent.click(screen.getByRole('checkbox', { name: 'Sign-in' }))
  expect(last()).toBe('group=sign_in&group=import')
  await userEvent.click(screen.getByRole('checkbox', { name: 'Import' }))
  expect(last()).toBe('')
})

it('filters by a date range typed as dd/mm/yyyy', async () => {
  const { last } = open()
  await userEvent.type(screen.getByRole('textbox', { name: 'From date' }), '01022026')
  expect(last()).toBe('date_from=2026-02-01')
  await userEvent.type(screen.getByRole('textbox', { name: 'To date' }), '28022026')
  expect(last()).toBe('date_to=2026-02-28')
})

it('takes a sample id on Enter or on leaving the box, and only when it changed', async () => {
  const { onChange, last } = open('resource_type=sample&resource_id=A-1')
  const box = screen.getByRole('textbox', { name: 'Sample ID' })
  expect(box).toHaveValue('A-1')
  await userEvent.click(box)
  await userEvent.keyboard('{Enter}')
  await userEvent.tab()
  expect(onChange).not.toHaveBeenCalled()
  await userEvent.clear(box)
  await userEvent.type(box, ' B-2 {Enter}')
  expect(last()).toBe('resource_type=sample&resource_id=B-2')
  await userEvent.clear(box)
  await userEvent.tab()
  expect(last()).toBe('')
})

it('keeps the box in place while a sample id is committed', async () => {
  open()
  const box = screen.getByRole('textbox', { name: 'Sample ID' })
  await userEvent.type(box, ' B-2 {Enter}')
  expect(box).toHaveValue('B-2')
  expect(box).toHaveFocus()
})

it('shows the person filter by name and removes it', async () => {
  const request = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ user: { name: 'Bee' } }))
  const { last } = open('user_id=2&group=export')
  const chip = await screen.findByRole('button', { name: /Person: Bee/ })
  expect(chip).toHaveAccessibleName(/Remove filter/)
  expect(request).toHaveBeenCalledWith('/api/v1/users/2', expect.anything())
  await userEvent.click(chip)
  expect(last()).toBe('group=export')
})

it('still shows a removable chip for a person who cannot be read', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ code: 'USER_NOT_FOUND' }, { status: 404 }))
  open('user_id=9')
  expect(await screen.findByRole('button', { name: /Unknown person \(#9\)/ })).toBeVisible()
})

it('shows an account item as a chip, in Thai too, and offers to clear all', async () => {
  const { last } = open('resource_type=user&resource_id=4', 'th')
  expect(screen.getByRole('textbox', { name: 'รหัสตัวอย่าง' })).toHaveValue('')
  expect(screen.getByRole('link', { name: 'ล้างตัวกรอง' })).toHaveAttribute('href', '/audit')
  await userEvent.click(screen.getByRole('button', { name: /รายการ: บัญชี #4/ }))
  expect(last()).toBe('')
})

it('has nothing to clear without filters', () => {
  open()
  expect(screen.queryByRole('link')).not.toBeInTheDocument()
})
