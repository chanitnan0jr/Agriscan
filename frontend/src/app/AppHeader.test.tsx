import { act, render, screen, within } from '@testing-library/react'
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
          {...(options.homeSectionPrefix === undefined ? {} : { homeSectionPrefix: options.homeSectionPrefix })}
        />
      </AuthContext>
    </LocaleProvider>
  )
  return {
    ...render(options.homeSectionPrefix || options.showSamples ? <MemoryRouter initialEntries={['/samples']}>{header}</MemoryRouter> : header),
    onToggleDark,
    onOpenSignIn,
  }
}

afterEach(() => {
  window.location.hash = ''
  vi.restoreAllMocks()
})

describe('AppHeader', () => {
  it('renders all 6 nav links with active/inactive classes, updates via click & hashchange, and cleans up listener', async () => {
    const user = userEvent.setup()
    const removeSpy = vi.spyOn(window, 'removeEventListener')
    window.location.hash = '#unknown'
    const { onToggleDark, onOpenSignIn, unmount } = renderHeader({ dark: false })

    const desktopNav = screen.getByRole('navigation', { name: 'Main navigation' })
    const expectedLinks = [
      ['#main-content', 'Home'],
      ['#highlights', 'Overview'],
      ['#news', 'News & resources'],
      ['#projects', 'Research projects'],
      ['#partners', 'Partners & networks'],
      ['#about', 'About Us'],
    ] as const
    for (const [href, label] of expectedLinks) {
      expect(within(desktopNav).getByRole('link', { name: label })).toHaveAttribute('href', href)
    }

    const homeLink = within(desktopNav).getByRole('link', { name: 'Home' })
    const overviewLink = within(desktopNav).getByRole('link', { name: 'Overview' })
    const projectsLink = within(desktopNav).getByRole('link', { name: 'Research projects' })
    expect(homeLink).toHaveAttribute('aria-current', 'page')
    expect(homeLink.className).toBe('text-brand underline decoration-accent decoration-2 underline-offset-6')
    expect(overviewLink).not.toHaveAttribute('aria-current')
    expect(overviewLink.className).toBe('hover:text-brand')

    // Click without dispatching hashchange verifies click handler updates activeHash directly
    overviewLink.addEventListener('click', (e) => e.preventDefault())
    await user.click(overviewLink)
    expect(overviewLink).toHaveAttribute('aria-current', 'page')
    expect(homeLink).not.toHaveAttribute('aria-current')

    act(() => {
      window.location.hash = '#projects'
      window.dispatchEvent(new HashChangeEvent('hashchange'))
    })
    expect(projectsLink).toHaveAttribute('aria-current', 'page')

    act(() => {
      window.location.hash = '#main-content'
      window.dispatchEvent(new HashChangeEvent('hashchange'))
    })
    expect(homeLink).toHaveAttribute('aria-current', 'page')

    const themeBtn = screen.getByRole('button', { name: 'Toggle color theme' })
    expect(themeBtn).toHaveAttribute('aria-pressed', 'false')
    expect(themeBtn).toHaveTextContent('☾')
    await user.click(themeBtn)
    expect(onToggleDark).toHaveBeenCalledTimes(1)

    const signInBtn = screen.getByRole('button', { name: 'Sign in' })
    expect(signInBtn).not.toBeDisabled()
    expect(signInBtn).toHaveAttribute('aria-busy', 'false')
    await user.click(signInBtn)
    expect(onOpenSignIn).toHaveBeenCalledTimes(1)

    unmount()
    expect(removeSpy).toHaveBeenCalledWith('hashchange', expect.any(Function))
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

  it('toggles mobile drawer, updates active hash on mobile/brand click, and displays signed-in user + sun icon', async () => {
    const user = userEvent.setup()
    window.location.hash = '#about'
    renderHeader({ dark: true, session: signedInSession })

    expect(screen.getByRole('button', { name: 'Toggle color theme' })).toHaveTextContent('☀')
    expect(screen.getByRole('button', { name: 'Dr. Nida' })).toBeInTheDocument()
    const desktopNav = screen.getByRole('navigation', { name: 'Main navigation' })
    expect(within(desktopNav).getByRole('link', { name: 'About Us' })).toHaveAttribute('aria-current', 'page')

    const menuBtn = screen.getByRole('button', { name: 'Toggle menu' })
    expect(menuBtn).toHaveAttribute('aria-expanded', 'false')
    expect(menuBtn).toHaveTextContent('☰')
    expect(screen.queryByRole('navigation', { name: 'Toggle menu' })).not.toBeInTheDocument()

    await user.click(menuBtn)
    expect(menuBtn).toHaveAttribute('aria-expanded', 'true')
    expect(menuBtn).toHaveTextContent('×')
    const mobileNav = screen.getByRole('navigation', { name: 'Toggle menu' })
    expect(mobileNav).toBeVisible()
    expect(within(mobileNav).getByRole('link', { name: 'About Us' })).toHaveAttribute('aria-current', 'page')
    expect(within(mobileNav).getByRole('link', { name: 'News & resources' })).not.toHaveAttribute('aria-current')

    const mobileNewsLink = within(mobileNav).getByRole('link', { name: 'News & resources' })
    mobileNewsLink.addEventListener('click', (e) => e.preventDefault())
    await user.click(mobileNewsLink)
    expect(screen.queryByRole('navigation', { name: 'Toggle menu' })).not.toBeInTheDocument()
    expect(within(desktopNav).getByRole('link', { name: 'News & resources' })).toHaveAttribute('aria-current', 'page')

    await user.click(menuBtn)
    expect(screen.getByRole('navigation', { name: 'Toggle menu' })).toBeVisible()
    const brandLink = screen.getByRole('link', { name: 'CoE-GFS — Thammasat University' })
    brandLink.addEventListener('click', (e) => e.preventDefault())
    await user.click(brandLink)
    expect(screen.queryByRole('navigation', { name: 'Toggle menu' })).not.toBeInTheDocument()
    expect(within(desktopNav).getByRole('link', { name: 'Home' })).toHaveAttribute('aria-current', 'page')
  })

  it('uses SPA links prefixed with / on non-home pages in desktop and mobile navs', async () => {
    const user = userEvent.setup()
    renderHeader({ showSamples: true, homeSectionPrefix: '/' })

    const desktopNav = screen.getByRole('navigation', { name: 'Main navigation' })
    expect(within(desktopNav).getByRole('link', { name: 'Overview' })).toHaveAttribute('href', '/#highlights')
    expect(within(desktopNav).getByRole('link', { name: 'Overview' })).not.toHaveAttribute('aria-current')
    expect(within(desktopNav).getByRole('link', { name: 'Samples' })).toHaveAttribute('aria-current', 'page')

    await user.click(screen.getByRole('button', { name: 'Toggle menu' }))
    const mobileNav = screen.getByRole('navigation', { name: 'Toggle menu' })
    expect(within(mobileNav).getByRole('link', { name: 'Overview' })).toHaveAttribute('href', '/#highlights')
    expect(within(mobileNav).getByRole('link', { name: 'Home' })).not.toHaveAttribute('aria-current')
    await user.click(within(mobileNav).getByRole('link', { name: 'Samples' }))
    expect(screen.queryByRole('navigation', { name: 'Toggle menu' })).not.toBeInTheDocument()
  })
})
