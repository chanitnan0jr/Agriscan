import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, useLocation } from 'react-router'
import { ApiError } from '../../shared/api/client'
import { LocaleContext, type Locale } from '../../shared/i18n/locale'
import { AuthContext, type AuthContextValue, type AuthSession } from './auth'
import { SignInDialog } from './SignInDialog'

const mockSession: AuthSession = {
  accessToken: 'tok',
  expiresIn: 900,
  user: { id: 1, email: 'nida@tu.ac.th', name: 'Nida', role: 'researcher', must_change_password: false },
  permissions: [],
}

function Address() {
  const { pathname, search } = useLocation()
  return <output data-testid="address">{pathname + search}</output>
}

function renderDialog(options: {
  locale?: Locale
  session?: AuthSession | null
  login?: AuthContextValue['login']
  logout?: AuthContextValue['logout']
  path?: string
} = {}) {
  const login = options.login ?? vi.fn(async () => undefined)
  const logout = options.logout ?? vi.fn(async () => undefined)

  function Wrapper() {
    const dialogRef = useRef<HTMLDialogElement>(null)
    return (
      <MemoryRouter initialEntries={[options.path ?? '/']}><Address /><LocaleContext value={{ locale: options.locale ?? 'en', setLocale: () => undefined }}>
        <AuthContext
          value={{
            session: options.session ?? null,
            initializing: false,
            login,
            forgetSession: () => undefined,
            replaceSession: () => undefined, renameUser: () => undefined,
            logout,
            can: () => false,
          }}
        >
          <button type="button" onClick={() => dialogRef.current?.showModal()}>
            open
          </button>
          <SignInDialog dialog={dialogRef} />
        </AuthContext>
      </LocaleContext></MemoryRouter>
    )
  }

  return { ...render(<Wrapper />), login, logout }
}

afterEach(() => {
  window.history.replaceState({}, '', '/')
  vi.restoreAllMocks()
})

describe('SignInDialog', () => {
  it('submits credentials, resets form, closes dialog, and exposes Google SSO link with encoded redirect_to', async () => {
    const user = userEvent.setup()
    window.history.replaceState({}, '', '/dashboard?region=North')
    const { login } = renderDialog({ locale: 'en' })

    await user.click(screen.getByRole('button', { name: 'open' }))
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveAttribute('open')
    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Continue with Google' })).toHaveAttribute(
      'href',
      '/api/v1/auth/google/start?redirect_to=%2Fdashboard%3Fregion%3DNorth',
    )

    const emailInput = screen.getByLabelText('Email address')
    const passwordInput = screen.getByLabelText('Password')
    await user.type(emailInput, 'nida@tu.ac.th')
    await user.type(passwordInput, 'strongpass')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))

    await waitFor(() => expect(login).toHaveBeenCalledWith('nida@tu.ac.th', 'strongpass'))
    expect(emailInput).toHaveValue('')
    expect(dialog).not.toHaveAttribute('open')
  })

  it('toggles password visibility and resets it when the dialog closes', async () => {
    const user = userEvent.setup()
    renderDialog({ locale: 'en' })
    await user.click(screen.getByRole('button', { name: 'open' }))

    const passwordInput = screen.getByLabelText('Password')
    expect(passwordInput).toHaveAttribute('type', 'password')
    const toggle = screen.getByRole('button', { name: 'Show password' })
    expect(toggle).toHaveAttribute('aria-pressed', 'false')

    await user.click(toggle)
    expect(passwordInput).toHaveAttribute('type', 'text')
    expect(screen.getByRole('button', { name: 'Hide password' })).toHaveAttribute('aria-pressed', 'true')

    await user.click(screen.getByRole('button', { name: 'Close' }))
    await user.click(screen.getByRole('button', { name: 'open' }))
    expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'password')
  })

  it('renders Thai labels when locale is th', async () => {
    const user = userEvent.setup()
    renderDialog({ locale: 'th' })
    await user.click(screen.getByRole('button', { name: 'open' }))

    expect(screen.getByRole('heading', { name: 'เข้าสู่ระบบ' })).toBeInTheDocument()
    expect(screen.getByLabelText('อีเมล')).toBeInTheDocument()
    expect(screen.getByLabelText('รหัสผ่าน')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'แสดงรหัสผ่าน' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'เข้าสู่ระบบด้วย Google' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'ปิด' })).toBeInTheDocument()
    expect(screen.getByText('หรือ')).toBeInTheDocument()
  })

  it('shows alert on login failure and clears alert when dialog closes', async () => {
    const user = userEvent.setup()
    renderDialog({
      login: vi.fn(async () => {
        throw new Error('401')
      }),
    })

    await user.click(screen.getByRole('button', { name: 'open' }))
    await user.type(screen.getByLabelText('Email address'), 'bad@tu.ac.th')
    await user.type(screen.getByLabelText('Password'), 'wrong')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The request failed. Check your credentials or try again.',
    )

    await user.click(screen.getByRole('button', { name: 'Close' }))
    await user.click(screen.getByRole('button', { name: 'open' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('blocks duplicate submission and preserves pending state if close event fires while pending', async () => {
    const user = userEvent.setup()
    let resolveLogin!: () => void
    const login = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveLogin = resolve
        }),
    )

    renderDialog({ login })
    await user.click(screen.getByRole('button', { name: 'open' }))
    await user.type(screen.getByLabelText('Email address'), 'nida@tu.ac.th')
    await user.type(screen.getByLabelText('Password'), 'pw')

    const form = screen.getByRole('form', { name: 'Sign in' })
    const submitEvent = new Event('submit', { bubbles: true, cancelable: true })
    fireEvent(form, submitEvent)
    expect(submitEvent.defaultPrevented).toBe(true)
    expect(screen.getByRole('button', { name: 'Please wait…' })).toBeDisabled()

    // Second submit while pending must be ignored
    fireEvent.submit(form)
    expect(login).toHaveBeenCalledTimes(1)

    // Close event while pending must not overwrite pending state
    const dialog = screen.getByRole('dialog')
    fireEvent(dialog, new Event('close'))
    expect(screen.getByRole('button', { name: 'Please wait…' })).toBeDisabled()

    resolveLogin()
    await waitFor(() => expect(dialog).not.toHaveAttribute('open'))
  })

  it('rejects FormData when either email or password field alone is missing', async () => {
    const user = userEvent.setup()
    const first = renderDialog()
    await user.click(screen.getByRole('button', { name: 'open' }))
    screen.getByLabelText('Email address').removeAttribute('name')
    fireEvent.submit(screen.getByRole('form', { name: 'Sign in' }))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(first.login).not.toHaveBeenCalled()
    first.unmount()

    const second = renderDialog()
    await user.click(screen.getByRole('button', { name: 'open' }))
    screen.getByLabelText('Password').removeAttribute('name')
    fireEvent.submit(screen.getByRole('form', { name: 'Sign in' }))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(second.login).not.toHaveBeenCalled()
  })

  it('shows signed-in profile, disables button during pending sign-out, and handles failure/success', async () => {
    const user = userEvent.setup()
    let resolveLogout!: () => void
    const logout = vi
      .fn<AuthContextValue['logout']>()
      .mockRejectedValueOnce(new Error('503'))
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            resolveLogout = resolve
          }),
      )

    renderDialog({ session: mockSession, logout })
    await user.click(screen.getByRole('button', { name: 'open' }))

    expect(screen.getByRole('heading', { name: 'Nida' })).toBeInTheDocument()
    expect(screen.getByText('nida@tu.ac.th')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Continue with Google' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(await screen.findByRole('alert')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(screen.getByRole('button', { name: 'Please wait…' })).toBeDisabled()
    resolveLogout()
    await waitFor(() => expect(screen.getByRole('dialog', { hidden: true })).not.toHaveAttribute('open'))
  })
})

