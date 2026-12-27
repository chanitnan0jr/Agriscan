import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import { LocaleContext } from '../../shared/i18n/locale'
import { AuthContext, type AuthSession } from '../auth/auth'
import UsersPage from './UsersPage'

const session: AuthSession = {
  accessToken: 'token', expiresIn: 900, permissions: [],
  user: { id: 1, email: 'me@lab.example', name: 'Admin', role: 'administrator', must_change_password: false },
}

function open(current: AuthSession | null, allowed = true) {
  const spies = { onOpenSignIn: vi.fn(), forgetSession: vi.fn() }
  render(
    <MemoryRouter initialEntries={['/users']}>
      <LocaleContext value={{ locale: 'en', setLocale: () => undefined }}>
        <AuthContext value={{
          session: current, initializing: false, restoreFailed: false, restoreSession: vi.fn(), login: vi.fn(), logout: vi.fn(), replaceSession: vi.fn(), renameUser: () => undefined,
          forgetSession: spies.forgetSession, can: (action) => allowed && action === 'user:manage',
        }}>
          <UsersPage onOpenSignIn={spies.onOpenSignIn} />
        </AuthContext>
      </LocaleContext>
    </MemoryRouter>,
  )
  return spies
}

afterEach(() => vi.restoreAllMocks())

it('asks a guest to sign in without requesting users', () => {
  const request = vi.spyOn(globalThis, 'fetch')
  open(null)
  expect(screen.getByRole('heading', { name: 'Sign in to manage users' })).toBeVisible()
  expect(request).not.toHaveBeenCalled()
})

it('denies an account without user:manage', () => {
  const request = vi.spyOn(globalThis, 'fetch')
  open(session, false)
  expect(screen.getByRole('heading', { name: 'Only administrators can manage users.' })).toBeVisible()
  expect(request).not.toHaveBeenCalled()
})

it('lists users for an administrator, and signs in again when the session ended', async () => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({}, { status: 401 }))
  const spies = open(session)
  expect(screen.getByRole('heading', { level: 1, name: 'User Management' })).toBeVisible()
  await userEvent.click(await screen.findByRole('button', { name: 'Sign in' }))
  expect(spies.forgetSession).toHaveBeenCalledOnce()
  expect(spies.onOpenSignIn).toHaveBeenCalledOnce()
})
