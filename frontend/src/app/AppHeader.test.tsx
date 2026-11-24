import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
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
  onToggleDark?: () => void
  onOpenSignIn?: () => void
} = {}) {
  const onToggleDark = options.onToggleDark ?? vi.fn()
  const onOpenSignIn = options.onOpenSignIn ?? vi.fn()
  return {
    ...render(
      <LocaleProvider>
        <AuthContext
          value={{
            session: options.session ?? null,
            initializing: false,
            login: async () => undefined,
            logout: async () => undefined,
            can: () => false,
          }}
        >
          <AppHeader
            dark={options.dark ?? false}
            onToggleDark={onToggleDark}
            onOpenSignIn={onOpenSignIn}
          />
        </AuthContext>
      </LocaleProvider>,
    ),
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

    const desktopNav = screen.getByRole('navigation', { name: 'Home' })
    const expectedLinks = [
      ['#main-content', 'Home'],
      ['#highlights', 'Overview'],
      ['#news', 'News & resources'],
      ['#projects', 'Research projects'],
      ['#partners', 'Partners & networks'],
      ['#about', 'About Us'],
    ] as const
    for (const [href, label] of expectedLinks) {
      const link = desktopNav.querySelector(`a[href="${href}"]`)
      expect(link).toHaveTextContent(label)
    }

    const homeLink = desktopNav.querySelector('a[href="#main-content"]')
    const overviewLink = desktopNav.querySelector('a[href="#highlights"]')
    const projectsLink = desktopNav.querySelector('a[href="#projects"]')
    if (!homeLink || !overviewLink || !projectsLink) throw new Error('expected nav links')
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

    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(onOpenSignIn).toHaveBeenCalledTimes(1)

    unmount()
    expect(removeSpy).toHaveBeenCalledWith('hashchange', expect.any(Function))
  })

  it('toggles mobile drawer, updates active hash on mobile/brand click, and displays signed-in user + sun icon', async () => {
    const user = userEvent.setup()
    window.location.hash = '#about'
    renderHeader({ dark: true, session: signedInSession })

    expect(screen.getByRole('button', { name: 'Toggle color theme' })).toHaveTextContent('☀')
    expect(screen.getByRole('button', { name: 'Dr. Nida' })).toBeInTheDocument()
    const desktopNav = screen.getByRole('navigation', { name: 'Home' })
    expect(desktopNav.querySelector('a[href="#about"]')).toHaveAttribute('aria-current', 'page')

    const menuBtn = screen.getByRole('button', { name: 'Toggle menu' })
    const mobileNav = document.getElementById('app-menu')
    if (!mobileNav) throw new Error('expected mobile nav')
    expect(menuBtn).toHaveAttribute('aria-expanded', 'false')
    expect(menuBtn).toHaveTextContent('☰')
    expect(mobileNav).toHaveAttribute('hidden')

    await user.click(menuBtn)
    expect(menuBtn).toHaveAttribute('aria-expanded', 'true')
    expect(menuBtn).toHaveTextContent('×')
    expect(mobileNav).not.toHaveAttribute('hidden')

    const mobileNewsLink = mobileNav.querySelector('a[href="#news"]')
    if (!mobileNewsLink) throw new Error('expected mobile news link')
    mobileNewsLink.addEventListener('click', (e) => e.preventDefault())
    await user.click(mobileNewsLink)
    expect(mobileNav).toHaveAttribute('hidden')
    expect(desktopNav.querySelector('a[href="#news"]')).toHaveAttribute('aria-current', 'page')

    await user.click(menuBtn)
    expect(mobileNav).not.toHaveAttribute('hidden')
    const brandLink = screen.getByRole('link', { name: 'CoE-GFS — Thammasat University' })
    brandLink.addEventListener('click', (e) => e.preventDefault())
    await user.click(brandLink)
    expect(mobileNav).toHaveAttribute('hidden')
    expect(desktopNav.querySelector('a[href="#main-content"]')).toHaveAttribute('aria-current', 'page')
  })
})