describe('SignInDialog accounts', () => {
  it.each([
    ['en', 'Your temporary password has expired. Ask an administrator for a new one.', 'Sign in', 'Email address', 'Password'],
    ['th', 'รหัสผ่านชั่วคราวหมดอายุแล้ว กรุณาขอรหัสใหม่จากผู้ดูแลระบบ', 'เข้าสู่ระบบ', 'อีเมล', 'รหัสผ่าน'],
  ] as const)('tells an expired temporary password apart from wrong credentials (%s)', async (locale, message, signIn, email, password) => {
    const user = userEvent.setup()
    const login = vi.fn()
      .mockRejectedValueOnce(new ApiError(401, 'TEMPORARY_PASSWORD_EXPIRED', 'expired'))
      .mockRejectedValueOnce(new ApiError(401, 'INVALID_CREDENTIALS', 'invalid'))
    renderDialog({ locale, login })
    await user.click(screen.getByRole('button', { name: 'open' }))
    await user.type(screen.getByLabelText(email), 'a@example.invalid')
    await user.type(screen.getByLabelText(password), 'temporary-pass')
    const form = within(screen.getByRole('form'))
    await user.click(form.getByRole('button', { name: signIn }))
    expect(await screen.findByRole('alert')).toHaveTextContent(message)
    await user.click(form.getByRole('button', { name: signIn }))
    await waitFor(() => expect(screen.getByRole('alert')).not.toHaveTextContent(message))
  })

  it.each([
    ['en', 'The service is not available right now. Please try again in a moment.', 'The request failed. Check your credentials or try again.', 'Sign in', 'Email address', 'Password'],
    ['th', 'ระบบยังไม่พร้อมใช้งานชั่วคราว กรุณาลองใหม่อีกครั้ง', 'ดำเนินการไม่สำเร็จ กรุณาตรวจข้อมูลบัญชีหรือลองใหม่', 'เข้าสู่ระบบ', 'อีเมล', 'รหัสผ่าน'],
  ] as const)('explains a 503 on sign-in as temporary unavailability instead of bad credentials (%s)', async (locale, unavailable, credentialsError, signIn, email, password) => {
    const user = userEvent.setup()
    const login = vi.fn()
      .mockRejectedValueOnce(new ApiError(503, 'SERVICE_UNAVAILABLE', 'unavailable'))
      .mockRejectedValueOnce(new ApiError(401, 'INVALID_CREDENTIALS', 'invalid'))
    renderDialog({ locale, login })
    await user.click(screen.getByRole('button', { name: 'open' }))
    await user.type(screen.getByLabelText(email), 'a@example.invalid')
    await user.type(screen.getByLabelText(password), 'secret-pass')
    const form = within(screen.getByRole('form'))
    await user.click(form.getByRole('button', { name: signIn }))
    expect(await screen.findByRole('alert')).toHaveTextContent(unavailable)
    expect(screen.getByRole('alert')).not.toHaveTextContent(credentialsError)

    await user.click(form.getByRole('button', { name: signIn }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(credentialsError))
    expect(screen.getByRole('alert')).not.toHaveTextContent(unavailable)
  })

  it.each([
    ['en', 'The service is not available right now. Please try again in a moment.', 'The request failed. Check your credentials or try again.', 'Sign out', 'Close'],
    ['th', 'ระบบยังไม่พร้อมใช้งานชั่วคราว กรุณาลองใหม่อีกครั้ง', 'ดำเนินการไม่สำเร็จ กรุณาตรวจข้อมูลบัญชีหรือลองใหม่', 'ออกจากระบบ', 'ปิด'],
  ] as const)('explains a 503 on sign-out as temporary unavailability instead of bad credentials (%s)', async (locale, unavailable, credentialsError, signOut, close) => {
    const user = userEvent.setup()
    const logout = vi.fn().mockRejectedValue(new ApiError(503, 'SERVICE_UNAVAILABLE', 'unavailable'))
    renderDialog({ locale, session: mockSession, logout })
    await user.click(screen.getByRole('button', { name: 'open' }))
    await user.click(screen.getByRole('button', { name: signOut }))
    expect(await screen.findByRole('alert')).toHaveTextContent(unavailable)
    expect(screen.getByRole('alert')).not.toHaveTextContent(credentialsError)
    expect(logout).toHaveBeenCalledTimes(1)

    await user.click(screen.getByRole('button', { name: close }))
    await user.click(screen.getByRole('button', { name: 'open' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('links a signed-in user to the account page next to sign out, and closes', async () => {
    const user = userEvent.setup()
    renderDialog({ session: mockSession })
    await user.click(screen.getByRole('button', { name: 'open' }))
    const link = screen.getByRole('link', { name: 'My account' })
    expect(link).toHaveAttribute('href', '/account')
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeVisible()
    await user.click(link)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it.each([
    ['a guest', null],
    ['a temporary password session', { ...mockSession, user: { ...mockSession.user, must_change_password: true } }],
  ])('has no account link for %s', async (_, session) => {
    renderDialog({ session })
    await userEvent.click(screen.getByRole('button', { name: 'open' }))
    expect(screen.queryByRole('link', { name: 'My account' })).not.toBeInTheDocument()
  })
})

describe('SignInDialog after a failed Google sign-in', () => {
  it.each([
    ['en', 'ACCOUNT_NOT_INVITED', 'This Google account has not been invited, or it is switched off. Ask an administrator.'],
    ['en', 'INTERNAL_ERROR', 'Google sign-in did not work. Please try again.'],
    ['th', 'ACCOUNT_NOT_INVITED', 'บัญชี Google นี้ยังไม่ได้รับเชิญหรือถูกปิดใช้งาน กรุณาติดต่อผู้ดูแลระบบ'],
    ['th', 'VALIDATION_ERROR', 'เข้าสู่ระบบด้วย Google ไม่สำเร็จ กรุณาลองใหม่'],
  ] as const)('opens by itself in %s and explains %s', async (locale, code, message) => {
    renderDialog({ locale, path: '/?signin_error=' + code })
    expect(await screen.findByRole('dialog')).toHaveAttribute('open')
    expect(screen.getByRole('alert')).toHaveTextContent(message)
  })

  it('does not carry the error into the address a retry returns to', async () => {
    window.history.replaceState({}, '', '/?signin_error=INTERNAL_ERROR&region=North')
    renderDialog({ path: '/?signin_error=INTERNAL_ERROR&region=North' })
    await screen.findByRole('dialog')
    expect(screen.getByRole('link', { name: 'Continue with Google' })).toHaveAttribute('href', '/api/v1/auth/google/start?redirect_to=%2F%3Fregion%3DNorth')
  })

  it('drops the parameter, and only that one, when the dialog closes', async () => {
    renderDialog({ path: '/?signin_error=ACCOUNT_NOT_INVITED&region=North' })
    const dialog = await screen.findByRole('dialog')
    // jsdom leaves the close event to the test.
    fireEvent(dialog, new Event('close'))
    expect(screen.getByTestId('address')).toHaveTextContent('/?region=North')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('stays closed on an ordinary address, and closing it leaves the address alone', async () => {
    renderDialog({ path: '/?region=North' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'open' }))
    fireEvent(screen.getByRole('dialog'), new Event('close'))
    expect(screen.getByTestId('address')).toHaveTextContent('/?region=North')
  })
})
