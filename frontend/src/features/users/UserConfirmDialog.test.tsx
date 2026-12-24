import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import { LocaleContext } from '../../shared/i18n/locale'
import type { ManagedUser } from './usersApi'
import { UserConfirmDialog, type ConfirmKind } from './UserConfirmDialog'

const user: ManagedUser = {
  id: 2, email: 'b@lab.example', name: 'Bee', role: 'researcher', is_active: true, must_change_password: false,
  google_linked: false, has_password: true, sample_count: 0, deletable: true, created_at: 'then', updated_at: 'stamp',
}

function open(kind: ConfirmKind | null, pending = false) {
  const spies = { onConfirm: vi.fn(), onCancel: vi.fn() }
  render(
    <LocaleContext value={{ locale: 'en', setLocale: () => undefined }}>
      <UserConfirmDialog target={kind ? { kind, user } : null} pending={pending} error={null} {...spies} />
    </LocaleContext>,
  )
  return spies
}

it.each([
  ['reset', 'Reset password for Bee?', /signed out on every device.*samples do not change/, 'Reset password', 'ws-danger'],
  ['deactivate', 'Deactivate Bee?', /signed out on every device and cannot sign in\. Their samples and history stay/, 'Deactivate', 'ws-danger'],
  ['reactivate', 'Reactivate Bee?', /can sign in again/, 'Reactivate', 'ws-primary'],
  ['delete', 'Delete Bee?', /account b@lab\.example is removed for good.*cannot be undone/, 'Delete user', 'ws-danger'],
] as const)('says what %s will do before anything is sent', async (kind, title, body, label, tone) => {
  const spies = open(kind)
  expect(screen.getByRole('dialog', { name: title })).toHaveAccessibleDescription(body)
  const confirm = screen.getByRole('button', { name: label })
  expect(confirm).toHaveClass(tone)
  await userEvent.click(confirm)
  expect(spies.onConfirm).toHaveBeenCalledOnce()
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(spies.onCancel).toHaveBeenCalledOnce()
})

it('shows progress and blocks both buttons while pending', () => {
  open('delete', true)
  expect(screen.getByRole('button', { name: 'Working…' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()
})

it('stays closed without a target', () => {
  open(null)
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})
