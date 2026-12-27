import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import { LocaleContext, type Locale } from '../../shared/i18n/locale'
import { AuthContext, type AuthContextValue, type AuthSession } from './auth'
import { AuthGate } from './AuthGate'

const session: AuthSession = {
  accessToken: 'token', expiresIn: 60, permissions: [],
  user: { id: 1, email: 'a@example.invalid', name: 'Nida', role: 'researcher', must_change_password: false },
}

function open({ signedIn = true, initializing = false, restoreFailed = false, action, granted = false, locale = 'en' }: {
  signedIn?: boolean; initializing?: boolean; restoreFailed?: boolean; action?: string; granted?: boolean; locale?: Locale
} = {}) {
  const onOpenSignIn = vi.fn()
  const restoreSession = vi.fn()
  const auth: AuthContextValue = {
    session: signedIn ? session : null, initializing, restoreFailed, restoreSession, login: vi.fn(), logout: vi.fn(), forgetSession: vi.fn(), replaceSession: vi.fn(), renameUser: () => undefined,
    can: (asked) => granted && asked === action,
  }
  render(
    <LocaleContext value={{ locale, setLocale: () => undefined }}>
      <AuthContext value={auth}>
        <main id="main-content" tabIndex={-1}>
          <AuthGate onOpenSignIn={onOpenSignIn} signInTitle="Sign in to continue" deniedTitle="Not allowed" {...(action ? { action } : {})}>
            {(current) => <p>secret for {current.user.name}</p>}
          </AuthGate>
        </main>
      </AuthContext>
    </LocaleContext>,
  )
  return { onOpenSignIn, restoreSession }
}

it('waits for the first refresh before deciding', () => {
  open({ signedIn: false, initializing: true })
  expect(screen.getByRole('status')).toBeVisible()
  expect(screen.queryByRole('heading')).not.toBeInTheDocument()
  expect(screen.queryByText(/secret/)).not.toBeInTheDocument()
  expect(screen.getByRole('status').closest('section')).not.toHaveFocus()
})

it.each([['en', 'Sign in'], ['th', 'เข้าสู่ระบบ']] as const)('asks a guest to sign in (%s)', async (locale, label) => {
  const { onOpenSignIn } = open({ signedIn: false, locale })
  expect(screen.getByRole('heading', { name: 'Sign in to continue' })).toBeVisible()
  expect(screen.getByRole('heading', { name: 'Sign in to continue' })).not.toHaveFocus()
  await userEvent.click(screen.getByRole('button', { name: label }))
  expect(onOpenSignIn).toHaveBeenCalledOnce()
  expect(screen.queryByText(/secret/)).not.toBeInTheDocument()
})

it.each([
  ['en', 'The server cannot be reached for the moment.', 'Try again'],
  ['th', 'ขณะนี้ยังเชื่อมต่อเซิร์ฟเวอร์ไม่ได้', 'ลองอีกครั้ง'],
] as const)('says the server cannot be reached and asks once more (%s)', async (locale, title, retry) => {
  const { restoreSession } = open({ signedIn: false, restoreFailed: true, locale })
  expect(within(screen.getByRole('alert')).getByRole('heading', { name: title })).toBeVisible()
  expect(screen.getByRole('heading', { name: title })).not.toHaveFocus()
  expect(screen.queryByRole('heading', { name: 'Sign in to continue' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: locale === 'en' ? 'Sign in' : 'เข้าสู่ระบบ' })).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: retry }))
  expect(restoreSession).toHaveBeenCalledOnce()
  expect(screen.getByRole('main')).toHaveFocus()
  expect(screen.queryByText(/secret/)).not.toBeInTheDocument()
})

it('shows loading while a retry is in flight, even after a failed restore', () => {
  open({ signedIn: false, initializing: true, restoreFailed: true })
  expect(screen.getByRole('status')).toBeVisible()
  expect(screen.queryByRole('heading')).not.toBeInTheDocument()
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
