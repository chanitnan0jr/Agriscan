import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AuthContext, type AuthSession } from '../features/auth/auth'
import { LocaleProvider } from '../shared/i18n/LocaleProvider'
import { AppHeader } from './AppHeader'

const signedInSession: AuthSession = {
  accessToken: 'tok',
  expiresIn: 900,
  user: { id: 1, email: 'nida@tu.ac.th', name: 'Dr. Nida', role: 'researcher' },
  permissions: [],
}

function renderHeader(options: {
  dark?: boolean
  session?: AuthSession | null
  initializing?: boolean
  showSamples?: boolean
  samplesWorkspace?: boolean
  homeSectionPrefix?: string
  onToggleDark?: () => void
  onOpenSignIn?: () => void
} = {}) {
  const onToggleDark = options.onToggleDark ?? vi.fn()
  const onOpenSignIn = options.onOpenSignIn ?? vi.fn()
  const header = (
    <LocaleProvider>
      <AuthContext
        value={{
          session: options.session ?? null,
          initializing: options.initializing ?? false,
          login: async () => undefined,
          forgetSession: () => undefined,
          logout: async () => undefined,
          can: () => false,
        }}
      >
        <AppHeader
          dark={options.dark ?? false}
          onToggleDark={onToggleDark}
          onOpenSignIn={onOpenSignIn}
          {...(options.showSamples === undefined ? {} : { showSamples: options.showSamples })}
          {...(options.samplesWorkspace === undefined ? {} : { samplesWorkspace: options.samplesWorkspace })}
          {...(options.homeSectionPrefix === undefined ? {} : { homeSectionPrefix: options.homeSectionPrefix })}
        />
      </AuthContext>
    </LocaleProvider>
  )
  return {
    ...render(<MemoryRouter initialEntries={[options.homeSectionPrefix || options.showSamples ? '/samples' : '/']}>{header}</MemoryRouter>),
    onToggleDark,
    onOpenSignIn,
  }
}

afterEach(() => vi.restoreAllMocks())

