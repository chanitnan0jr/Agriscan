import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthContext, type AuthSession } from '../features/auth/auth'
import { LocaleProvider } from '../shared/i18n/LocaleProvider'
import { AppHeader } from './AppHeader'
import { activeNavItem, navItems, type NavItem, type ShellVariant } from './shell'

const signedInSession: AuthSession = {
  accessToken: 'tok',
  expiresIn: 900,
  user: { id: 1, email: 'nida@tu.ac.th', name: 'Dr. Nida', role: 'researcher', must_change_password: false },
  permissions: [],
}

const home = navItems.filter(({ id }) => id === 'home')
const labItems = navItems.filter(({ id }) => id === 'home' || id === 'samples' || id === 'users')

function renderHeader(options: {
  variant?: ShellVariant
  path?: string
  items?: readonly NavItem[]
  dark?: boolean
  session?: AuthSession | null
  initializing?: boolean
  subLabel?: string | undefined
  subLabelMono?: boolean | undefined
  homeSectionPrefix?: string
} = {}) {
  const onToggleDark = vi.fn()
  const onOpenSignIn = vi.fn()
  const path = options.path ?? '/'
  render(
    <MemoryRouter initialEntries={[path]}>
      <LocaleProvider>
        <AuthContext
          value={{
            session: options.session ?? null,
            initializing: options.initializing ?? false,
            restoreFailed: false,
            restoreSession: () => undefined,
            login: async () => undefined,
            forgetSession: () => undefined, replaceSession: () => undefined, renameUser: () => undefined,
            logout: async () => undefined,
            can: () => false,
          }}
        >
          <AppHeader
            variant={options.variant ?? 'editorial'}
            items={options.items ?? home}
            active={activeNavItem(path)}
            subLabel={options.subLabel}
            subLabelMono={options.subLabelMono}
            dark={options.dark ?? false}
            onToggleDark={onToggleDark}
            onOpenSignIn={onOpenSignIn}
            {...(options.homeSectionPrefix === undefined ? {} : { homeSectionPrefix: options.homeSectionPrefix })}
          />
        </AuthContext>
      </LocaleProvider>
    </MemoryRouter>,
  )
  return { onToggleDark, onOpenSignIn }
}

beforeEach(() => vi.unstubAllEnvs())
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

