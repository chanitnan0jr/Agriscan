import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { MemoryRouter } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import { ApiError } from '../../shared/api/client'
import { LocaleContext, type Locale } from '../../shared/i18n/locale'
import { AuthContext, useAuth, type AuthSession } from '../auth/auth'
import { AuthProvider } from '../auth/AuthProvider'
import type { Account } from './accountApi'
import AccountPage from './AccountPage'

const account: Account = {
  email: 'a@lab.example', name: 'Nida', role: 'researcher', has_password: true, must_change_password: false,
  google_email: null, created_at: '2026-01-02T03:04:05Z',
}
const session: AuthSession = {
  accessToken: 'old', expiresIn: 900, permissions: [],
  user: { id: 1, email: 'a@lab.example', name: 'Nida', role: 'researcher', must_change_password: false },
}
const fresh = { access_token: 'fresh', expires_in: 900, permissions: [], user: session.user }

const spies = { forgetSession: vi.fn(), onOpenSignIn: vi.fn(), logout: vi.fn() }

function Host({ locale, signedIn }: { locale: Locale; signedIn: boolean }) {
  const [current, setCurrent] = useState<AuthSession | null>(signedIn ? session : null)
  return (
    <MemoryRouter>
      <LocaleContext value={{ locale, setLocale: () => undefined }}>
        <AuthContext value={{
          session: current, initializing: false, restoreFailed: false, restoreSession: vi.fn(), login: vi.fn(), logout: spies.logout, can: () => false,
          forgetSession: spies.forgetSession, replaceSession: setCurrent,
          renameUser: (userId, name) => setCurrent((prev) => (prev?.user.id === userId ? { ...prev, user: { ...prev.user, name } } : prev)),
        }}>
          <p>header: {current?.user.name} {current?.accessToken}</p>
          <AccountPage onOpenSignIn={spies.onOpenSignIn} theme={{ dark: false, toggle: () => undefined }} />
        </AuthContext>
      </LocaleContext>
    </MemoryRouter>
  )
}

const open = (locale: Locale = 'en', signedIn = true) => render(<Host locale={locale} signedIn={signedIn} />)

afterEach(() => {
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

it('asks a guest to sign in and requests nothing', async () => {
  const request = vi.spyOn(globalThis, 'fetch')
  open('en', false)
  expect(screen.getByRole('heading', { name: 'Sign in to manage your account' })).toBeVisible()
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
  expect(spies.onOpenSignIn).toHaveBeenCalledOnce()
  expect(request).not.toHaveBeenCalled()
})

it.each([
  ['en', null, 'My account', 'Security', 'Not connected', 'neutral', 'Your account links automatically when you first sign in with a matching Gmail or Google Workspace address.'],
  ['en', 'a@gmail.example', 'My account', 'Security', 'Connected', 'success', 'Connected as a@gmail.example.'],
  ['th', 'a@gmail.example', 'บัญชีของฉัน', 'ความปลอดภัย', 'เชื่อมต่อแล้ว', 'success', 'เชื่อมต่อกับ a@gmail.example'],
] as const)('shows the three cards with Google status and heading hierarchy (%s, %s)', async (locale, google, title, securityTitle, badge, tone, detail) => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ ...account, google_email: google }))
  open(locale)
  expect(screen.getByRole('heading', { level: 1, name: title })).toBeVisible()
  expect(screen.getByRole('status')).toBeVisible()
  const security = await screen.findByRole('region', { name: securityTitle })
  expect(screen.getAllByRole('region')).toHaveLength(3)
  expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(3)
  expect(within(security).getAllByRole('heading', { level: 3 })).toHaveLength(3)
  const statusBadge = within(security).getByText(badge)
  expect(statusBadge).toBeVisible()
  expect(statusBadge).toHaveAttribute('data-tone', tone)
  expect(within(security).getByText(detail)).toBeVisible()
})

it('offers a retry when loading fails', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({}, { status: 500 })).mockResolvedValue(Response.json(account))
  open()
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not load your account.')
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(await screen.findByRole('form', { name: 'Profile' })).toBeVisible()
})

it('offers to sign in again, not a retry, when the session has expired', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ code: 'INVALID_TOKEN' }, { status: 401 }))
  open()
  expect(await screen.findByRole('alert')).toHaveTextContent('Your session has expired.')
  expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
  expect(spies.forgetSession).toHaveBeenCalledOnce()
  expect(spies.onOpenSignIn).toHaveBeenCalledOnce()
})

it('updates the displayed profile and session name after saving it', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json(account)).mockResolvedValue(Response.json({ ...account, name: 'Nida K' }))
  open()
  const profile = await screen.findByRole('form', { name: 'Profile' })
  await userEvent.type(within(profile).getByRole('textbox', { name: /^Display name/ }), ' K')
  expect(within(profile).getByText('Nida')).toBeVisible()
  await userEvent.click(within(profile).getByRole('button', { name: 'Save name' }))
  expect(await screen.findByText('header: Nida K old')).toBeVisible()
  expect(within(profile).getByText('Nida K')).toBeVisible()
  expect(within(profile).getByText('NK')).toBeVisible()
  expect(within(profile).getByRole('status')).toHaveTextContent('Your name was saved.')
})

