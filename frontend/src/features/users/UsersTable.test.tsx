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

function renderRows(list: ManagedUser[], locale: Locale, selfId = 1) {
  const onAction = vi.fn()
  render(
    <MemoryRouter>
      <LocaleContext value={{ locale, setLocale: () => undefined }}>
        <UsersTable rows={list} criteria={new URLSearchParams()} total={list.length} page={1} pages={1} pageSize={25} updating={false} selfId={selfId}
          onAction={onAction} onSize={vi.fn()} />
      </LocaleContext>
    </MemoryRouter>,
  )
  return { onAction }
}

function open({ page = 1, pages = 1, total = 3, updating = false, locale = 'en' as Locale, pageSize = 25 } = {}) {
  const spies = { onAction: vi.fn(), onSize: vi.fn() }
  render(
    <MemoryRouter>
      <LocaleContext value={{ locale, setLocale: () => undefined }}>
        <UsersTable rows={rows} criteria={new URLSearchParams('role=researcher')} total={total} page={page} pages={pages} pageSize={pageSize} updating={updating} selfId={1} {...spies} />
      </LocaleContext>
    </MemoryRouter>,
  )
  return spies
}

const row = (name: string) => within(screen.getByRole('row', { name: new RegExp(name) }))

it('shows every column and redesigned badges for each account', () => {
  open()
  expect(screen.getAllByRole('columnheader').map((cell) => cell.textContent))
    .toEqual(['User', 'Role', 'Status', 'Sign-in method', 'Samples', 'Member since', 'Actions'])
  expect(row('Admin').getByText('Administrator')).toHaveAttribute('data-role', 'administrator')
  expect(row('Bee').getByText('Researcher')).toHaveAttribute('data-role', 'default')
  expect(row('Cee').getByText('auditor')).toHaveAttribute('data-role', 'default')
  expect(row('Bee').getByText('Temporary password')).toBeVisible()
  expect(row('Cee').getByText('Google')).toBeVisible()
  expect(row('Admin').getByText('Password')).toBeVisible()
  expect(row('Admin').getByText('4')).toBeVisible()
  expect(row('Admin').getByText('02/01/2026')).toBeVisible()
  const own = screen.getByRole('rowheader', { name: /Admin/ })
  expect(own).toHaveTextContent('You')
  expect(own).toHaveTextContent('me@lab.example')
  expect(screen.getByRole('region', { name: 'Users list' })).toHaveAttribute('tabindex', '0')
  expect(screen.getByText('Showing 1–3 of 3 users')).toBeVisible()
})

it('locks your own status switch and links to My account', () => {
  open()
  expect(row('Admin').getByRole('link', { name: 'My account' })).toHaveAttribute('href', '/account')
  const ownToggle = row('Admin').getByRole('switch', { name: 'Account status of Admin' })
  expect(ownToggle).toBeDisabled()
  expect(ownToggle).toHaveAttribute('aria-checked', 'true')
  expect(row('Admin').getAllByRole('button', { name: /Edit/ })).toHaveLength(1)
  expect(row('Admin').queryByRole('button', { name: /Reset password|Delete/ })).not.toBeInTheDocument()
})

it('offers icon actions with accessible names, delete only when deletable', async () => {
  const spies = open()
  expect(row('Bee').getByRole('button', { name: 'Edit · Bee' })).toBeVisible()
  expect(row('Bee').getByRole('button', { name: 'Reset password · Bee' })).toBeVisible()
  expect(row('Bee').getByRole('button', { name: 'Delete · Bee' })).toBeVisible()
  expect(row('Cee').queryByRole('button', { name: /Delete/ })).not.toBeInTheDocument()
  const user = userEvent.setup()
  await user.click(row('Bee').getByRole('button', { name: 'Edit · Bee' }))
  await user.click(row('Bee').getByRole('button', { name: 'Reset password · Bee' }))
  await user.click(row('Bee').getByRole('button', { name: 'Delete · Bee' }))
  expect(spies.onAction.mock.calls.map(([action, target]) => [action, target.id])).toEqual([['edit', 2], ['reset', 2], ['delete', 2]])
})

it('toggles status switch for other users', async () => {
  const spies = open()
  const beeToggle = row('Bee').getByRole('switch', { name: 'Account status of Bee' })
  const ceeToggle = row('Cee').getByRole('switch', { name: 'Account status of Cee' })
  expect(beeToggle).toHaveAttribute('aria-checked', 'true')
  expect(ceeToggle).toHaveAttribute('aria-checked', 'false')
  const user = userEvent.setup()
  await user.click(beeToggle)
  await user.click(ceeToggle)
  expect(spies.onAction.mock.calls.map(([action, target]) => [action, target.id])).toEqual([['deactivate', 2], ['reactivate', 3]])
})

