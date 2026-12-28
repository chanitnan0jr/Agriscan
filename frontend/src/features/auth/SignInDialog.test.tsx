import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent, { type UserEvent } from '@testing-library/user-event'
import { useRef, useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, useLocation } from 'react-router'
import { ApiError } from '../../shared/api/client'
import { failureText, LocaleContext, type Locale } from '../../shared/i18n/locale'
import { AuthContext, type AuthContextValue, type AuthSession } from './auth'
import { SignInDialog } from './SignInDialog'

const mockSession: AuthSession = {
  accessToken: 'tok',
  expiresIn: 900,
  user: { id: 1, email: 'nida@tu.ac.th', name: 'Nida', role: 'researcher', must_change_password: false },
  permissions: [],
}

const wrongCredentials = {
  en: 'The email or password is wrong.',
  th: 'อีเมลหรือรหัสผ่านไม่ถูกต้อง',
} as const

const unreachableServer = {
  en: 'The server cannot be reached. Check your connection and try again.',
  th: 'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้ กรุณาตรวจสอบการเชื่อมต่อแล้วลองใหม่',
} as const

const forgotPasswordLink = {
  en: 'Forgot your password?',
  th: 'ลืมรหัสผ่าน?',
} as const

const temporaryExpiredText = {
  en: 'Your temporary password has expired. Ask an administrator for a new one.',
  th: 'รหัสผ่านชั่วคราวหมดอายุแล้ว กรุณาขอรหัสใหม่จากผู้ดูแลระบบ',
} as const

