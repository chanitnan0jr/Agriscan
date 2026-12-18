import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LocaleContext, type Locale } from '../../shared/i18n/locale'
import { AuthContext, type AuthContextValue, type AuthSession } from './auth'
import { DevRoleSwitcher } from './DevRoleSwitcher'
import { DEV_PASSWORD } from './devAccounts'

const adminSession: AuthSession = {
  accessToken: 'tok',
  expiresIn: 900,
  user: { id: 1, email: 'dev-admin@agriscan.invalid', name: 'Dev Administrator', role: 'administrator' },
  permissions: [],
}

function renderSwitcher(options: {
  locale?: Locale
  session?: AuthSession | null
  login?: AuthContextValue['login']
  logout?: AuthContextValue['logout']
} = {}) {
  const login = options.login ?? vi.fn(async () => undefined)
  const logout = options.logout ?? vi.fn(async () => undefined)
  render(
    <LocaleContext value={{ locale: options.locale ?? 'en', setLocale: () => undefined }}>
      <AuthContext
        value={{
          session: options.session ?? null,
          initializing: false,
          login,
          logout,
          forgetSession: () => undefined,
          can: () => false,
        }}
      >
        <DevRoleSwitcher />
      </AuthContext>
    </LocaleContext>,
  )
  return { login, logout }
}

afterEach(() => vi.restoreAllMocks())

describe('DevRoleSwitcher', () => {
  it('shows Guest as the active role and lists the three dev accounts', async () => {
    const user = userEvent.setup()
    renderSwitcher()

    const trigger = screen.getByLabelText('Switch developer account')
    expect(trigger).toHaveTextContent('DEV')
    expect(trigger).toHaveTextContent('Guest')

    await user.click(trigger)
    expect(screen.getByRole('button', { name: 'Guest' })).toHaveAttribute('aria-current', 'true')
    expect(screen.getByRole('button', { name: /Administrator/ })).not.toHaveAttribute('aria-current')
    expect(screen.getByRole('button', { name: /Researcher A/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Researcher B/ })).toBeInTheDocument()
  })

  it('marks the signed-in dev account as current', async () => {
    const user = userEvent.setup()
    renderSwitcher({ session: adminSession })

    expect(screen.getByLabelText('Switch developer account')).toHaveTextContent('Administrator')

    await user.click(screen.getByLabelText('Switch developer account'))
    expect(screen.getByRole('button', { name: /Administrator/ })).toHaveAttribute('aria-current', 'true')
    expect(screen.getByRole('button', { name: 'Guest' })).not.toHaveAttribute('aria-current')
  })

  it('switches to a dev account by logging in with the shared password', async () => {
    const user = userEvent.setup()
    const { login } = renderSwitcher()

    await user.click(screen.getByLabelText('Switch developer account'))
    await user.click(screen.getByRole('button', { name: /Researcher A/ }))

    await waitFor(() => expect(login).toHaveBeenCalledWith('dev-researcher-a@agriscan.invalid', DEV_PASSWORD))
  })

  it('switches to Guest by signing out', async () => {
    const user = userEvent.setup()
    const { logout } = renderSwitcher({ session: adminSession })

    await user.click(screen.getByLabelText('Switch developer account'))
    await user.click(screen.getByRole('button', { name: 'Guest' }))

    await waitFor(() => expect(logout).toHaveBeenCalledOnce())
  })

  it('disables the list while switching and does not fire twice', async () => {
    const user = userEvent.setup()
    const login = vi.fn(() => new Promise<void>(() => undefined))
    renderSwitcher({ login })

    await user.click(screen.getByLabelText('Switch developer account'))
    const researcher = screen.getByRole('button', { name: /Researcher A/ })
    await user.click(researcher)

    expect(login).toHaveBeenCalledTimes(1)
    expect(researcher).toBeDisabled()
    expect(researcher).toHaveAttribute('aria-busy', 'true')
    expect(screen.getByRole('button', { name: 'Guest' })).toBeDisabled()

    await user.click(researcher)
    expect(login).toHaveBeenCalledTimes(1)
  })

  it('shows the seed alert when switching fails', async () => {
    const user = userEvent.setup()
    renderSwitcher({ login: vi.fn(async () => { throw new Error('not seeded') }) })

    await user.click(screen.getByLabelText('Switch developer account'))
    await user.click(screen.getByRole('button', { name: /Researcher A/ }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Run `./scripts/seed-dev.sh` first to create the dev accounts.',
    )
  })

  it('renders Thai labels and the Thai seed error when locale is th', async () => {
    const user = userEvent.setup()
    renderSwitcher({ locale: 'th', login: vi.fn(async () => { throw new Error('not seeded') }) })

    const trigger = screen.getByLabelText('สลับบัญชีนักพัฒนา')
    expect(trigger).toHaveTextContent('บุคคลทั่วไป')

    await user.click(trigger)
    expect(screen.getByRole('button', { name: 'บุคคลทั่วไป' })).toHaveAttribute('aria-current', 'true')
    expect(screen.getByRole('button', { name: /ผู้ดูแลระบบ/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /นักวิจัย A/ })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /นักวิจัย B/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'กรุณารัน `./scripts/seed-dev.sh` ก่อนเพื่อสร้างบัญชี dev',
    )
  })
})
