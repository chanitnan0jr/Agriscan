import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { expect, it, vi } from 'vitest'
import { LocaleContext, type Locale } from '../../shared/i18n/locale'
import type { ManagedUser } from './usersApi'
import { UsersTable } from './UsersTable'

const base: ManagedUser = {
  id: 1, email: 'me@lab.example', name: 'Admin', role: 'administrator', is_active: true, must_change_password: false,
  google_linked: false, has_password: true, sample_count: 4, deletable: false, created_at: '2026-01-02T03:04:05Z', updated_at: 'stamp',
}
const rows: ManagedUser[] = [
  base,
  { ...base, id: 2, name: 'Bee', email: 'bee@lab.example', role: 'researcher', must_change_password: true, google_linked: true, sample_count: 0, deletable: true },
  { ...base, id: 3, name: 'Cee', email: 'cee@lab.example', role: 'auditor', is_active: false, google_linked: true, has_password: false },
]

function renderRows(list: ManagedUser[], locale: Locale) {
  return render(
    <MemoryRouter>
      <LocaleContext value={{ locale, setLocale: () => undefined }}>
        <UsersTable rows={list} criteria={new URLSearchParams()} page={1} pages={1} pageSize={25} updating={false} selfId={1}
          onAction={vi.fn()} onSize={vi.fn()} />
      </LocaleContext>
    </MemoryRouter>,
  )
}

function open({ page = 1, pages = 1, updating = false, locale = 'en' as Locale, pageSize = 25 } = {}) {
  const spies = { onAction: vi.fn(), onSize: vi.fn() }
  render(
    <MemoryRouter>
      <LocaleContext value={{ locale, setLocale: () => undefined }}>
        <UsersTable rows={rows} criteria={new URLSearchParams('role=researcher')} page={page} pages={pages} pageSize={pageSize} updating={updating} selfId={1} {...spies} />
      </LocaleContext>
    </MemoryRouter>,
  )
  return spies
}

const row = (name: string) => within(screen.getByRole('row', { name: new RegExp(name) }))

it('shows every column for each account', () => {
  open()
  expect(screen.getAllByRole('columnheader').map((cell) => cell.textContent))
    .toEqual(['User', 'Role', 'Status', 'Sign-in', 'Samples', 'Member since', 'Actions'])
  expect(row('Admin').getAllByRole('cell').slice(0, 5).map((cell) => cell.textContent))
    .toEqual(['Administrator', 'Active', 'Password set', '4', '02/01/2026'])
  expect(row('Admin').getByText('Administrator')).toHaveAttribute('data-tone', 'in_progress')
  expect(row('Bee').getByText('Researcher')).toHaveAttribute('data-tone', 'tested')
  expect(row('Cee').getByText('auditor')).toHaveAttribute('data-tone', 'neutral')
  expect(row('Bee').getByText('Temporary password')).toBeVisible()
  expect(row('Cee').getByText('Google linked')).toBeVisible()
  const own = screen.getByRole('rowheader', { name: /Admin/ })
  expect(own).toHaveTextContent('You')
  expect(own).toHaveTextContent('me@lab.example')
  expect(screen.getByRole('region', { name: 'Users list' })).toHaveAttribute('tabindex', '0')
})

const pressed = (name: string) => within(row(name).getByRole('group', { name: `Account status of ${name}` }))
  .getAllByRole('button').map((button) => [button.textContent, button.getAttribute('aria-pressed')])

it('hides on your own row what the API forbids, shows only the status and links to the account page', () => {
  open()
  expect(row('Admin').getByRole('link', { name: 'My account' })).toHaveAttribute('href', '/account')
  expect(row('Admin').getAllByRole('button').map((button) => button.textContent)).toEqual(['Edit'])
  expect(row('Admin').queryByRole('group')).not.toBeInTheDocument()
  expect(row('Admin').getByText('Active')).toHaveAttribute('data-tone', 'completed')
})

it('shows your own inactive status too', () => {
  renderRows([{ ...base, is_active: false }], 'en')
  expect(screen.getByText('Inactive')).toHaveAttribute('data-tone', 'flagged')
})