it('signs out of every device and then asks to sign in', async () => {
  const request = vi.spyOn(globalThis, 'fetch').mockImplementation(async (path) => {
    if (path === '/api/v1/auth/refresh') return Response.json(fresh)
    return path === '/api/v1/auth/logout-all' ? new Response(null, { status: 204 }) : Response.json(account)
  })
  render(
    <MemoryRouter>
      <LocaleContext value={{ locale: 'en', setLocale: () => undefined }}>
        <AuthProvider><AccountPage onOpenSignIn={spies.onOpenSignIn} theme={{ dark: false, toggle: () => undefined }} /></AuthProvider>
      </LocaleContext>
    </MemoryRouter>,
  )
  const security = await screen.findByRole('region', { name: 'Security' })
  await userEvent.click(within(security).getByRole('button', { name: 'Sign out of all devices' }))
  expect(await screen.findByRole('heading', { name: 'Sign in to manage your account' })).toBeVisible()
  expect(request).toHaveBeenLastCalledWith('/api/v1/auth/logout-all', expect.objectContaining({ method: 'POST', headers: { Authorization: 'Bearer fresh' } }))
})

it('leads back to sign-in when the session ended before signing out everywhere', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(account))
  open()
  const security = await screen.findByRole('region', { name: 'Security' })
  spies.logout.mockRejectedValueOnce(new ApiError(401, 'INVALID_TOKEN', ''))
  await userEvent.click(within(security).getByRole('button', { name: 'Sign out of all devices' }))
  await userEvent.click(await within(security).findByRole('button', { name: 'Sign in' }))
  expect(spies.forgetSession).toHaveBeenCalledOnce()
  expect(spies.onOpenSignIn).toHaveBeenCalledOnce()
})

async function submitPassword(formName: string, current: string | null) {
  const form = await screen.findByRole('form', { name: formName === 'Set password' ? 'Set a password' : formName })
  if (current) await userEvent.type(within(form).getByLabelText(/^Current password/), current)
  await userEvent.type(within(form).getByLabelText(/^New password/), 'a-long-new-secret')
  await userEvent.type(within(form).getByLabelText(/^Confirm new password/), 'a-long-new-secret')
  await userEvent.click(within(form).getByRole('button', { name: formName }))
}

it('keeps the form and its success message when the reload after a password change fails', async () => {
  const request = vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json(account))
    .mockResolvedValueOnce(Response.json(fresh))
    .mockResolvedValue(Response.json({}, { status: 500 }))
  open()
  await submitPassword('Change password', 'old-password')
  expect(await screen.findByText('header: Nida fresh')).toBeVisible()
  await waitFor(() => expect(request).toHaveBeenCalledTimes(3))
  const form = screen.getByRole('form', { name: 'Change password' })
  expect(within(form).getByRole('status')).toHaveTextContent('Your password was changed.')
  await waitFor(() => expect(within(form).getByRole('status')).toHaveFocus())
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

it('turns "set a password" into "change password" without losing the success message or focus', async () => {
  vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json({ ...account, has_password: false }))
    .mockResolvedValueOnce(Response.json(fresh))
    // The reload never answers: the switch must not depend on it.
    .mockReturnValue(new Promise(() => undefined))
  open()
  expect(await screen.findByRole('heading', { level: 3, name: 'Set a password' })).toBeVisible()
  await submitPassword('Set password', null)
  const form = await screen.findByRole('form', { name: 'Change password' })
  expect(within(form).getByLabelText(/^Current password/)).toHaveValue('')
  expect(within(form).getByRole('status')).toHaveTextContent('Your password was set.')
  await waitFor(() => expect(within(form).getByRole('status')).toHaveFocus())
})

function SessionProbe() {
  const { session: current } = useAuth()
  return <p>header: {current?.user.name} {current?.accessToken}</p>
}

it('keeps the new access token when a name save answers after a password change', async () => {
  let answerName: (response: Response) => void = () => undefined
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (path, init) => {
    if (path === '/api/v1/auth/refresh') return Response.json({ ...fresh, access_token: 'old' })
    if (path === '/api/v1/auth/password') return Response.json(fresh)
    if (init?.method === 'PATCH') return new Promise<Response>((resolve) => { answerName = resolve })
    return Response.json(account)
  })
  render(
    <MemoryRouter>
      <LocaleContext value={{ locale: 'en', setLocale: () => undefined }}>
        <AuthProvider>
          <SessionProbe />
          <AccountPage onOpenSignIn={spies.onOpenSignIn} theme={{ dark: false, toggle: () => undefined }} />
        </AuthProvider>
      </LocaleContext>
    </MemoryRouter>,
  )
  const profile = await screen.findByRole('form', { name: 'Profile' })
  await userEvent.type(within(profile).getByRole('textbox', { name: /^Display name/ }), ' K')
  await userEvent.click(within(profile).getByRole('button', { name: 'Save name' }))
  await submitPassword('Change password', 'old-password')
  expect(await screen.findByText('header: Nida fresh')).toBeVisible()
  await act(async () => { answerName(Response.json({ ...account, name: 'Nida K' })) })
  expect(await screen.findByText('header: Nida K fresh')).toBeVisible()
})