const serviceUnavailableText = {
  en: 'The service is not available right now. Please try again in a moment.',
  th: 'ระบบยังไม่พร้อมใช้งานชั่วคราว กรุณาลองใหม่อีกครั้ง',
} as const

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
            restoreFailed: false,
            restoreSession: () => undefined,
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
    expect(passwordInput).toHaveClass('ws-field', 'pe-11!') // room for the button over its end
    expect(screen.getByLabelText('Email address')).not.toHaveClass('pe-11!')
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

    expect(await screen.findByRole('alert')).toHaveTextContent(unreachableServer.en)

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
    expect(screen.getByRole('alert')).toHaveTextContent(wrongCredentials.en)
    expect(first.login).not.toHaveBeenCalled()
    first.unmount()

    const second = renderDialog()
    await user.click(screen.getByRole('button', { name: 'open' }))
    screen.getByLabelText('Password').removeAttribute('name')
    fireEvent.submit(screen.getByRole('form', { name: 'Sign in' }))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent(wrongCredentials.en)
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
    ['the close button', (user: UserEvent) => user.click(screen.getByRole('button', { name: 'Close' }))],
    ['Escape', async () => screen.getByRole<HTMLDialogElement>('dialog').close()], // jsdom does not close on the key
    ['the forgot password link', (user: UserEvent) => user.click(screen.getByRole('link', { name: forgotPasswordLink.en }))],
  ])('opens with empty fields after it was closed with %s', async (_, close) => {
    const user = userEvent.setup()
    renderDialog()
    await user.click(screen.getByRole('button', { name: 'open' }))
    await user.type(screen.getByLabelText('Email address'), 'a@example.invalid')
    await user.type(screen.getByLabelText('Password'), 'secret-pass')

    await close(user)
    await user.click(screen.getByRole('button', { name: 'open' }))
    expect(screen.getByLabelText('Email address')).toHaveValue('')
    expect(screen.getByLabelText('Password')).toHaveValue('')
  })

  it('empties the fields of a dialog closed while a sign-in is under way, which still ends as before', async () => {
    const user = userEvent.setup()
    let resolveLogin: () => void = () => undefined
    const login = vi.fn(() => new Promise<void>((resolve) => {
      resolveLogin = resolve
    }))
    renderDialog({ login })
    await user.click(screen.getByRole('button', { name: 'open' }))
    const dialog = screen.getByRole('dialog')
    await user.type(screen.getByLabelText('Email address'), 'a@example.invalid')
    await user.type(screen.getByLabelText('Password'), 'secret-pass')
    await user.click(within(screen.getByRole('form')).getByRole('button', { name: 'Sign in' }))

    await user.click(screen.getByRole('button', { name: 'Close' }))
    await user.click(screen.getByRole('button', { name: 'open' }))
    expect(screen.getByLabelText('Email address')).toHaveValue('')
    expect(screen.getByLabelText('Password')).toHaveValue('')
    expect(screen.getByRole('button', { name: 'Please wait…' })).toBeDisabled()

    resolveLogin()
    await waitFor(() => expect(dialog).not.toHaveAttribute('open'))
    expect(login).toHaveBeenCalledExactlyOnceWith('a@example.invalid', 'secret-pass')
  })

  it('keeps what was typed after a wrong password while the dialog stays open', async () => {
    const user = userEvent.setup()
    renderDialog({ login: vi.fn().mockRejectedValue(new ApiError(401, 'INVALID_CREDENTIALS', 'invalid')) })
    await user.click(screen.getByRole('button', { name: 'open' }))
    await user.type(screen.getByLabelText('Email address'), 'a@example.invalid')
    await user.type(screen.getByLabelText('Password'), 'wrong-pass')
    await user.click(within(screen.getByRole('form')).getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(wrongCredentials.en)
    expect(screen.getByLabelText('Email address')).toHaveValue('a@example.invalid')
    expect(screen.getByLabelText('Password')).toHaveValue('wrong-pass')
  })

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
    ['en', serviceUnavailableText.en, wrongCredentials.en, 'Sign in', 'Email address', 'Password'],
    ['th', serviceUnavailableText.th, wrongCredentials.th, 'เข้าสู่ระบบ', 'อีเมล', 'รหัสผ่าน'],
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
    ['en', serviceUnavailableText.en, wrongCredentials.en, 'Sign out', 'Close'],
    ['th', serviceUnavailableText.th, wrongCredentials.th, 'ออกจากระบบ', 'ปิด'],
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
    ['en', 'RATE_LIMIT_EXCEEDED', failureText('rate', 'en')],
    ['th', 'RATE_LIMIT_EXCEEDED', failureText('rate', 'th')],
    ['en', 'SERVICE_UNAVAILABLE', 'Google sign-in is not available now. Use your email and password.'],
    ['th', 'SERVICE_UNAVAILABLE', 'ขณะนี้เข้าสู่ระบบด้วย Google ไม่ได้ กรุณาใช้อีเมลและรหัสผ่าน'],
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

const fieldLabels = {
  en: { email: 'Email address', password: 'Password', signIn: 'Sign in', signOut: 'Sign out' },
  th: { email: 'อีเมล', password: 'รหัสผ่าน', signIn: 'เข้าสู่ระบบ', signOut: 'ออกจากระบบ' },
} as const

type CauseCase = {
  readonly name: string
  readonly error: unknown
  readonly expected: Record<Locale, string>
}

const generalFailure = { en: failureText('failed', 'en'), th: failureText('failed', 'th') } as const
const rateLimited = { en: failureText('rate', 'en'), th: failureText('rate', 'th') } as const

const signInCauses: readonly CauseCase[] = [
  {
    name: 'INVALID_CREDENTIALS',
    error: new ApiError(401, 'INVALID_CREDENTIALS', 'invalid email or password'),
    expected: wrongCredentials,
  },
  {
    name: 'network TypeError',
    error: new TypeError('Failed to fetch'),
    expected: unreachableServer,
  },
  {
    name: 'TimeoutError after 15 s',
    error: new DOMException('The operation timed out.', 'TimeoutError'),
    expected: unreachableServer,
  },
  {
    name: 'an answer that is no session, as from the login page of a network',
    error: new Error('Invalid session response'),
    expected: unreachableServer,
  },
  {
    name: 'rate limit 429',
    error: new ApiError(429, 'TOO_MANY_REQUESTS', 'too many'),
    expected: rateLimited,
  },
  {
    name: 'temporary password expired',
    error: new ApiError(401, 'TEMPORARY_PASSWORD_EXPIRED', 'expired'),
    expected: temporaryExpiredText,
  },
  {
    name: 'service unavailable 503',
    error: new ApiError(503, 'SERVICE_UNAVAILABLE', 'down'),
    expected: serviceUnavailableText,
  },
  {
    name: 'other server error 500',
    error: new ApiError(500, 'INTERNAL_ERROR', 'boom'),
    expected: generalFailure,
  },
  {
    name: 'other 401 code is not guessed as wrong credentials',
    error: new ApiError(401, 'SOME_OTHER_401', 'unauthorized'),
    expected: generalFailure,
  },
]

const signOutCauses: readonly CauseCase[] = [
  {
    name: 'network TypeError',
    error: new TypeError('Failed to fetch'),
    expected: unreachableServer,
  },
  {
    name: 'TimeoutError after 15 s',
    error: new DOMException('The operation timed out.', 'TimeoutError'),
    expected: unreachableServer,
  },
  {
    name: 'rate limit 429',
    error: new ApiError(429, 'TOO_MANY_REQUESTS', 'too many'),
    expected: rateLimited,
  },
  {
    name: 'service unavailable 503',
    error: new ApiError(503, 'SERVICE_UNAVAILABLE', 'down'),
    expected: serviceUnavailableText,
  },
  {
    name: 'INVALID_CREDENTIALS says nothing about a password',
    error: new ApiError(401, 'INVALID_CREDENTIALS', 'invalid'),
    expected: generalFailure,
  },
  {
    name: 'TEMPORARY_PASSWORD_EXPIRED says nothing about a password',
    error: new ApiError(401, 'TEMPORARY_PASSWORD_EXPIRED', 'expired'),
    expected: generalFailure,
  },
  {
    name: 'other server error 500',
    error: new ApiError(500, 'INTERNAL_ERROR', 'boom'),
    expected: generalFailure,
  },
]

function deferredVoid() {
  let resolve: () => void = () => undefined
  let reject: (reason: unknown) => void = () => undefined
  const promise = new Promise<void>((res, rej) => {
    resolve = () => res()
    reject = rej
  })
  return { promise, resolve, reject }
}

describe('SignInDialog failure messages', () => {
  it.each(
    (['en', 'th'] as const).flatMap((locale) =>
      signInCauses.map((cause) => ({
        locale,
        causeName: cause.name,
        error: cause.error,
        expected: cause.expected[locale],
      })),
    ),
  )('sign-in [$locale] $causeName', async ({ locale, error, expected }) => {
    const user = userEvent.setup()
    const login = vi.fn().mockRejectedValue(error)
    renderDialog({ locale, login })
    await user.click(screen.getByRole('button', { name: 'open' }))
    await user.type(screen.getByLabelText(fieldLabels[locale].email), 'a@example.invalid')
    await user.type(screen.getByLabelText(fieldLabels[locale].password), 'typed-secret')
    await user.click(screen.getByRole('button', { name: fieldLabels[locale].signIn }))

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toBe(expected)
    expect(screen.getAllByRole('alert')).toHaveLength(1)
    expect(alert.textContent).not.toContain('typed-secret')
    expect(login).toHaveBeenCalledTimes(1)
  })

  it.each(
    (['en', 'th'] as const).flatMap((locale) =>
      signOutCauses.map((cause) => ({
        locale,
        causeName: cause.name,
        error: cause.error,
        expected: cause.expected[locale],
      })),
    ),
  )('sign-out [$locale] $causeName', async ({ locale, error, expected }) => {
    const user = userEvent.setup()
    const logout = vi.fn().mockRejectedValue(error)
    renderDialog({ locale, session: mockSession, logout })
    await user.click(screen.getByRole('button', { name: 'open' }))
    expect(screen.queryByText(forgotPasswordLink[locale])).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: fieldLabels[locale].signOut }))

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toBe(expected)
    expect(screen.getAllByRole('alert')).toHaveLength(1)
    expect(alert.textContent).not.toMatch(locale === 'en' ? /password/i : /รหัสผ่าน/)
    expect(logout).toHaveBeenCalledTimes(1)
  })

  it('hides the current alert while the next try is pending, then shows the next cause', async () => {
    const user = userEvent.setup()
    const pendingTry = deferredVoid()
    const login = vi
      .fn()
      .mockRejectedValueOnce(new ApiError(401, 'INVALID_CREDENTIALS', 'invalid'))
      .mockReturnValueOnce(pendingTry.promise)
    renderDialog({ login })
    await user.click(screen.getByRole('button', { name: 'open' }))
    await user.type(screen.getByLabelText('Email address'), 'a@example.invalid')
    await user.type(screen.getByLabelText('Password'), 'secret-pass')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(wrongCredentials.en)

    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(screen.getByRole('button', { name: 'Please wait…' })).toBeDisabled()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    pendingTry.reject(new TypeError('Failed to fetch'))
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(unreachableServer.en))
    expect(screen.getAllByRole('alert')).toHaveLength(1)
  })

  it('shows only one alert when a Google error is in the address and a password try runs', async () => {
    const user = userEvent.setup()
    const pendingTry = deferredVoid()
    const login = vi
      .fn()
      .mockReturnValueOnce(pendingTry.promise)
      .mockRejectedValueOnce(new ApiError(429, 'TOO_MANY_REQUESTS', 'rate'))
    renderDialog({ login, path: '/?signin_error=ACCOUNT_NOT_INVITED' })
    expect((await screen.findByRole('alert')).textContent).toBe('This Google account has not been invited, or it is switched off. Ask an administrator.')
    expect(screen.getAllByRole('alert')).toHaveLength(1)

    await user.type(screen.getByLabelText('Email address'), 'a@example.invalid')
    await user.type(screen.getByLabelText('Password'), 'secret-pass')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    pendingTry.reject(new TypeError('Failed to fetch'))
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(unreachableServer.en))
    expect(screen.getAllByRole('alert')).toHaveLength(1)

    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(rateLimited.en)
    expect(screen.getAllByRole('alert')).toHaveLength(1)

    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.getByTestId('address')).toHaveTextContent('/')
    await user.click(screen.getByRole('button', { name: 'open' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('re-renders the shown message and hint in the new language without retrying', async () => {
    const user = userEvent.setup()
    const login = vi.fn().mockRejectedValue(new ApiError(401, 'INVALID_CREDENTIALS', 'invalid'))

    function Switchable() {
      const [locale, setLocale] = useState<Locale>('en')
      const dialogRef = useRef<HTMLDialogElement>(null)
      return (
        <MemoryRouter>
          <LocaleContext value={{ locale, setLocale }}>
            <AuthContext
              value={{
                session: null,
                initializing: false,
                restoreFailed: false,
                restoreSession: () => undefined,
                login,
                forgetSession: () => undefined,
                replaceSession: () => undefined,
                renameUser: () => undefined,
                logout: async () => undefined,
                can: () => false,
              }}
            >
              <button type="button" onClick={() => dialogRef.current?.showModal()}>open</button>
              <button type="button" onClick={() => setLocale((prev) => (prev === 'en' ? 'th' : 'en'))}>switch-language</button>
              <SignInDialog dialog={dialogRef} />
            </AuthContext>
          </LocaleContext>
        </MemoryRouter>
      )
    }

    render(<Switchable />)
    await user.click(screen.getByRole('button', { name: 'open' }))
    expect(screen.getByRole('link', { name: forgotPasswordLink.en })).toBeVisible()
    await user.type(screen.getByLabelText('Email address'), 'a@example.invalid')
    await user.type(screen.getByLabelText('Password'), 'secret-pass')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect((await screen.findByRole('alert')).textContent).toBe(wrongCredentials.en)

    await user.click(screen.getByRole('button', { name: 'switch-language' }))
    expect(screen.getByRole('alert').textContent).toBe(wrongCredentials.th)
    expect(screen.getByRole('link', { name: forgotPasswordLink.th })).toBeVisible()
    expect(screen.getAllByRole('alert')).toHaveLength(1)
    expect(login).toHaveBeenCalledTimes(1)
  })
})

describe('SignInDialog forgot-password link', () => {
  it.each([
    ['en', 'Password', 'Sign in'],
    ['th', 'รหัสผ่าน', 'เข้าสู่ระบบ'],
  ] as const)('stands between the password field and Sign in, closes the dialog and opens its page (%s)', async (locale, passwordLabel, signInLabel) => {
    const user = userEvent.setup()
    renderDialog({ locale })
    await user.click(screen.getByRole('button', { name: 'open' }))

    const link = screen.getByRole('link', { name: forgotPasswordLink[locale] })
    expect(screen.getByLabelText(passwordLabel).compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0)
    expect(link.compareDocumentPosition(screen.getByRole('button', { name: signInLabel })) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0)

    await user.click(link)
    expect(screen.getByTestId('address')).toHaveTextContent('/forgot-password')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('is absent when somebody is signed in', async () => {
    const user = userEvent.setup()
    renderDialog({ session: mockSession })
    await user.click(screen.getByRole('button', { name: 'open' }))
    expect(screen.queryByText(forgotPasswordLink.en)).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Password')).not.toBeInTheDocument()
  })
})

it.each([
  ['en', 'Use your invited account.'],
  ['th', 'ใช้บัญชีที่ได้รับเชิญ'],
] as const)('welcomes any invited account in %s', async (locale, subtitle) => {
  renderDialog({ locale })
  await userEvent.click(screen.getByRole('button', { name: 'open' }))
  expect(within(screen.getByRole('dialog')).getByText(subtitle)).toBeVisible()
})
