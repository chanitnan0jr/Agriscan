import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { Link, MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import { LocaleContext, type Locale } from '../../shared/i18n/locale'
import { AuthContext, type AuthSession } from '../auth/auth'
import ResetPasswordPage from './ResetPasswordPage'

type Spies = { readonly forgetSession: () => void; readonly onOpenSignIn: () => void }

const signedIn: AuthSession = { accessToken: 'access', expiresIn: 900, user: { id: 7, email: 'ann@lab.example', name: 'Ann', role: 'researcher', must_change_password: false }, permissions: [] }

/** Opening the sign-in dialog signs in at once; forgetting the session signs out. */
function Site({ locale, spies, start }: { locale: Locale; spies: Spies; start: AuthSession | null }) {
  const [session, setSession] = useState(start)
  return (
    <LocaleContext value={{ locale, setLocale: () => undefined }}>
      <AuthContext value={{
        session, initializing: false, restoreFailed: false, restoreSession: vi.fn(), login: vi.fn(), can: () => false,
        logout: vi.fn(), replaceSession: vi.fn(), renameUser: vi.fn(), forgetSession: () => { spies.forgetSession(); setSession(null) },
      }}>
        <Routes>
          <Route path="/reset-password" element={<ResetPasswordPage onOpenSignIn={() => { spies.onOpenSignIn(); setSession(signedIn) }} />} />
          <Route path="/dashboard" element={<h1>Dashboard</h1>} />
        </Routes>
        <Link to="/reset-password#token=SECOND">second link</Link>
      </AuthContext>
    </LocaleContext>
  )
}

function open(address: string, { locale = 'en', session = null }: { locale?: Locale; session?: AuthSession | null } = {}) {
  const spies = { forgetSession: vi.fn(), onOpenSignIn: vi.fn() }
  render(<MemoryRouter initialEntries={[address]}><Site locale={locale} spies={spies} start={session} /></MemoryRouter>)
  return spies
}

async function submit() {
  await userEvent.type(screen.getByLabelText(/^New password/), 'a-long-new-secret')
  await userEvent.type(screen.getByLabelText(/^Confirm new password/), 'a-long-new-secret')
  await userEvent.click(screen.getByRole('button', { name: 'Set password' }))
}

const invalid = () => Response.json({ code: 'RESET_LINK_INVALID' }, { status: 400 })

afterEach(() => vi.restoreAllMocks())

it('sets the password with the token of the link, forgets the old session, offers to sign in and then leaves', async () => {
  const request = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 204 }))
  const spies = open('/reset-password#token=FIRST', { session: signedIn })
  expect(screen.getByRole('heading', { level: 1, name: 'Set a new password' })).toBeVisible()
  expect(screen.getByText(/^Choose a new password for your account/)).toBeVisible()
  expect(screen.queryByLabelText(/^Current password/)).not.toBeInTheDocument()
  await submit()
  expect(await screen.findByRole('heading', { level: 2, name: 'Your new password is set' })).toHaveFocus()
  expect(request).toHaveBeenCalledExactlyOnceWith('/api/v1/auth/password-reset/confirm', expect.objectContaining({
    body: '{"token":"FIRST","new_password":"a-long-new-secret"}',
  }))
  expect(spies.forgetSession).toHaveBeenCalledOnce()
  expect(screen.queryByText(/^Choose a new password for your account/)).not.toBeInTheDocument()
  expect(spies.onOpenSignIn).not.toHaveBeenCalled()
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
  expect(spies.onOpenSignIn).toHaveBeenCalledOnce()
  expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible()
})

it.each([
  ['/reset-password', 'en', 'This link does not work', 'Ask for a new link'],
  ['/reset-password#token=', 'th', 'ลิงก์นี้ใช้ไม่ได้', 'ขอลิงก์ใหม่'],
] as const)('offers a new link at once when the address %s has no token (%s)', (address, locale, title, action) => {
  open(address, { locale })
  const heading = screen.getByRole('heading', { level: 2, name: title })
  expect(heading).toBeVisible()
  expect(heading).not.toHaveFocus()
  expect(screen.getByRole('link', { name: action })).toHaveAttribute('href', '/forgot-password')
  expect(screen.queryByRole('form')).not.toBeInTheDocument()
})

it('says that a used link is of no use, until another one is opened in the same tab', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(invalid())
  const spies = open('/reset-password#token=FIRST')
  await submit()
  expect(await screen.findByRole('heading', { level: 2, name: 'This link does not work' })).toHaveFocus()
  expect(spies.forgetSession).not.toHaveBeenCalled()
  await userEvent.click(screen.getByRole('link', { name: 'second link' }))
  expect(screen.getByLabelText(/^New password/)).toHaveValue('')
  expect(screen.queryByRole('heading', { level: 2 })).not.toBeInTheDocument()
})

it.each([
  [Response.json({ code: 'PASSWORD_INVALID', errors: [{ field: 'new_password', code: 'PASSWORD_TOO_SIMILAR' }] }, { status: 422 }), /^Too similar to your name/],
  [Response.json({ code: 'SERVICE_UNAVAILABLE' }, { status: 503 }), 'Something went wrong. Try again.'],
])('keeps the form and what was typed after any other failure', async (failure, message) => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(failure)
  const spies = open('/reset-password#token=FIRST')
  await submit()
  expect(await screen.findByText(message)).toBeVisible()
  expect(screen.getByLabelText(/^New password/)).toHaveValue('a-long-new-secret')
  expect(spies.forgetSession).not.toHaveBeenCalled()
})
