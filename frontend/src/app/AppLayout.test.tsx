import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it } from 'vitest'
import { AuthContext } from '../features/auth/auth'
import { LocaleProvider } from '../shared/i18n/LocaleProvider'
import { AppLayout } from './AppLayout'
import type { ShellVariant } from './shell'

function renderLayout({ variant, path = '/', can = () => false, locked = false }: {
  locked?: boolean
  variant?: ShellVariant
  path?: string
  can?: (action: string) => boolean
} = {}) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <LocaleProvider>
        <AuthContext value={{ session: null, initializing: false, login: async () => undefined, forgetSession: () => undefined, replaceSession: () => undefined, renameUser: () => undefined, logout: async () => undefined, can }}>
          <AppLayout locked={locked} {...(variant ? { variant } : {})}>
            <div>page body</div>
          </AppLayout>
        </AuthContext>
      </LocaleProvider>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  window.localStorage.clear()
})

describe('AppLayout', () => {
  it('defaults to the workspace shell: palette, rail offset, skip link, footer and sign-in dialog', async () => {
    const user = userEvent.setup()
    renderLayout()

    expect(screen.getByRole('link', { name: 'Skip to content' })).toHaveAttribute('href', '#main-content')
    const main = screen.getByRole('main')
    expect(main).toHaveTextContent('page body')
    expect(main).toHaveAttribute('tabindex', '-1')
    expect(main.parentElement?.className).toBe('flex min-h-screen flex-col bg-canvas text-body ws-shell')
    expect(main).toHaveClass('min-w-0', 'flex-1', 'sm:ml-16')
    expect(screen.getByRole('contentinfo').parentElement).toHaveClass('sm:ml-16')
    expect(within(screen.getByRole('banner')).getByRole('navigation', { name: 'Main navigation' })).toHaveTextContent('Workspace')
    expect(main).not.toHaveFocus()

    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(screen.getByRole('dialog')).toHaveAttribute('open')
  })

  it('renders the rail from the catalog filtered by permissions and marks the active page', () => {
    renderLayout({ path: '/samples/export', can: (action) => action === 'sample:export_records' })
    const rail = screen.getByRole('navigation', { name: 'Workspace' })
    expect(screen.getByRole('banner')).toBeInTheDocument()
    const links = within(rail).getAllByRole('link')
    expect(links.map((link) => link.getAttribute('aria-label'))).toEqual(['Home', 'Dashboard', 'Export', 'Guide'])
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/', '/dashboard', '/samples/export', '/guide'])
    expect(within(rail).getByRole('link', { name: 'Export' })).toHaveAttribute('aria-current', 'page')
    expect(within(rail).getByRole('link', { name: 'Export' })).toHaveAttribute('title', 'Export')
    expect(within(rail).getByRole('link', { name: 'Home' })).not.toHaveAttribute('aria-current')
  })

  it('switches to the editorial shell without rail, offset or workspace palette', () => {
    renderLayout({ variant: 'editorial' })
    const main = screen.getByRole('main')
    expect(main.parentElement?.className).toBe('flex min-h-screen flex-col bg-canvas text-body')
    expect(main.className).toBe('flex-1')
    expect(screen.getByRole('contentinfo').parentElement).not.toHaveClass('sm:ml-16')
    expect(screen.queryByRole('navigation', { name: 'Workspace' })).not.toBeInTheDocument()
    expect(screen.getByRole('banner')).toHaveClass('shadow-header')
    expect(within(screen.getByRole('navigation', { name: 'Main navigation' })).getAllByRole('link').map((el) => el.textContent)).toEqual(['Home', 'Dashboard', 'Guide'])
  })
})

it('hides the rail, menu links and page crumb while locked', () => {
  renderLayout({ path: '/samples/export', can: () => true, locked: true })
  expect(screen.queryByRole('navigation', { name: 'Workspace' })).not.toBeInTheDocument()
  const crumbs = within(screen.getByRole('banner')).getByRole('navigation', { name: 'Main navigation' })
  expect(within(crumbs).getAllByRole('link')).toHaveLength(1)
  expect(screen.queryByRole('link', { name: 'Export' })).not.toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Samples' })).not.toBeInTheDocument()
  expect(screen.getByRole('main')).not.toHaveClass('sm:ml-16')
  expect(screen.getByRole('contentinfo').parentElement).not.toHaveClass('sm:ml-16')
})
