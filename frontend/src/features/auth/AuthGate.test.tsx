import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import { LocaleContext, type Locale } from '../../shared/i18n/locale'
import { AuthContext, type AuthContextValue, type AuthSession } from './auth'
import { AuthGate } from './AuthGate'

const session: AuthSession = {
  accessToken: 'token', expiresIn: 60, permissions: [],
  user: { id: 1, email: 'a@example.invalid', name: 'Nida', role: 'researcher', must_change_password: false },
}

function open({ signedIn = true, initializing = false, action, granted = false, locale = 'en' }: {
  signedIn?: boolean; initializing?: boolean; action?: string; granted?: boolean; locale?: Locale
} = {}) {
  const onOpenSignIn = vi.fn()
  const auth: AuthContextValue = {
    session: signedIn ? session : null, initializing, login: vi.fn(), logout: vi.fn(), forgetSession: vi.fn(), replaceSession: vi.fn(), renameUser: () => undefined,
    can: (asked) => granted && asked === action,
  }
  render(
    <LocaleContext value={{ locale, setLocale: () => undefined }}>
      <AuthContext value={auth}>
        <AuthGate onOpenSignIn={onOpenSignIn} signInTitle="Sign in to continue" deniedTitle="Not allowed" {...(action ? { action } : {})}>
          {(current) => <p>secret for {current.user.name}</p>}
        </AuthGate>
      </AuthContext>
    </LocaleContext>,
  )
  return onOpenSignIn
}

it('waits for the first refresh before deciding', () => {
  open({ initializing: true })
  expect(screen.getByRole('status')).toBeVisible()
  expect(screen.queryByRole('heading')).not.toBeInTheDocument()
  expect(screen.queryByText(/secret/)).not.toBeInTheDocument()
})

it.each([['en', 'Sign in'], ['th', 'เข้าสู่ระบบ']] as const)('asks a guest to sign in (%s)', async (locale, label) => {
  const onOpenSignIn = open({ signedIn: false, locale })
  expect(screen.getByRole('heading', { name: 'Sign in to continue' })).toBeVisible()
  await userEvent.click(screen.getByRole('button', { name: label }))
  expect(onOpenSignIn).toHaveBeenCalledOnce()
  expect(screen.queryByText(/secret/)).not.toBeInTheDocument()
})

it('denies a signed-in user without the permission, without redirecting', () => {
  open({ action: 'user:manage' })
  expect(screen.getByRole('heading', { name: 'Not allowed' })).toBeVisible()
  expect(screen.queryByText(/secret/)).not.toBeInTheDocument()
})

it.each([['with no permission needed', undefined], ['with the permission', 'user:manage']])('renders the page %s', (_, action) => {
  open(action ? { action, granted: true } : {})
  expect(screen.getByText('secret for Nida')).toBeVisible()
})