it('offers each action with the user named, delete only when deletable', async () => {
  const spies = open()
  const buttons = (name: string) => row(name).getAllByRole('button').map((button) => button.textContent)
  expect(buttons('Bee')).toEqual(['Active', 'Inactive', 'Edit', 'Reset password', 'Delete'])
  expect(buttons('Cee')).toEqual(['Active', 'Inactive', 'Edit', 'Reset password'])
  const user = userEvent.setup()
  await user.click(row('Bee').getByRole('button', { name: 'Edit · Bee' }))
  await user.click(row('Bee').getByRole('button', { name: 'Reset password · Bee' }))
  await user.click(row('Bee').getByRole('button', { name: 'Delete · Bee' }))
  expect(spies.onAction.mock.calls.map(([action, target]) => [action, target.id])).toEqual([['edit', 2], ['reset', 2], ['delete', 2]])
})

it('presses the current status and asks only for the other one', async () => {
  const spies = open()
  expect(pressed('Bee')).toEqual([['Active', 'true'], ['Inactive', 'false']])
  expect(pressed('Cee')).toEqual([['Active', 'false'], ['Inactive', 'true']])
  const user = userEvent.setup()
  await user.click(row('Bee').getByRole('button', { name: 'Active · Bee' }))
  await user.click(row('Cee').getByRole('button', { name: 'Inactive · Cee' }))
  expect(spies.onAction).not.toHaveBeenCalled()
  await user.click(row('Bee').getByRole('button', { name: 'Inactive · Bee' }))
  await user.click(row('Cee').getByRole('button', { name: 'Active · Cee' }))
  expect(spies.onAction.mock.calls.map(([action, target]) => [action, target.id])).toEqual([['deactivate', 2], ['reactivate', 3]])
})

it('puts decorative initials before the name, marked when the account is inactive', () => {
  renderRows([{ ...base, name: 'Ada Lovelace' }, { ...base, id: 3, name: 'Cee', is_active: false }], 'en')
  expect(screen.getByText('AL')).toHaveAttribute('data-active', 'true')
  expect(screen.getByText('AL')).toHaveAttribute('aria-hidden', 'true')
  expect(screen.getByText('CE')).toHaveAttribute('data-active', 'false')
})

it('pages through the URL and changes the page size', async () => {
  const spies = open({ page: 2, pages: 3 })
  expect(screen.getByRole('link', { name: 'Previous' })).toHaveAttribute('href', '/users?role=researcher')
  expect(screen.getByRole('link', { name: 'Next' })).toHaveAttribute('href', '/users?role=researcher&page=3')
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'per page' }), '50')
  expect(spies.onSize).toHaveBeenCalledWith('50')
})

it('has no paging links at the ends or while the next page loads', () => {
  open({ page: 2, pages: 3, updating: true, locale: 'th' })
  expect(screen.getByRole('region', { name: 'รายการผู้ใช้' })).toHaveAttribute('aria-busy', 'true')
  expect(screen.queryByRole('link', { name: 'ถัดไป' })).not.toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'ก่อนหน้า' })).not.toBeInTheDocument()
})

it('shows no previous or next on a single page', () => {
  open()
  expect(screen.queryByRole('link', { name: 'Previous' })).not.toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Next' })).not.toBeInTheDocument()
})

it.each([
  [{ has_password: true, google_linked: false }, 'Password set', 'neutral'],
  [{ has_password: false, google_linked: true }, 'Google linked', 'tested'],
  [{ has_password: true, google_linked: true }, 'Password and Google', 'tested'],
  [{ has_password: false, google_linked: false }, 'No sign-in method', 'flagged'],
  [{ has_password: false, google_linked: false, must_change_password: true }, 'Temporary password', 'in_progress'],
])('says how %o signs in', (state, label, tone) => {
  renderRows([{ ...base, ...state }], 'en')
  expect(screen.getByText(label)).toHaveAttribute('data-tone', tone)
  expect(screen.queryByText('Reset the password so they can sign in.') !== null).toBe(label === 'No sign-in method')
})

it('tells the administrator in Thai to reset when there is no way to sign in', () => {
  renderRows([{ ...base, has_password: false }], 'th')
  expect(screen.getByText('ไม่มีวิธีเข้าสู่ระบบ')).toBeVisible()
  expect(screen.getByText('รีเซ็ตรหัสผ่านเพื่อให้ผู้ใช้เข้าสู่ระบบได้')).toBeVisible()
})

it('links every account, your own too, to its activity', () => {
  open()
  expect(row('Admin').getByRole('link', { name: 'View activity · Admin' })).toHaveAttribute('href', '/audit?user_id=1')
  expect(row('Bee').getByRole('link', { name: 'View activity · Bee' })).toHaveAttribute('href', '/audit?user_id=2')
})