describe('AppHeader (editorial)', () => {
  it('renders the rounded header with catalog links and wires theme + auth actions', async () => {
    const user = userEvent.setup()
    const { onToggleDark, onOpenSignIn } = renderHeader()

    const desktopNav = screen.getByRole('navigation', { name: 'Main navigation' })
    const banner = screen.getByRole('banner')
    expect(banner).toHaveClass('border-b', 'fixed', 'backdrop-blur-md')
    expect(banner.firstElementChild).toHaveClass('py-3')
    expect(within(banner).getByText('CoE-GFS').parentElement).toHaveClass('flex-col')
    expect(within(banner).getByText('Thammasat University')).toHaveClass('sm:block')
    expect(desktopNav).toHaveClass('gap-6', 'md:flex')
    expect(within(desktopNav).getAllByRole('link').map((el) => el.textContent)).toEqual(['Home'])
    const homeLink = within(desktopNav).getByRole('link', { name: 'Home' })
    expect(homeLink).toHaveAttribute('href', '#main-content')
    expect(homeLink).toHaveAttribute('aria-current', 'page')
    expect(screen.queryByText('Workspace')).not.toBeInTheDocument()

    const themeBtn = screen.getByRole('button', { name: 'Toggle color theme' })
    expect(themeBtn).toHaveAttribute('aria-pressed', 'false')
    expect(themeBtn.firstElementChild).toHaveAttribute('data-icon', 'sun')
    expect(themeBtn).toHaveClass('rounded-full')
    expect(themeBtn).not.toHaveClass('border', 'bg-canvas')
    await user.click(themeBtn)
    expect(onToggleDark).toHaveBeenCalledTimes(1)

    const signInBtn = screen.getByRole('button', { name: 'Sign in' })
    expect(signInBtn).not.toBeDisabled()
    expect(signInBtn).toHaveClass('ws-pill')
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

  it('toggles mobile drawer, closes on mobile/brand link click, and displays the profile avatar + moon icon in dark mode', async () => {
    const user = userEvent.setup()
    renderHeader({ dark: true, session: signedInSession })

    expect(screen.getByRole('button', { name: 'Toggle color theme' }).firstElementChild).toHaveAttribute('data-icon', 'moon')
    expect(screen.getByRole('button', { name: 'Dr. Nida — Researcher' })).toHaveTextContent('D')

    const menuBtn = screen.getByRole('button', { name: 'Toggle menu' })
    expect(menuBtn).toHaveAttribute('aria-expanded', 'false')
    expect(menuBtn).toHaveTextContent('☰')
    expect(screen.queryByRole('navigation', { name: 'Toggle menu' })).not.toBeInTheDocument()

    await user.click(menuBtn)
    expect(menuBtn).toHaveAttribute('aria-expanded', 'true')
    expect(menuBtn).toHaveTextContent('×')
    const mobileNav = screen.getByRole('navigation', { name: 'Toggle menu' })
    expect(mobileNav).toBeVisible()
    const mobileHome = within(mobileNav).getByRole('link', { name: 'Home' })
    expect(mobileHome).toHaveAttribute('aria-current', 'page')
    mobileHome.addEventListener('click', (e) => e.preventDefault())
    await user.click(mobileHome)
    expect(screen.queryByRole('navigation', { name: 'Toggle menu' })).not.toBeInTheDocument()

    await user.click(menuBtn)
    expect(screen.getByRole('navigation', { name: 'Toggle menu' })).toBeVisible()
    const brandLink = screen.getByRole('link', { name: 'CoE-GFS Thammasat University' })
    brandLink.addEventListener('click', (e) => e.preventDefault())
    await user.click(brandLink)
    expect(screen.queryByRole('navigation', { name: 'Toggle menu' })).not.toBeInTheDocument()
  })

  it('uses SPA links prefixed with / off the home page and marks the nested active item in desktop and mobile navs', async () => {
    const user = userEvent.setup()
    renderHeader({ items: labItems, path: '/users', homeSectionPrefix: '/' })

    const desktopNav = screen.getByRole('navigation', { name: 'Main navigation' })
    expect(within(desktopNav).getAllByRole('link').map((el) => el.textContent)).toEqual(['Home', 'Samples', 'Users'])
    const homeLink = within(desktopNav).getByRole('link', { name: 'Home' })
    expect(homeLink).toHaveAttribute('href', '/#main-content')
    expect(homeLink).not.toHaveAttribute('aria-current')
    expect(within(desktopNav).getByRole('link', { name: 'Samples' })).not.toHaveAttribute('aria-current')
    expect(within(desktopNav).getByRole('link', { name: 'Users' })).toHaveAttribute('aria-current', 'page')
    expect(within(desktopNav).getByRole('link', { name: 'Users' })).toHaveAttribute('href', '/users')

    await user.click(screen.getByRole('button', { name: 'Toggle menu' }))
    const mobileNav = screen.getByRole('navigation', { name: 'Toggle menu' })
    expect(within(mobileNav).getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/#main-content')
    expect(within(mobileNav).getByRole('link', { name: 'Users' })).toHaveAttribute('aria-current', 'page')
    await user.click(within(mobileNav).getByRole('link', { name: 'Samples' }))
    expect(screen.queryByRole('navigation', { name: 'Toggle menu' })).not.toBeInTheDocument()
  })
})

describe('AppHeader (workspace)', () => {
  it('shows the flat header with Workspace / section / page breadcrumb and the administrator role', () => {
    renderHeader({
      variant: 'workspace',
      items: labItems,
      path: '/users',
      homeSectionPrefix: '/',
      session: { ...signedInSession, user: { ...signedInSession.user, name: 'Lab Admin', role: 'administrator', must_change_password: false } },
    })
    const navigation = screen.getByRole('navigation', { name: 'Main navigation' })
    const nav = within(navigation)
    expect(nav.getAllByRole('link').map((el) => el.textContent)).toEqual(['Workspace', 'Users'])
    const root = nav.getByRole('link', { name: 'Workspace' })
    expect(root).toHaveAccessibleName('Workspace')
    expect(root).not.toHaveAttribute('aria-label')
    expect(root).toHaveAttribute('href', '/#main-content')
    expect(root).not.toHaveAttribute('aria-current')
    expect(nav.getByText('/ Administration /')).toBeVisible()
    expect(nav.getByRole('link', { name: 'Users' })).toHaveAttribute('aria-current', 'page')
    expect(navigation).toHaveClass('border-l', 'gap-2.5')
    const banner = screen.getByRole('banner')
    expect(banner).toHaveClass('fixed', 'border-b')
    expect(banner).not.toHaveClass('shadow-header')
    expect(banner.firstElementChild).toHaveClass('min-h-14')
    expect(within(banner).getByText('CoE-GFS').parentElement).toHaveClass('gap-2.5')
    expect(within(banner).getByText('Thammasat University')).toHaveClass('border-l')
    const avatar = screen.getByRole('button', { name: 'Lab Admin — Administrator' })
    expect(avatar).toHaveClass('size-9', 'rounded-full', 'bg-success/12', 'text-success')
    expect(avatar).toHaveTextContent(/^L$/)
  })

  it('marks the Workspace root as current on the home page and adds no page crumb', () => {
    renderHeader({ variant: 'workspace', session: signedInSession })
    const nav = within(screen.getByRole('navigation', { name: 'Main navigation' }))
    expect(nav.getAllByRole('link')).toHaveLength(1)
    expect(nav.getByRole('link', { name: 'Workspace' })).toHaveAttribute('aria-current', 'page')
    expect(nav.queryByText(/\//)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Dr. Nida — Researcher' })).toBeVisible()
  })

  it('shows only the Workspace root on routes outside the catalog', () => {
    renderHeader({ variant: 'workspace', path: '/missing', homeSectionPrefix: '/' })
    const nav = within(screen.getByRole('navigation', { name: 'Main navigation' }))
    expect(nav.getAllByRole('link').map((el) => el.textContent)).toEqual(['Workspace'])
    expect(nav.getByRole('link', { name: 'Workspace' })).not.toHaveAttribute('aria-current')
  })

  it('names the logo CoE-GFS with the university and the breadcrumb root by its visible text in Thai', async () => {
    renderHeader({ variant: 'workspace', path: '/users', items: labItems, homeSectionPrefix: '/' })
    expect(screen.getByRole('link', { name: 'CoE-GFS Thammasat University' })).toHaveTextContent('CoE-GFS Thammasat University')
    await userEvent.click(screen.getByRole('button', { name: 'TH ภาษาไทย' }))
    expect(screen.getByRole('link', { name: 'CoE-GFS มหาวิทยาลัยธรรมศาสตร์' })).toHaveTextContent('CoE-GFS มหาวิทยาลัยธรรมศาสตร์')
    const nav = within(screen.getByRole('navigation', { name: 'เมนูหลัก' }))
    expect(nav.getByRole('link', { name: 'พื้นที่ทำงาน' })).toHaveAccessibleName('พื้นที่ทำงาน')
  })

  it('omits the section crumb for a page without a section', () => {
    const topLevel: NavItem = { id: 'dashboard', path: '/dashboard', label: 'dashboard', section: null, actions: [], icon: '' }
    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <LocaleProvider>
          <AuthContext value={{ session: null, initializing: false, restoreFailed: false, restoreSession: () => undefined, login: async () => undefined, forgetSession: () => undefined, replaceSession: () => undefined, renameUser: () => undefined, logout: async () => undefined, can: () => false }}>
            <AppHeader variant="workspace" items={[topLevel]} active={topLevel} dark={false} onToggleDark={vi.fn()} onOpenSignIn={vi.fn()} homeSectionPrefix="/" />
          </AuthContext>
        </LocaleProvider>
      </MemoryRouter>,
    )
    const nav = within(screen.getByRole('navigation', { name: 'Main navigation' }))
    expect(nav.getAllByRole('link').map((el) => el.textContent)).toEqual(['Workspace', 'Dashboard'])
    expect(nav.queryByText(/\//)).not.toBeInTheDocument()
  })

  it('shows a trailing breadcrumb sub-label with monospace styling when provided', () => {
    renderHeader({ variant: 'workspace', items: labItems, path: '/samples/detail', subLabel: 'DEV-MOCK-1', subLabelMono: true, homeSectionPrefix: '/' })
    const nav = within(screen.getByRole('navigation', { name: 'Main navigation' }))
    expect(nav.getByRole('link', { name: 'Samples' })).not.toHaveAttribute('aria-current')
    const leaf = nav.getByText('DEV-MOCK-1')
    expect(leaf).toHaveAttribute('aria-current', 'page')
    expect(leaf).toHaveClass('font-mono')
    cleanup()

    renderHeader({ variant: 'workspace', items: labItems, path: '/samples/new', subLabel: 'Add sample', homeSectionPrefix: '/' })
    const plainLeaf = within(screen.getByRole('navigation', { name: 'Main navigation' })).getByText('Add sample')
    expect(plainLeaf).toHaveAttribute('aria-current', 'page')
    expect(plainLeaf).not.toHaveClass('font-mono')
  })
})

describe('AppHeader (profile avatar)', () => {
  const named = (name: string): AuthSession => ({ ...signedInSession, user: { ...signedInSession.user, name } })

  it.each([
    ['  élan', 'É'],
    ['  ', '?'],
    ['', '?'],
    ['😀 smile', '😀'],
  ])('shows the initial of %j as %j', (name, initial) => {
    renderHeader({ session: named(name) })
    const avatar = screen.getByRole('button', { name: /— Researcher$/ })
    expect(avatar).toHaveTextContent(initial)
    expect(avatar.textContent).toBe(initial)
  })

  it('opens the sign-in dialog from the avatar in both variants and blocks it while initializing', async () => {
    const user = userEvent.setup()
    const first = renderHeader({ variant: 'workspace', session: signedInSession })
    await user.click(screen.getByRole('button', { name: 'Dr. Nida — Researcher' }))
    expect(first.onOpenSignIn).toHaveBeenCalledTimes(1)
    cleanup()
    const second = renderHeader({ session: signedInSession, initializing: true })
    const avatar = screen.getByRole('button', { name: 'Dr. Nida — Researcher' })
    expect(avatar).toBeDisabled()
    expect(avatar).toHaveAttribute('aria-busy', 'true')
    await user.click(avatar)
    expect(second.onOpenSignIn).not.toHaveBeenCalled()
  })

  it('uses the same pill sign-in button in the workspace variant when signed out', () => {
    renderHeader({ variant: 'workspace' })
    expect(screen.getByRole('button', { name: 'Sign in' })).toHaveClass('ws-pill')
  })
})

describe('AppHeader (dev account switcher)', () => {
  it('omits the switcher outside the dev server even when the flag is set', () => {
    vi.stubEnv('DEV', false)
    vi.stubEnv('VITE_DEV_ACCOUNTS', 'true')
    renderHeader()
    expect(screen.queryByLabelText(/^Switch developer account/)).not.toBeInTheDocument()
  })

  it.each([undefined, '', 'false', '1', 'TRUE'])('omits the switcher on the dev server when VITE_DEV_ACCOUNTS is %o', (flag) => {
    vi.stubEnv('DEV', true)
    vi.stubEnv('VITE_DEV_ACCOUNTS', flag)
    renderHeader()
    expect(screen.queryByLabelText(/^Switch developer account/)).not.toBeInTheDocument()
  })

  it('shows the switcher on the dev server when VITE_DEV_ACCOUNTS=true', () => {
    vi.stubEnv('DEV', true)
    vi.stubEnv('VITE_DEV_ACCOUNTS', 'true')
    renderHeader()
    const trigger = screen.getByLabelText('Switch developer account · Guest')
    expect(trigger).toHaveClass('ws-pill')
    expect(trigger).not.toHaveTextContent('DEV')
  })
})
