import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { LocaleContext, type Locale } from '../../shared/i18n/locale'
import { AuthContext, type AuthSession } from '../auth/auth'
import ForcedPasswordPage from './ForcedPasswordPage'

const session: AuthSession = {
  accessToken: 'temp', expiresIn: 900, permissions: [],
  user: { id: 1, email: 'a@lab.example', name: 'Nida', role: 'researcher', must_change_password: true },
}

function open(locale: Locale = 'en', logout = vi.fn(async () => undefined)) {
  const spies = { logout, replaceSession: vi.fn(), renameUser: () => undefined, forgetSession: vi.fn(), onOpenSignIn: vi.fn(), toggle: vi.fn(), onDone: vi.fn() }
  render(
    <LocaleContext value={{ locale, setLocale: () => undefined }}>
      <AuthContext value={{
        session, initializing: false, restoreFailed: false, restoreSession: vi.fn(), login: vi.fn(), can: () => false,
        logout: spies.logout, replaceSession: spies.replaceSession, renameUser: () => undefined, forgetSession: spies.forgetSession,
      }}>
        <ForcedPasswordPage session={session} theme={{ dark: false, toggle: spies.toggle }} onOpenSignIn={spies.onOpenSignIn} onDone={spies.onDone} />
      </AuthContext>
    </LocaleContext>,
  )
  return spies
}

async function submit() {
  await userEvent.type(screen.getByLabelText(/^Current password/), 'temporary-pass')
  await userEvent.type(screen.getByLabelText(/^New password/), 'a-long-new-secret')
  await userEvent.type(screen.getByLabelText(/^Confirm new password/), 'a-long-new-secret')
  await userEvent.click(screen.getByRole('button', { name: 'Change password' }))
}

afterEach(() => vi.restoreAllMocks())

it.each([
  ['en', 'Set your own password', 'The temporary password an administrator gave you.', 'Sign out'],
  ['th', 'ตั้งรหัสผ่านของคุณเอง', 'รหัสผ่านชั่วคราวที่ผู้ดูแลระบบให้คุณ', 'ออกจากระบบ'],
] as const)('offers only the password form, preferences and sign out (%s)', (locale, title, hint, signOut) => {
  const request = vi.spyOn(globalThis, 'fetch')
  open(locale)
  expect(screen.getByRole('heading', { level: 1, name: title })).toBeVisible()
  expect(screen.getByRole('form', { name: title })).toBeVisible()
  expect(screen.getByText(hint)).toBeVisible()
  expect(screen.getByRole('switch')).toBeVisible()
  expect(screen.getByRole('button', { name: signOut })).toBeVisible()
  expect(screen.queryByRole('link')).not.toBeInTheDocument()
  expect(request).not.toHaveBeenCalled()
})

it('hands the fresh session to the app, which unlocks it', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({
    access_token: 'fresh', expires_in: 900, permissions: [], user: { ...session.user, must_change_password: false },
  }))
  const spies = open()
  await submit()
  await waitFor(() => expect(spies.replaceSession).toHaveBeenCalledWith(expect.objectContaining({ accessToken: 'fresh' })))
  // The success is reported while this screen still exists.
  expect(spies.onDone).toHaveBeenCalledOnce()
  expect(spies.onDone.mock.invocationCallOrder[0]).toBeLessThan(spies.replaceSession.mock.invocationCallOrder[0] ?? 0)
})

it('leads back to sign-in when the temporary session has ended', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ code: 'INVALID_TOKEN' }, { status: 401 }))
  const spies = open()
  await submit()
  await userEvent.click(await screen.findByRole('button', { name: 'Sign in' }))
  expect(spies.forgetSession).toHaveBeenCalledOnce()
  expect(spies.onOpenSignIn).toHaveBeenCalledOnce()
})

it('signs out, and says so when that fails', async () => {
  const spies = open('en', vi.fn(async () => undefined).mockRejectedValueOnce(new Error('offline')))
  const button = screen.getByRole('button', { name: 'Sign out' })
  await userEvent.click(button)
  expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong. Try again.')
  await userEvent.click(button)
  expect(spies.logout).toHaveBeenCalledTimes(2)
})