describe('AppHeader', () => {
  it('renders Home and Dashboard links and wires theme and auth actions', async () => {
    const user = userEvent.setup()
    const { onToggleDark, onOpenSignIn } = renderHeader({ dark: false })

    const desktopNav = screen.getByRole('navigation', { name: 'Main navigation' })
    const banner = screen.getByRole('banner')
    expect(banner).toHaveClass('shadow-header', 'fixed')
    expect(banner.firstElementChild).toHaveClass('py-3')
    expect(within(banner).getByText('CoE-GFS').parentElement).toHaveClass('flex-col')
    expect(within(banner).getByText('Thammasat University')).toHaveClass('sm:block')
    expect(desktopNav).toHaveClass('gap-6', 'md:flex')
    expect(within(desktopNav).getAllByRole('link').map((el) => el.textContent)).toEqual(['Home', 'Dashboard'])
    expect(within(desktopNav).getByRole('link', { name: 'Dashboard' })).toHaveAttribute('href', '/dashboard')
    const homeLink = within(desktopNav).getByRole('link', { name: 'Home' })
    expect(homeLink).toHaveAttribute('href', '#main-content')
    expect(homeLink).toHaveAttribute('aria-current', 'page')
    expect(homeLink.className).toBe('text-brand underline decoration-accent decoration-2 underline-offset-6')

    const themeBtn = screen.getByRole('button', { name: 'Toggle color theme' })
    expect(themeBtn).toHaveAttribute('aria-pressed', 'false')
    expect(themeBtn.firstElementChild).toHaveAttribute('data-icon', 'moon')
    await user.click(themeBtn)
    expect(onToggleDark).toHaveBeenCalledTimes(1)

    const signInBtn = screen.getByRole('button', { name: 'Sign in' })
    expect(signInBtn).not.toBeDisabled()
    expect(signInBtn).toHaveClass('rounded-full')
    expect(signInBtn).toHaveAttribute('aria-busy', 'false')
    await user.click(signInBtn)
    expect(onOpenSignIn).toHaveBeenCalledTimes(1)
  })

  it('disables auth button with aria-busy while auth session is initializing', async () => {
    const user = userEvent.setup()
    const { onOpenSignIn } = renderHeader({ initializing: true })

    const signInBtn = screen.getByRole('button', { name: 'Sign in' })
    expect(signInBtn).toBeDisabled()
    expect(signInBtn).toHaveAttribute('aria-busy', 'true')
    await user.click(signInBtn)
    expect(onOpenSignIn).not.toHaveBeenCalled()
  })

  it('toggles mobile drawer, closes on mobile/brand link click, and displays signed-in user + sun icon', async () => {
    const user = userEvent.setup()
    renderHeader({ dark: true, session: signedInSession })

    expect(screen.getByRole('button', { name: 'Toggle color theme' }).firstElementChild).toHaveAttribute('data-icon', 'sun')
    expect(screen.getByRole('button', { name: 'Dr. Nida' })).toBeInTheDocument()

    const menuBtn = screen.getByRole('button', { name: 'Toggle menu' })
    expect(menuBtn).toHaveAttribute('aria-expanded', 'false')
    expect(menuBtn).toHaveTextContent('☰')
    expect(screen.queryByRole('navigation', { name: 'Toggle menu' })).not.toBeInTheDocument()

    await user.click(menuBtn)
    expect(menuBtn).toHaveAttribute('aria-expanded', 'true')
    expect(menuBtn).toHaveTextContent('×')
    const mobileNav = screen.getByRole('navigation', { name: 'Toggle menu' })
    expect(mobileNav).toBeVisible()
    expect(within(mobileNav).getByRole('link', { name: 'Dashboard' })).toHaveAttribute('href', '/dashboard')
    const mobileHome = within(mobileNav).getByRole('link', { name: 'Home' })
    expect(mobileHome).toHaveAttribute('aria-current', 'page')
    mobileHome.addEventListener('click', (e) => e.preventDefault())
    await user.click(mobileHome)
    expect(screen.queryByRole('navigation', { name: 'Toggle menu' })).not.toBeInTheDocument()

    await user.click(menuBtn)
    expect(screen.getByRole('navigation', { name: 'Toggle menu' })).toBeVisible()
    const brandLink = screen.getByRole('link', { name: 'CoE-GFS — Thammasat University' })
    brandLink.addEventListener('click', (e) => e.preventDefault())
    await user.click(brandLink)
    expect(screen.queryByRole('navigation', { name: 'Toggle menu' })).not.toBeInTheDocument()
  })

  it('uses SPA links prefixed with / on non-home pages and highlights Samples in desktop and mobile navs', async () => {
    const user = userEvent.setup()
    renderHeader({ showSamples: true, homeSectionPrefix: '/' })

    const desktopNav = screen.getByRole('navigation', { name: 'Main navigation' })
    const homeLink = within(desktopNav).getByRole('link', { name: 'Home' })
    expect(homeLink).toHaveAttribute('href', '/#main-content')
    expect(homeLink).not.toHaveAttribute('aria-current')
    expect(homeLink.className).toBe('hover:text-brand')
    expect(within(desktopNav).getByRole('link', { name: 'Samples' })).toHaveAttribute('aria-current', 'page')
    expect(within(desktopNav).getByRole('link', { name: 'Samples' })).toHaveClass('aria-[current=page]:underline')

    await user.click(screen.getByRole('button', { name: 'Toggle menu' }))
    const mobileNav = screen.getByRole('navigation', { name: 'Toggle menu' })
    expect(within(mobileNav).getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/#main-content')
    expect(within(mobileNav).getByRole('link', { name: 'Home' })).not.toHaveAttribute('aria-current')
    await user.click(within(mobileNav).getByRole('link', { name: 'Samples' }))
    expect(screen.queryByRole('navigation', { name: 'Toggle menu' })).not.toBeInTheDocument()
  })
})

it('shows the compact workspace breadcrumb and administrator role', () => {
  renderHeader({
    session: { ...signedInSession, user: { ...signedInSession.user, name: 'Lab Admin', role: 'administrator' } },
    showSamples: true,
    samplesWorkspace: true,
    homeSectionPrefix: '/',
  })
  const nav = within(screen.getByRole('navigation', { name: 'Main navigation' }))
  expect(nav.getByRole('link', { name: 'Home' })).toHaveTextContent('Workspace')
  expect(nav.getByText(/Laboratory/)).toBeVisible()
  expect(nav.getByRole('link', { name: 'Samples' })).toHaveAttribute('aria-current', 'page')
  const banner = screen.getByRole('banner')
  expect(banner).toHaveClass('fixed', 'border-b')
  expect(banner).not.toHaveClass('shadow-header')
  expect(banner.firstElementChild).toHaveClass('min-h-15')
  expect(within(banner).getByText('CoE-GFS').parentElement).toHaveClass('gap-2.5')
  expect(within(banner).getByText('Thammasat University')).toHaveClass('border-l')
  expect(screen.getByRole('navigation', { name: 'Main navigation' })).toHaveClass('border-l', 'gap-3')
  expect(nav.getByRole('link', { name: 'Samples' })).toHaveClass('text-brand')
  expect(screen.getByRole('button', { name: 'Lab Admin Administrator' })).toHaveClass('rounded-md')
})

it('shows the researcher role in the workspace', () => {
  renderHeader({ session: signedInSession, showSamples: true, samplesWorkspace: true, homeSectionPrefix: '/' })
  expect(screen.getByRole('button', { name: 'Dr. Nida Researcher' })).toBeVisible()
})
