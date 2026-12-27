import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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
        <AuthContext value={{ session: null, initializing: false, restoreFailed: false, restoreSession: () => undefined, login: async () => undefined, forgetSession: () => undefined, replaceSession: () => undefined, renameUser: () => undefined, logout: async () => undefined, can }}>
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

afterEach(() => {
  vi.restoreAllMocks()
})

describe('AppLayout', () => {
  it('defaults to the workspace shell with expanded labeled sidebar, compact footer, skip link and sign-in dialog', async () => {
    const user = userEvent.setup()
    renderLayout()

    expect(screen.getByRole('link', { name: 'Skip to content' })).toHaveAttribute('href', '#main-content')
    const main = screen.getByRole('main')
    expect(main).toHaveTextContent('page body')
    expect(main).toHaveAttribute('tabindex', '-1')
    expect(main.parentElement?.className).toBe('flex min-h-screen flex-col bg-canvas text-body ws-shell')
    expect(main).toHaveClass('min-w-0', 'flex-1', 'md:ml-[14.25rem]')
    expect(screen.getByRole('contentinfo')).toHaveClass('ws-quiet-footer')
    expect(screen.getByRole('contentinfo').parentElement).toHaveClass('md:ml-[14.25rem]')
    expect(within(screen.getByRole('banner')).getByRole('navigation', { name: 'Main navigation' })).toHaveTextContent('Workspace')
    expect(main).not.toHaveFocus()

    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(screen.getByRole('dialog')).toHaveAttribute('open')
  })

  it('uses a theme-independent text color on the focused skip link', async () => {
    const user = userEvent.setup()
    renderLayout()
    const skip = screen.getByRole('link', { name: 'Skip to content' })
    await user.tab()
    expect(skip).toHaveFocus()
    expect(skip).toHaveClass('focus:bg-accent', 'focus:text-brand-surface')
    expect(skip).not.toHaveClass('focus:text-brand')
  })

  it('renders the grouped labeled sidebar from the catalog filtered by permissions and persists collapse state', async () => {
    const user = userEvent.setup()
    renderLayout({ path: '/samples/export', can: (action) => action === 'sample:view_list_detail' })
    const rail = screen.getByRole('navigation', { name: 'Workspace' })
    expect(rail).toHaveAttribute('data-collapsed', 'false')
    expect(within(rail).getByText('Surveillance')).toBeVisible()
    expect(within(rail).getByText('Laboratory')).toBeVisible()

    const links = within(rail).getAllByRole('link')
    expect(links.map((link) => link.getAttribute('aria-label'))).toEqual(['Dashboard', 'Samples', 'Guide', 'Public Home'])
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/dashboard', '/samples', '/guide', '/'])
    expect(within(rail).getByRole('link', { name: 'Samples' })).toHaveAttribute('aria-current', 'page')
    expect(within(rail).getByRole('link', { name: 'Samples' })).toHaveAttribute('title', 'Samples')
    expect(within(rail).getByRole('link', { name: 'Public Home' })).not.toHaveAttribute('aria-current')

    const toggle = within(rail).getByRole('button', { name: 'Collapse rail' })
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    await user.click(toggle)
    expect(rail).toHaveAttribute('data-collapsed', 'true')
    expect(screen.getByRole('main')).toHaveClass('md:ml-16')
    expect(localStorage.getItem('agriscan.sidebar-collapsed')).toBe('true')
    expect(within(rail).getByRole('button', { name: 'Expand rail' })).toHaveAttribute('aria-expanded', 'false')
  })

  it('falls back safely when localStorage throws', async () => {
    const user = userEvent.setup()
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    renderLayout({ path: '/dashboard' })
    const rail = screen.getByRole('navigation', { name: 'Workspace' })
    expect(rail).toHaveAttribute('data-collapsed', 'false')
    await user.click(within(rail).getByRole('button', { name: 'Collapse rail' }))
    expect(rail).toHaveAttribute('data-collapsed', 'true')
  })

  it('derives breadcrumb sub-labels for sample detail, new, edit and API reference routes', () => {
    const detail = renderLayout({ path: '/samples/detail?sample_id=%20A%2BB%20' })
    const detailNav = within(screen.getByRole('banner')).getByRole('navigation', { name: 'Main navigation' })
    expect(within(detailNav).getByText('A+B')).toHaveClass('font-mono')
    detail.unmount()

    const badDetail = renderLayout({ path: '/samples/detail?sample_id=a&sample_id=b' })
    expect(within(screen.getByRole('banner')).getByRole('navigation', { name: 'Main navigation' })).toHaveTextContent('/ Laboratory /Samples')
    badDetail.unmount()

    const emptyDetail = renderLayout({ path: '/samples/detail?sample_id=%20%20' })
    expect(within(screen.getByRole('banner')).getByRole('navigation', { name: 'Main navigation' })).toHaveTextContent('/ Laboratory /Samples')
    emptyDetail.unmount()

    const create = renderLayout({ path: '/samples/new' })
    expect(within(screen.getByRole('banner')).getByRole('navigation', { name: 'Main navigation' })).toHaveTextContent('Add sample')
    create.unmount()

    const editId = renderLayout({ path: '/samples/edit?sample_id=S-9' })
    expect(within(screen.getByRole('banner')).getByRole('navigation', { name: 'Main navigation' })).toHaveTextContent('S-9')
    editId.unmount()

    const edit = renderLayout({ path: '/samples/edit' })
    expect(within(screen.getByRole('banner')).getByRole('navigation', { name: 'Main navigation' })).toHaveTextContent('Edit sample')
    edit.unmount()

    renderLayout({ path: '/guide/api' })
    expect(within(screen.getByRole('banner')).getByRole('navigation', { name: 'Main navigation' })).toHaveTextContent('Guide/API reference')
  })

  it('switches to the editorial shell without rail, offset or workspace palette and keeps the full footer', () => {
    renderLayout({ variant: 'editorial' })
    const main = screen.getByRole('main')
    expect(main.parentElement?.className).toBe('flex min-h-screen flex-col bg-canvas text-body')
    expect(main.className).toBe('flex-1')
    expect(screen.getByRole('contentinfo')).not.toHaveClass('ws-quiet-footer')
    expect(screen.getByRole('contentinfo').parentElement).not.toHaveClass('md:ml-[14.25rem]')
    expect(screen.queryByRole('navigation', { name: 'Workspace' })).not.toBeInTheDocument()
    expect(screen.getByRole('banner')).toHaveClass('backdrop-blur-md')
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
  expect(screen.getByRole('main')).not.toHaveClass('md:ml-[14.25rem]')
  expect(screen.getByRole('contentinfo').parentElement).not.toHaveClass('md:ml-[14.25rem]')
})