it('puts decorative initials before the name, marked when the account is inactive', () => {
  renderRows([{ ...base, name: 'Ada Lovelace' }, { ...base, id: 3, name: 'Cee', is_active: false }], 'en')
  expect(screen.getByText('AL')).toHaveAttribute('data-active', 'true')
  expect(screen.getByText('AL')).toHaveAttribute('aria-hidden', 'true')
  expect(screen.getByText('CE')).toHaveAttribute('data-active', 'false')
})

it('pages through numbered links, arrows, and page size select', async () => {
  const spies = open({ page: 2, pages: 3, total: 24, pageSize: 10 })
  expect(screen.getByText('Showing 11–13 of 24 users')).toBeVisible()
  expect(screen.getByRole('link', { name: 'Previous' })).toHaveAttribute('href', '/users?role=researcher')
  expect(screen.getByRole('link', { name: 'Next' })).toHaveAttribute('href', '/users?role=researcher&page=3')
  expect(screen.getByRole('link', { name: 'Page 1' })).toHaveAttribute('href', '/users?role=researcher')
  expect(screen.getByText('2', { selector: '[aria-current="page"]' })).toBeVisible()
  expect(screen.getByRole('link', { name: 'Page 3' })).toHaveAttribute('href', '/users?role=researcher&page=3')
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Rows per page' }), '50')
  expect(spies.onSize).toHaveBeenCalledWith('50')
})

it.each([
  [1, 8, ['Page 2', 'Page 3', 'Page 8']],
  [4, 8, ['Page 1', 'Page 8']],
  [7, 8, ['Page 1', 'Page 6', 'Page 8']],
])('truncates page numbers cleanly for page %i of %i', (page, pages, links) => {
  open({ page, pages, total: pages * 10, pageSize: 10 })
  for (const label of links) expect(screen.getByRole('link', { name: label })).toBeInTheDocument()
  expect(screen.getByText(String(page), { selector: '[aria-current="page"]' })).toBeVisible()
})

it('disables paging links while updating and hides arrows on single page', () => {
  open({ page: 2, pages: 3, total: 30, updating: true, locale: 'th', pageSize: 10 })
  expect(screen.getByRole('region', { name: 'รายการผู้ใช้' })).toHaveAttribute('aria-busy', 'true')
  expect(screen.getByText('กำลังอัปเดต…')).toBeVisible()
  expect(screen.queryByRole('link', { name: 'ถัดไป' })).not.toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'ก่อนหน้า' })).not.toBeInTheDocument()
})

it('shows no previous or next links on a single page', () => {
  open()
  expect(screen.queryByRole('link', { name: 'Previous' })).not.toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Next' })).not.toBeInTheDocument()
})

it.each([
  [{ has_password: true, google_linked: false }, 'Password'],
  [{ has_password: false, google_linked: true }, 'Google'],
  [{ has_password: true, google_linked: true }, 'Password'],
  [{ has_password: false, google_linked: false, must_change_password: true }, 'Temporary password'],
])('shows the sign-in method for %o', (state, label) => {
  renderRows([{ ...base, ...state }], 'en')
  expect(screen.getByText(label)).toBeVisible()
})

it('offers inline reset when another user has no sign-in method, and a hint on your own row', async () => {
  const { onAction } = renderRows([{ ...base, id: 2, name: 'NoAuth', has_password: false, google_linked: false }], 'en', 1)
  expect(screen.getByText('No sign-in method')).toBeVisible()
  await userEvent.click(screen.getByRole('button', { name: 'Reset password' }))
  expect(onAction).toHaveBeenCalledWith('reset', expect.objectContaining({ id: 2 }))

  renderRows([{ ...base, has_password: false, google_linked: false }], 'th', 1)
  expect(screen.getByText('ไม่มีวิธีเข้าสู่ระบบ')).toBeVisible()
  expect(screen.getByText('รีเซ็ตรหัสผ่านเพื่อให้ผู้ใช้เข้าสู่ระบบได้')).toBeVisible()
})

it('links every account, your own too, to its activity', () => {
  open()
  expect(row('Admin').getByRole('link', { name: 'View activity · Admin' })).toHaveAttribute('href', '/audit?user_id=1')
  expect(row('Bee').getByRole('link', { name: 'View activity · Bee' })).toHaveAttribute('href', '/audit?user_id=2')
})

it.each([
  ['en', ['Head researcher', 'Research assistant', 'General user']],
  ['th', ['หัวหน้านักวิจัย', 'ผู้ช่วยวิจัย', 'ผู้ใช้ทั่วไป']],
] as const)('uses distinct badges for the extra roles in %s', (locale, labels) => {
  const roles = ['head_researcher', 'research_assistant', 'user']
  renderRows(roles.map((role, index) => ({ ...base, id: index + 2, role })), locale)
  for (const [index, label] of labels.entries()) {
    expect(screen.getByText(label)).toHaveAttribute('data-role', roles[index])
  }
})
