import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LocaleContext, type Locale } from '../../shared/i18n/locale'
import { AuthContext, type AuthContextValue, type AuthSession } from './auth'
import { SignInDialog } from './SignInDialog'

const mockSession: AuthSession = {
  accessToken: 'tok',
  expiresIn: 900,
  user: { id: 1, email: 'nida@tu.ac.th', name: 'Nida', role: 'researcher' },
  permissions: [],
}

function renderDialog(options: {
  locale?: Locale
  session?: AuthSession | null
  login?: AuthContextValue['login']
  logout?: AuthContextValue['logout']
} = {}) {
  const login = options.login ?? vi.fn(async () => undefined)
  const logout = options.logout ?? vi.fn(async () => undefined)

  function Wrapper() {
    const dialogRef = useRef<HTMLDialogElement>(null)
    return (
      <LocaleContext value={{ locale: options.locale ?? 'en', setLocale: () => undefined }}>
        <AuthContext
          value={{
            session: options.session ?? null,
            initializing: false,
            login,
            logout,
            can: () => false,
          }}
        >
          <button type="button" onClick={() => dialogRef.current?.showModal()}>
            open
          </button>
          <SignInDialog dialog={dialogRef} />
        </AuthContext>
      </LocaleContext>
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

  it('renders Thai labels when locale is th', async () => {
    const user = userEvent.setup()
    renderDialog({ locale: 'th' })
    await user.click(screen.getByRole('button', { name: 'open' }))

    expect(screen.getByRole('heading', { name: 'เข้าสู่ระบบ' })).toBeInTheDocument()
    expect(screen.getByLabelText('อีเมล')).toBeInTheDocument()
    expect(screen.getByLabelText('รหัสผ่าน')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'เข้าสู่ระบบด้วย Google' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'ปิด' })).toBeInTheDocument()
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

    const { container } = renderDialog({ login })
    await user.click(screen.getByRole('button', { name: 'open' }))
    await user.type(screen.getByLabelText('Email address'), 'nida@tu.ac.th')
    await user.type(screen.getByLabelText('Password'), 'pw')

    const form = container.querySelector('form')
    if (!form) throw new Error('expected form')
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
    const form1 = first.container.querySelector('form')
    const email1 = form1?.querySelector('input[name="email"]')
    if (!form1 || !email1) throw new Error('expected email input')
    email1.removeAttribute('name')
    fireEvent.submit(form1)
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(first.login).not.toHaveBeenCalled()
    first.unmount()

    const second = renderDialog()
    await user.click(screen.getByRole('button', { name: 'open' }))
    const form2 = second.container.querySelector('form')
    const pass2 = form2?.querySelector('input[name="password"]')
    if (!form2 || !pass2) throw new Error('expected password input')
    pass2.removeAttribute('name')
    fireEvent.submit(form2)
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
