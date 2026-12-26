import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LocaleContext, type Locale } from '../../shared/i18n/locale'
import { DevAccountSwitcher } from './DevAccountSwitcher'
import { DEV_PASSWORD } from './devAccounts'

const adminEmail = 'dev-admin@agriscan.invalid'

function renderSwitcher(options: {
  locale?: Locale
  currentEmail?: string | null
  login?: (email: string, password: string) => Promise<unknown>
  logout?: () => Promise<unknown>
} = {}) {
  const login = options.login ?? vi.fn(async () => undefined)
  const logout = options.logout ?? vi.fn(async () => undefined)
  render(
    <LocaleContext value={{ locale: options.locale ?? 'en', setLocale: () => undefined }}>
      <DevAccountSwitcher currentEmail={options.currentEmail ?? null} login={login} logout={logout} />
    </LocaleContext>,
  )
  return { login, logout }
}

afterEach(() => vi.restoreAllMocks())

describe('DevAccountSwitcher', () => {
  it('shows Guest as the active role and lists the dev accounts', async () => {
    const user = userEvent.setup()
    renderSwitcher()

    const trigger = screen.getByLabelText('Switch developer account · Guest')
    expect(trigger).toHaveTextContent('View as Guest')
    expect(trigger).not.toHaveTextContent('DEV')
    expect(trigger).toHaveClass('ws-pill')
    expect(trigger.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    expect(trigger.querySelector('span')).toHaveClass('hidden', 'sm:inline')
    expect(trigger.querySelector('.ws-chevron')).toBeInTheDocument()

    await user.click(trigger)
    expect(screen.getByRole('button', { name: 'Guest' })).toHaveAttribute('aria-current', 'true')
    expect(screen.getByRole('button', { name: /Admin/ })).not.toHaveAttribute('aria-current')
    expect(screen.getByRole('button', { name: /Researcher A/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Researcher B/ })).toBeInTheDocument()
  })

  it('marks the signed-in dev account as current', async () => {
    const user = userEvent.setup()
    renderSwitcher({ currentEmail: adminEmail })

    expect(screen.getByLabelText('Switch developer account · Administrator')).toHaveTextContent('View as Admin')

    await user.click(screen.getByLabelText('Switch developer account · Administrator'))
    expect(screen.getByRole('button', { name: /Admin/ })).toHaveAttribute('aria-current', 'true')
    expect(screen.getByRole('button', { name: 'Guest' })).not.toHaveAttribute('aria-current')
  })

  it('switches to a dev account by logging in with the shared password', async () => {
    const user = userEvent.setup()
    const { login } = renderSwitcher()

    await user.click(screen.getByLabelText('Switch developer account · Guest'))
    await user.click(screen.getByRole('button', { name: /Researcher A/ }))

    await waitFor(() => expect(login).toHaveBeenCalledWith('dev-researcher-a@agriscan.invalid', DEV_PASSWORD))
  })

  it('switches to Guest by signing out', async () => {
    const user = userEvent.setup()
    const { logout } = renderSwitcher({ currentEmail: adminEmail })

    await user.click(screen.getByLabelText('Switch developer account · Administrator'))
    await user.click(screen.getByRole('button', { name: 'Guest' }))

    await waitFor(() => expect(logout).toHaveBeenCalledOnce())
  })

  it('disables the list while switching and does not fire twice', async () => {
    const user = userEvent.setup()
    const login = vi.fn(() => new Promise<void>(() => undefined))
    renderSwitcher({ login })

    await user.click(screen.getByLabelText('Switch developer account · Guest'))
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

    await user.click(screen.getByLabelText('Switch developer account · Guest'))
    await user.click(screen.getByRole('button', { name: /Researcher A/ }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Run `./scripts/seed-dev.sh` first to create the dev accounts.',
    )
  })

  it('shows the Thai view-as text for the signed-in dev account', () => {
    renderSwitcher({ locale: 'th', currentEmail: adminEmail })
    expect(screen.getByLabelText('สลับบัญชีนักพัฒนา · ผู้ดูแลระบบ')).toHaveTextContent('มุมมอง: ผู้ดูแลระบบ')
  })

  it('renders Thai labels and the Thai seed error when locale is th', async () => {
    const user = userEvent.setup()
    renderSwitcher({ locale: 'th', login: vi.fn(async () => { throw new Error('not seeded') }) })

    const trigger = screen.getByLabelText('สลับบัญชีนักพัฒนา · ผู้เยี่ยมชม')
    expect(trigger).toHaveTextContent('มุมมอง: ผู้เยี่ยมชม')

    await user.click(trigger)
    expect(screen.getByRole('button', { name: 'ผู้เยี่ยมชม' })).toHaveAttribute('aria-current', 'true')
    expect(screen.getByRole('button', { name: /ผู้ดูแลระบบ/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /นักวิจัย A/ })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /นักวิจัย B/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'กรุณารัน `./scripts/seed-dev.sh` ก่อนเพื่อสร้างบัญชี dev',
    )
  })
})

it.each([
  ['Head researcher', 'dev-head-researcher@agriscan.invalid'],
  ['Research assistant', 'dev-research-assistant@agriscan.invalid'],
  ['General user', 'dev-user@agriscan.invalid'],
])('can switch to %s', async (label, email) => {
  const { login } = renderSwitcher()
  await userEvent.click(screen.getByLabelText('Switch developer account · Guest'))
  await userEvent.click(screen.getByRole('button', { name: new RegExp(label) }))
  expect(login).toHaveBeenCalledWith(email, DEV_PASSWORD)
})
