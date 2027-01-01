import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { Link, MemoryRouter, useLocation } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AuthContext, type AuthContextValue, type AuthSession } from '../features/auth/auth'
import { AuthProvider } from '../features/auth/AuthProvider'
import apiSpecFixture from '../features/guide/__fixtures__/spec.json'
import { LocaleProvider } from '../shared/i18n/LocaleProvider'
import { AppRoutes } from './AppRoutes'

const faults = vi.hoisted(() => ({ account: false, forced: false, home: false }))

vi.mock('../features/samples/ImportDialog', () => ({
  default: ({ onClose }: { onClose: () => void }) => (
    <section aria-label="Import pop-up"><button type="button" onClick={onClose}>Close import</button></section>
  ),
}))

vi.mock('../features/account/AccountPage', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../features/account/AccountPage')>()
  const { createElement } = await import('react')
  return {
    default: (props: Parameters<typeof actual.default>[0]) => {
      if (faults.account) throw new Error('account page secret detail')
      return createElement(actual.default, props)
    },
  }
})

vi.mock('../features/account/ForcedPasswordPage', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../features/account/ForcedPasswordPage')>()
  const { createElement } = await import('react')
  return {
    default: (props: Parameters<typeof actual.default>[0]) => {
      if (faults.forced) throw new Error('forced page secret detail')
      return createElement(actual.default, props)
    },
  }
})

vi.mock('../features/homepage/HomePage', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../features/homepage/HomePage')>()
  const { createElement } = await import('react')
  return {
    ...actual,
    HomePage: (props: Parameters<typeof actual.HomePage>[0]) => {
      if (faults.home) throw new Error('home page secret detail')
      return createElement(actual.HomePage, props)
    },
  }
})

const permission = { action: 'sample:view_list_detail', data_scope: 'own_samples' }

const signedIn: AuthContextValue = {
  session: {
    accessToken: 'access',
    expiresIn: 60,
    user: { id: 10, email: 'a@example.invalid', name: 'Researcher A', role: 'researcher', must_change_password: false },
    permissions: [permission],
  },
  initializing: false,
  restoreFailed: false,
  restoreSession: vi.fn(),
  login: vi.fn(async () => undefined),
  logout: vi.fn(async () => undefined),
  can: (action) => action === permission.action,
  forgetSession: vi.fn(),
  replaceSession: () => undefined, renameUser: () => undefined,
}

function open(path: string, auth: AuthContextValue) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <LocaleProvider>
        <AuthContext value={auth}>
          <AppRoutes />
        </AuthContext>
      </LocaleProvider>
    </MemoryRouter>,
  )
}

beforeEach(() => vi.stubEnv('VITE_SNAPSHOT_URL', ''))
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  faults.account = false
  faults.forced = false
  faults.home = false
})

it('links Home hero and editorial nav to Dashboard and gates analytics for guests', async () => {
  const request = vi.spyOn(globalThis, 'fetch')
  const guest = { ...signedIn, session: null, can: () => false }
  open('/', guest)
  expect(within(screen.getByRole('banner')).queryByRole('navigation', { name: 'Workspace' })).not.toBeInTheDocument()
  const dashboard = within(screen.getByRole('main')).getByRole('link', { name: /Explore Public Dashboard/ })
  await userEvent.click(dashboard)
  expect(await screen.findByText('The public snapshot is not configured for this deployment.', {}, { timeout: 4000 })).toBeVisible()
  expect(screen.getByText(/Sign in with a laboratory account/)).toBeVisible()
  expect(within(screen.getByRole('navigation', { name: 'Main navigation' })).getByRole('link', { name: 'Dashboard' })).toHaveAttribute('aria-current', 'page')
  expect(request).not.toHaveBeenCalled()
})

it('opens SignInDialog from the Hero sign-in CTA on Home', async () => {
  const guest = { ...signedIn, session: null, can: () => false }
  open('/', guest)
  await userEvent.click(within(screen.getByRole('main')).getByRole('button', { name: 'Sign In' }))
  expect(screen.getByRole('dialog')).toBeVisible()
})

it.each([
  ['guest', { ...signedIn, session: null, can: () => false }, 'Sign in'],
  ['signed-in', signedIn, 'Researcher A — Researcher'],
])('shows language, theme and account controls over the hero on Home for a %s', (_, auth, account) => {
  open('/', auth)
  const header = within(screen.getByRole('banner'))
  expect(header.getByRole('button', { name: 'EN English' })).toBeVisible()
  expect(header.getByRole('button', { name: 'Toggle color theme' })).toBeVisible()
  expect(header.getByRole('button', { name: account })).toBeVisible()
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Unleash Global Food Security')
})

const emptyList = { data: [], total: 0, page: 1, page_size: 25, status_counts: { pending: 0, in_progress: 0, completed: 0, flagged: 0 } }

function allowed(...actions: string[]): AuthContextValue {
  const session = signedIn.session
  if (!session) throw new Error('Expected the signed-in test fixture')
  return {
    ...signedIn,
    session: { ...session, permissions: actions.map((action) => ({ action, data_scope: 'own_samples' })) },
    can: (candidate) => actions.includes(candidate),
  }
}

function mockSamples() {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (path) => Response.json(
    path === '/api/v1/sample-filter-options' ? { locations: [], sub_types: [], toxins: [], provinces: [] } : emptyList))
}

const listRequests = (request: ReturnType<typeof mockSamples>) => request.mock.calls.filter(([path]) => path === '/api/v1/samples?province=Bangkok')

it.each(['/samples/export', '/samples/import'])('guards the deep link %s with the list permission', (path) => {
  const request = vi.spyOn(globalThis, 'fetch')
  const guest = open(path, { ...signedIn, session: null, can: () => false })
  expect(screen.getByRole('heading', { name: 'Sign in to view samples' })).toBeVisible()
  expect(guest.container.firstElementChild).toHaveClass('ws-shell')
  guest.unmount()
  open(path, allowed('sample:export_records', 'sample:import_create'))
  expect(screen.getByRole('heading', { name: 'You do not have permission to view samples.' })).toBeVisible()
  expect(request).not.toHaveBeenCalled()
})

it('tells a viewer without the export right so inside the pop-up', async () => {
  mockSamples()
  open('/samples/export', signedIn)
  const dialog = await screen.findByRole('dialog', { name: 'Export samples' }, { timeout: 4000 })
  expect(within(dialog).getByRole('alert')).toHaveTextContent('You do not have permission to export samples.')
})

it('opens and closes the pop-ups over one mounted list, returning focus to the opener rather than the page', async () => {
  const request = mockSamples()
  open('/samples?province=Bangkok', allowed('sample:view_list_detail', 'sample:export_records', 'sample:import_create'))
  expect(await screen.findByText('No samples match these filters.', {}, { timeout: 4000 })).toBeVisible()
  const opener = screen.getByRole('link', { name: 'Export' })
  await userEvent.click(opener)
  expect(screen.getByRole('heading', { name: 'Export samples' })).toHaveFocus()
  await userEvent.click(screen.getByRole('button', { name: 'Close' }))
  expect(opener).toHaveFocus()
  await userEvent.click(screen.getByRole('link', { name: 'Import Data' }))
  await userEvent.click(await screen.findByRole('button', { name: 'Close import' }))
  expect(screen.getByRole('main')).not.toHaveFocus()
  expect(screen.getByRole('link', { name: 'Export' })).toBe(opener)
  // The second one is Export counting what it would download.
  expect(listRequests(request).length).toBe(2)
})

it('keeps the dashboard filters in the export pop-up opened by its link', async () => {
  const request = vi.spyOn(globalThis, 'fetch').mockImplementation(async (path) => String(path).startsWith('/api/v1/samples/export')
    ? Response.json({}, { status: 404 })
    : Response.json(String(path) === '/api/v1/sample-filter-options' ? { locations: [], sub_types: [], toxins: [], provinces: [] } : { ...emptyList, total: 2 }))
  open('/samples/export?region=Central&region=Northern&from=2026-01-01&to=2026-02-01', allowed('sample:view_list_detail', 'sample:export_records'))
  await userEvent.click(await screen.findByRole('button', { name: 'Export as CSV' }, { timeout: 4000 }))
  expect(await screen.findByText('No samples match these filters.')).toBeVisible()
  expect(request).toHaveBeenCalledWith('/api/v1/samples/export?region=Central&region=Northern&from=2026-01-01&to=2026-02-01&format=csv', expect.any(Object))
})

it('waits for auth and avoids requesting private data for Guest and denied states', async () => {
  const request = vi.spyOn(globalThis, 'fetch')
  const guest: AuthContextValue = { ...signedIn, session: null, can: () => false }
  const holder = open('/samples?province=Bangkok', { ...guest, initializing: true })
  expect(screen.getByRole('status')).toHaveTextContent('Loading')

  holder.rerender(
    <MemoryRouter initialEntries={['/samples?province=Bangkok']}>
      <LocaleProvider>
        <AuthContext value={guest}>
          <AppRoutes />
        </AuthContext>
      </LocaleProvider>
    </MemoryRouter>,
  )
  const main = within(screen.getByRole('main'))
  expect(main.getByRole('heading', { name: 'Sign in to view samples' })).toBeVisible()
  await userEvent.click(main.getByRole('button', { name: 'Sign in' }))
  expect(screen.getByRole('dialog')).toBeVisible()

  holder.rerender(
    <MemoryRouter initialEntries={['/samples?province=Bangkok']}>
      <LocaleProvider>
        <AuthContext value={{ ...signedIn, session: signedIn.session ? { ...signedIn.session, permissions: [] } : null, can: () => false }}>
          <AppRoutes />
        </AuthContext>
      </LocaleProvider>
    </MemoryRouter>,
  )
  expect(main.getByRole('heading', { name: 'You do not have permission to view samples.' })).toBeVisible()
  expect(within(screen.getByRole('navigation', { name: 'Workspace' })).queryByRole('link', { name: 'Samples' })).not.toBeInTheDocument()
  expect(request).not.toHaveBeenCalled()
})

it('loads /samples directly from session scope without /auth/me, moves focus across routes, and navigates back to home via SPA', async () => {
  const scrollIntoView = vi.fn()
  Element.prototype.scrollIntoView = scrollIntoView

  const sampleRow = {
    sample_id: 'A+B', sub_type: 'Rice', region: 'Central', province: 'Bangkok', district: 'Chatuchak', food_feed_type: null,
    collection_date: null, status: 'completed', tested_toxin_count: 0, positive_toxin_count: 0,
    received_at: '2026-05-01T00:00:00Z', screening_result: null, additional_info: null, purpose: null, sample_type: null, processing_type: null, collected_by: null, recorded_by_id: 7, recorded_by_name: 'Researcher A', updated_at: '2026-05-02T00:00:00.123456Z', mycotoxin_results: [], process_logs: [],
  }
  const request = vi.spyOn(globalThis, 'fetch').mockImplementation(async (path) => {
    if (path === '/api/v1/sample-filter-options') return Response.json({ locations: [], sub_types: [], toxins: [], provinces: [] })
    if (path === '/api/v1/sample-details?sample_id=A%2BB') return Response.json(sampleRow)
    return Response.json({ data: [sampleRow], total: 1, page: 1, page_size: 25, status_counts: { pending: 0, in_progress: 0, completed: 0, flagged: 0 } })
  })

  open('/samples', signedIn)
  expect(await screen.findByRole('link', { name: 'A+B' }, { timeout: 4000 })).toBeVisible()
  const nav = within(screen.getByRole('navigation', { name: 'Main navigation' }))
  expect(nav.getByRole('link', { name: 'Samples' })).toHaveAttribute('aria-current', 'page')
  expect(screen.getByRole('main')).toHaveFocus()
  expect(request.mock.calls.map(([path]) => path)).toEqual(['/api/v1/samples', '/api/v1/sample-filter-options'])

  // Blur main, navigate to detail, and verify focus returns to main on route change
  const detailLink = screen.getByRole('link', { name: 'A+B' })
  detailLink.focus()
  expect(screen.getByRole('main')).not.toHaveFocus()
  await userEvent.click(detailLink)
  expect(await screen.findByText('No test results have been recorded.', {}, { timeout: 4000 })).toBeVisible()
  expect(screen.getByRole('main')).toHaveFocus()
  expect(request.mock.calls.map(([path]) => path)).toEqual(['/api/v1/samples', '/api/v1/sample-filter-options', '/api/v1/sample-details?sample_id=A%2BB'])

  // Clicking Overview in Footer from /samples navigates to /#highlights via SPA without reload and scrolls section into view
  await userEvent.click(within(screen.getByRole('contentinfo')).getByRole('link', { name: 'Overview' }))
  expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('Unleash Global Food Security')
  expect(screen.getByRole('banner')).toBeInTheDocument()
  expect(scrollIntoView).toHaveBeenCalledOnce()

  // Returning Home uses the editorial header (no workspace rail) while Samples remains reachable from it
  await userEvent.click(within(screen.getByRole('navigation', { name: 'Main navigation' })).getByRole('link', { name: 'Samples' }))
  expect(await screen.findByRole('link', { name: 'A+B' })).toBeVisible()
  await userEvent.click(within(screen.getByRole('navigation', { name: 'Main navigation' })).getByRole('link', { name: 'Workspace' }))
  expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('Unleash Global Food Security')
  expect(screen.getByRole('banner')).toBeVisible()
})

it('lets an expired account reopen the sign-in dialog for the same route on 401', async () => {
  const forget = vi.fn()
  vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({ code: 'INVALID_TOKEN' }, { status: 401 }))
  open('/samples/detail?sample_id=A%2BB', { ...signedIn, forgetSession: forget })
  const alert = await screen.findByRole('alert')
  await userEvent.click(within(alert).getByRole('button', { name: 'Sign in' }))
  expect(forget).toHaveBeenCalledOnce()
  expect(screen.getByRole('dialog')).toBeVisible()
})

it('shows a localized shell around an unknown route', () => {
  const scrollIntoView = vi.fn()
  Element.prototype.scrollIntoView = scrollIntoView
  const view = open('/unknown#main-content', signedIn)
  expect(screen.getByRole('heading', { name: 'Page not found' })).toBeVisible()
  expect(within(screen.getByRole('main')).getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/')
  expect(view.container.firstElementChild).toHaveClass('ws-shell')
  expect(scrollIntoView).not.toHaveBeenCalled()
  expect(document.title).toBe('Page not found | AgriScan Pro')
})

it('uses the editorial shell on Home and the workspace shell on inner routes', () => {
  const home = open('/', { ...signedIn, session: null, can: () => false })
  expect(home.container.firstElementChild).not.toHaveClass('ws-shell')
  expect(screen.queryByRole('navigation', { name: 'Workspace' })).not.toBeInTheDocument()
  home.unmount()

  for (const path of ['/samples/detail', '/x/samples', '/samples/export/unknown']) {
    const view = open(path, { ...signedIn, session: null, can: () => false })
    expect(view.container.firstElementChild).toHaveClass('ws-shell')
    view.unmount()
  }
})

it('waits for auth before choosing between the public and internal dashboard', () => {
  open('/dashboard', { ...signedIn, initializing: true })
  expect(within(screen.getByRole('main')).getByRole('status')).toHaveTextContent('Loading')
})

it('opens the internal dashboard for accounts with dashboard:view_internal', async () => {
  const internal = { action: 'dashboard:view_internal', data_scope: 'lab_all_samples' }
  const session = signedIn.session
  if (!session) throw new Error('Expected a test session')
  vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise(() => {}))
  open('/dashboard', { ...signedIn, session: { ...session, permissions: [internal] }, can: (action) => action === internal.action })
  expect(await screen.findByRole('form', { name: 'Dashboard Filters' }, { timeout: 4000 })).toBeVisible()
  expect(screen.queryByText('The public snapshot is not configured for this deployment.')).not.toBeInTheDocument()
})

it('shows signed-in accounts without internal access the public dashboard with no sign-in prompt', async () => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise(() => {}))
  open('/dashboard', { ...signedIn, can: () => false })
  expect(await screen.findByText('The public snapshot is not configured for this deployment.', {}, { timeout: 4000 })).toBeVisible()
  expect(screen.queryByText(/Sign in with a laboratory account/)).not.toBeInTheDocument()
})

it('renders the homepage when a deep-linked section no longer exists', () => {
  const scrollIntoView = vi.fn()
  Element.prototype.scrollIntoView = scrollIntoView
  open('/#missing-section', signedIn)
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Unleash Global Food Security')
  expect(scrollIntoView).not.toHaveBeenCalled()
})

it('cancels list fetches when the route is unmounted', async () => {
  let captured: AbortSignal | null | undefined
  const request = vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    if (input === '/api/v1/sample-filter-options') return Promise.resolve(Response.json({ locations: [], sub_types: [], toxins: [], provinces: [] }))
    captured = init?.signal
    return new Promise(() => {})
  })
  const rendered = open('/samples', signedIn)
  await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(2))
  act(() => rendered.unmount())
  expect(captured?.aborted).toBe(true)
})

it('aborts private sample and location requests when the account changes', async () => {
  const previousSignals: AbortSignal[] = []
  const delayed: ((response: Response) => void)[] = []
  const request = vi.spyOn(globalThis, 'fetch').mockImplementation((path, init) => {
    const accessToken = new Headers(init?.headers).get('Authorization')
    if (accessToken === 'Bearer access') {
      if (init?.signal) previousSignals.push(init.signal)
      return new Promise<Response>((resolve) => delayed.push(resolve))
    }
    if (path === '/api/v1/sample-filter-options') {
      return Promise.resolve(Response.json({ locations: [{ region: 'Central', province: 'Bangkok' }], sub_types: [], toxins: [], provinces: [] }))
    }
    return Promise.resolve(Response.json({ data: [], total: 0, page: 1, page_size: 25, status_counts: { pending: 0, in_progress: 0, completed: 0, flagged: 0 } }))
  })
  const view = open('/samples', signedIn)
  await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(2))
  const { session } = signedIn
  if (!session) throw new Error('Expected a test session')
  view.rerender(
    <MemoryRouter initialEntries={['/samples']}>
      <LocaleProvider><AuthContext value={{
        ...signedIn,
        session: { ...session, accessToken: 'access-b', user: { ...session.user, id: 11 } },
      }}><AppRoutes /></AuthContext></LocaleProvider>
    </MemoryRouter>,
  )
  expect(await screen.findByText('There are no samples in your scope yet.')).toBeVisible()
  expect(await screen.findByText('Bangkok')).toBeInTheDocument()
  expect(previousSignals).toHaveLength(2)
  expect(previousSignals.every((signal) => signal.aborted)).toBe(true)
  await act(async () => {
    for (const resolve of delayed) {
      resolve(Response.json({ locations: [{ region: 'Northern', province: 'Chiang Mai' }], sub_types: [], toxins: [], provinces: [] }))
    }
  })
  expect(screen.queryByText('Chiang Mai')).not.toBeInTheDocument()
})

it.each([
  ['/samples/new', 'sample:create', 'Sign in to add samples', 'You do not have permission to add samples.', 'Add sample'],
  ['/samples/edit?sample_id=A%2BB', 'sample:edit', 'Sign in to edit samples', 'You do not have permission to edit samples.', 'Edit sample'],
] as const)('guards %s with its own action and loads the page lazily', async (path, action, signInTitle, deniedTitle, page) => {
  const session = signedIn.session
  if (!session) throw new Error('Expected the signed-in test fixture')
  const sample = {
    sample_id: 'A+B', sub_type: 'Rice', region: 'Central', province: 'Bangkok', district: 'Chatuchak', food_feed_type: null,
    collection_date: null, status: 'completed', tested_toxin_count: 0, positive_toxin_count: 0, received_at: '2026-05-01T00:00:00Z',
    screening_result: null, additional_info: null, purpose: null, sample_type: null, processing_type: null, collected_by: null,
    recorded_by_id: 10, recorded_by_name: 'Researcher A', updated_at: '2026-05-02T00:00:00.123456Z', mycotoxin_results: [], process_logs: [],
  }
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => (
    url === '/api/v1/sample-details?sample_id=A%2BB' ? Response.json(sample) : Response.json({ locations: [], sub_types: [], toxins: [], provinces: [] })))

  const guest = open(path, { ...signedIn, session: null, can: () => false })
  expect(screen.getByRole('heading', { name: signInTitle })).toBeVisible()
  guest.unmount()
  const denied = open(path, signedIn)
  expect(screen.getByRole('heading', { name: deniedTitle })).toBeVisible()
  denied.unmount()
  open(path, { ...signedIn, session: { ...session, permissions: [{ action, data_scope: 'own_samples' }] }, can: (value) => value === action })
  expect(await screen.findByRole('heading', { level: 1, name: page }, { timeout: 4000 })).toBeVisible()
})

const pageTimeout = { timeout: 4000 }
const temporary: AuthContextValue = {
  ...signedIn,
  session: { accessToken: 'access', expiresIn: 60, permissions: [permission], user: { id: 10, email: 'a@example.invalid', name: 'Researcher A', role: 'researcher', must_change_password: true } },
  can: () => true,
}

it.each(['/', '/dashboard', '/samples', '/samples/export', '/users', '/audit', '/account', '/guide', '/guide/api', '/nowhere'])(
  'shows only the set-password screen at %s while the password is temporary, and asks the API for nothing', async (path) => {
    const request = vi.spyOn(globalThis, 'fetch')
    open(path, temporary)
    expect(await screen.findByRole('heading', { level: 1, name: 'Set your own password' }, pageTimeout)).toBeVisible()
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeVisible()
    expect(screen.queryByRole('navigation', { name: 'Workspace' })).not.toBeInTheDocument()
    expect(screen.getByRole('main')).toHaveFocus()
    expect(request).not.toHaveBeenCalled()
  })

it('opens the account page and the users page on their routes', async () => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(null, { status: 500 }))
  const account = open('/account', signedIn)
  expect(await screen.findByRole('heading', { level: 1, name: 'My account' }, pageTimeout)).toBeVisible()
  account.unmount()
  open('/users', signedIn)
  expect(await screen.findByRole('heading', { name: 'Only administrators can manage users.' }, pageTimeout)).toBeVisible()
})

it('opens both pages of a forgotten password to a guest, and focuses main', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ enabled: false }))
  const guest = { ...signedIn, session: null, can: () => false }
  const forgot = open('/forgot-password', guest)
  expect(await screen.findByRole('heading', { level: 1, name: 'Forgot your password' }, pageTimeout)).toBeVisible()
  expect(screen.getByRole('main')).toHaveFocus()
  forgot.unmount()
  open('/reset-password#token=T', guest)
  expect(await screen.findByRole('form', { name: 'Set a new password' }, pageTimeout)).toBeVisible()
  expect(screen.getByRole('main')).toHaveFocus()
})

it('opens the link of an email while the password is temporary, without the menus', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ enabled: true }))
  const reset = open('/reset-password#token=T', temporary)
  expect(await screen.findByRole('form', { name: 'Set a new password' }, pageTimeout)).toBeVisible()
  expect(screen.queryByRole('navigation', { name: 'Workspace' })).not.toBeInTheDocument()
  reset.unmount()
  open('/forgot-password', temporary)
  expect(await screen.findByRole('form', { name: 'Forgot your password' }, pageTimeout)).toBeVisible()
  expect(screen.queryByRole('navigation', { name: 'Workspace' })).not.toBeInTheDocument()
})

it('opens the activity log on its route', async () => {
  open('/audit', signedIn)
  expect(await screen.findByRole('heading', { name: 'Only administrators can view the activity log.' }, pageTimeout)).toBeVisible()
})

it('opens the guide to guests and keeps the API reference for signed-in users', async () => {
  const request = vi.spyOn(globalThis, 'fetch')
  const guest = { ...signedIn, session: null, can: () => false }
  const guide = open('/guide', guest)
  expect(await screen.findByRole('heading', { level: 1, name: 'Guide' }, pageTimeout)).toBeVisible()
  expect(screen.getByRole('main')).toHaveFocus()
  expect(within(screen.getByRole('navigation', { name: 'Workspace' })).getByRole('link', { name: 'Guide' })).toHaveAttribute('aria-current', 'page')
  guide.unmount()
  open('/guide/api', guest)
  expect(await screen.findByRole('heading', { name: 'Sign in to read the API reference' }, pageTimeout)).toBeVisible()
  expect(request).not.toHaveBeenCalled()
})

it('gives focus to the section a guide address names, not to the page', async () => {
  Element.prototype.scrollIntoView = vi.fn()
  open('/guide#export', signedIn)
  const heading = await screen.findByRole('heading', { level: 2, name: 'Exporting data' }, pageTimeout)
  expect(heading).toHaveFocus()
  await userEvent.click(within(screen.getByRole('navigation', { name: 'On this page' })).getByRole('link', { name: 'Roles' }))
  expect(screen.getByRole('heading', { level: 2, name: 'Roles' })).toHaveFocus()
})

it('focuses main on the sign-in prompt of an API guide anchor for a guest, and the endpoint itself when signed in', async () => {
  Element.prototype.scrollIntoView = vi.fn()
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json(apiSpecFixture))
  const guest = open('/guide/api#getHealth', { ...signedIn, session: null, can: () => false })
  expect(await screen.findByRole('heading', { name: 'Sign in to read the API reference' }, pageTimeout)).toBeVisible()
  await waitFor(() => expect(screen.getByRole('main')).toHaveFocus())
  guest.unmount()

  open('/guide/api#getHealth', signedIn)
  const summary = (await screen.findByText('Check the service', {}, pageTimeout)).closest('summary')
  expect(summary).not.toBeNull()
  await waitFor(() => expect(summary).toHaveFocus())
  expect(screen.getByRole('main')).not.toHaveFocus()
})

it.each(['/guidebook#part', '/guide/other#part'])('moves focus to main on addresses merely starting with /guide: %s', async (path) => {
  Element.prototype.scrollIntoView = vi.fn()
  open(path, signedIn)
  expect(await screen.findByRole('heading', { name: 'Page not found' }, pageTimeout)).toBeVisible()
  await waitFor(() => expect(screen.getByRole('main')).toHaveFocus())
})

/** The app around a session that really changes when the password is saved. */
function Unlocking({ path }: { path: string }) {
  const [current, setCurrent] = useState<AuthSession | null>(temporary.session)
  return (
    <MemoryRouter initialEntries={[path]}>
      <LocaleProvider>
        <AuthContext value={{ ...temporary, session: current, replaceSession: setCurrent }}>
          <AppRoutes />
        </AuthContext>
      </LocaleProvider>
    </MemoryRouter>
  )
}

it.each(['/', '/nowhere'])('announces the new password and focuses the content after unlocking %s', async (path) => {
  const session = temporary.session
  if (!session) throw new Error('Expected the temporary test session')
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({
    access_token: 'fresh', expires_in: 60, permissions: [permission], user: { ...session.user, must_change_password: false },
  }))
  const view = render(<Unlocking path={path} />)
  await screen.findByRole('heading', { level: 1, name: 'Set your own password' }, pageTimeout)
  // The live region is already there, so that text arriving in it is announced.
  const live = view.container.querySelector('[aria-live="polite"]')
  expect(live).toBeEmptyDOMElement()
  await userEvent.type(screen.getByLabelText(/^Current password/), 'temporary-pass')
  await userEvent.type(screen.getByLabelText(/^New password/), 'a-long-new-secret')
  await userEvent.type(screen.getByLabelText(/^Confirm new password/), 'a-long-new-secret')
  await userEvent.click(screen.getByRole('button', { name: 'Change password' }))
  const message = await screen.findByText(/^Your password was changed\./)
  expect(message).toBeVisible()
  expect(live).toContainElement(message)
  expect(screen.queryByRole('heading', { name: 'Set your own password' })).not.toBeInTheDocument()
  await vi.waitFor(() => expect(screen.getByRole('main')).toHaveFocus())
  await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
  expect(screen.queryByText(/^Your password was changed\./)).not.toBeInTheDocument()
  expect(screen.getByRole('main')).toHaveFocus()
})

it('drops the notice once the user moves on', async () => {
  const session = temporary.session
  if (!session) throw new Error('Expected the temporary test session')
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({
    access_token: 'fresh', expires_in: 60, permissions: [permission], user: { ...session.user, must_change_password: false },
  }))
  render(<Unlocking path="/nowhere" />)
  await userEvent.type(await screen.findByLabelText(/^Current password/, {}, pageTimeout), 'temporary-pass')
  await userEvent.type(screen.getByLabelText(/^New password/), 'a-long-new-secret')
  await userEvent.type(screen.getByLabelText(/^Confirm new password/), 'a-long-new-secret')
  await userEvent.click(screen.getByRole('button', { name: 'Change password' }))
  await screen.findByText(/^Your password was changed\./)
  await userEvent.click(within(screen.getByRole('main')).getByRole('link', { name: 'Home' }))
  expect(screen.queryByText(/^Your password was changed\./)).not.toBeInTheDocument()
})

it('keeps the shell around a page that throws and shows the next page chosen in the menu', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  faults.account = true
  open('/account', signedIn)
  const alert = await screen.findByRole('alert', {}, pageTimeout)
  expect(within(alert).getByRole('heading', { level: 1, name: 'This page could not be opened' })).toBeVisible()
  expect(within(alert).getByRole('button', { name: 'Try again' })).toBeVisible()
  expect(within(alert).getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/')
  expect(screen.queryByText(/account page secret detail/)).not.toBeInTheDocument()
  expect(screen.getByRole('banner')).toBeVisible()
  expect(within(screen.getByRole('navigation', { name: 'Workspace' })).getByRole('link', { name: 'Guide' })).toBeVisible()
  expect(screen.getByRole('contentinfo')).toBeVisible()
  expect(document.title).toBe('This page could not be opened | AgriScan Pro')
  await userEvent.click(within(screen.getByRole('navigation', { name: 'Workspace' })).getByRole('link', { name: 'Guide' }))
  expect(await screen.findByRole('heading', { level: 1, name: 'Guide' }, pageTimeout)).toBeVisible()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(screen.queryByText('This page could not be opened')).not.toBeInTheDocument()
  expect(document.title).toBe('Guide | AgriScan Pro')
})

it('shows the page error on the forced-password screen in Thai with no home link', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  localStorage.setItem('agriscan-locale', 'th')
  faults.forced = true
  open('/samples', temporary)
  const alert = await screen.findByRole('alert', {}, pageTimeout)
  expect(within(alert).getByRole('heading', { level: 1, name: 'ไม่สามารถเปิดหน้านี้ได้' })).toBeVisible()
  expect(within(alert).getByRole('button', { name: 'ลองใหม่' })).toBeVisible()
  expect(within(alert).queryByRole('link')).not.toBeInTheDocument()
  expect(screen.getByRole('banner')).toBeVisible()
  expect(screen.getByRole('contentinfo')).toBeVisible()
  expect(screen.queryByText(/forced page secret detail/)).not.toBeInTheDocument()
  expect(document.title).toBe('ไม่สามารถเปิดหน้านี้ได้ | AgriScan Pro')
})

it('clears the page error when only the search part of the address changes', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  faults.account = true
  render(
    <LocaleProvider><AuthContext value={signedIn}><MemoryRouter initialEntries={['/account?tab=a']}>
      <AppRoutes />
      <Link to="/account?tab=b">other tab</Link>
    </MemoryRouter></AuthContext></LocaleProvider>,
  )
  expect(await screen.findByRole('alert', {}, pageTimeout)).toBeVisible()
  faults.account = false
  await userEvent.click(screen.getByRole('link', { name: 'other tab' }))
  expect(await screen.findByRole('heading', { level: 1, name: 'My account' }, pageTimeout)).toBeVisible()
  expect(screen.queryByText('This page could not be opened')).not.toBeInTheDocument()
})

it('shows the page error on Home without a home link', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  faults.home = true
  open('/', { ...signedIn, session: null, can: () => false })
  const alert = await screen.findByRole('alert', {}, pageTimeout)
  expect(within(alert).getByRole('heading', { level: 1, name: 'This page could not be opened' })).toBeVisible()
  expect(within(alert).queryByRole('link')).not.toBeInTheDocument()
  expect(screen.queryByText(/home page secret detail/)).not.toBeInTheDocument()
  expect(screen.getByRole('banner')).toBeVisible()
  expect(screen.getByRole('contentinfo')).toBeVisible()
})

it('keeps the samples page and its state when the search part or a pop-up address changes', async () => {
  mockSamples()
  open('/samples?province=Bangkok', allowed('sample:view_list_detail', 'sample:export_records', 'sample:import_create'))
  expect(await screen.findByText('No samples match these filters.', {}, pageTimeout)).toBeVisible()
  await userEvent.click(screen.getByLabelText('Customize view'))
  const search = screen.getByRole('searchbox', { name: 'Search columns' })
  await userEvent.type(search, 'District')
  expect(search).toHaveValue('District')
  const statusTabs = screen.getByRole('navigation', { name: 'Status' })
  await userEvent.click(within(statusTabs).getByRole('link', { name: /In analysis/ }))
  await waitFor(() => expect(within(statusTabs).getByRole('link', { name: /In analysis/ })).toHaveAttribute('aria-current', 'page'))
  expect(screen.getByRole('searchbox', { name: 'Search columns' })).toHaveValue('District')
  await userEvent.click(screen.getByRole('link', { name: 'Export' }))
  expect(await screen.findByRole('heading', { name: 'Export samples' }, pageTimeout)).toBeVisible()
  expect(screen.getByRole('searchbox', { name: 'Search columns' })).toHaveValue('District')
  await userEvent.click(screen.getByRole('link', { name: 'Import Data' }))
  expect(await screen.findByRole('region', { name: 'Import pop-up' }, pageTimeout)).toBeVisible()
  expect(screen.getByRole('searchbox', { name: 'Search columns' })).toHaveValue('District')
})

const recordableSample = {
  sample_id: 'A+B', sub_type: 'Rice', region: 'Central', province: 'Bangkok', district: 'Chatuchak', food_feed_type: null,
  collection_date: null, status: 'completed', tested_toxin_count: 0, positive_toxin_count: 0, received_at: '2026-05-01T00:00:00Z',
  screening_result: null, additional_info: null, purpose: null, sample_type: null, processing_type: null, collected_by: null,
  recorded_by_id: 10, recorded_by_name: 'Researcher A', updated_at: '2026-05-02T00:00:00.123456Z', mycotoxin_results: [], process_logs: [],
}

function mockRecordableApi(owner = recordableSample.recorded_by_id) {
  Element.prototype.scrollIntoView = () => undefined
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
    if (url === '/api/v1/sample-filter-options') {
      return Response.json({ locations: [], sub_types: [], toxins: [{ code: 'AFB1', label: 'Aflatoxin B1' }], provinces: [] })
    }
    return Response.json({ ...recordableSample, recorded_by_id: owner })
  })
}

function openWithNav(initialPath: string, auth: AuthContextValue) {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <LocaleProvider>
        <AuthContext value={auth}>
          <nav aria-label="Test links">
            <Link to="/samples/detail?sample_id=A%2BB&province=Bangkok">test-detail</Link>
            <Link to="/samples/edit?sample_id=A%2BB&province=Bangkok">test-edit</Link>
            <Link to="/samples/edit?sample_id=A%2BB&province=Bangkok#results">test-edit-results</Link>
            <Link to="/samples/edit?sample_id=A%2BB&province=Bangkok#other">test-edit-other</Link>
          </nav>
          <AppRoutes />
        </AuthContext>
      </LocaleProvider>
    </MemoryRouter>,
  )
}

const editResultsRegion = () => screen.getByRole('region', { name: 'Mycotoxin results' })

it('ends with the focus on the results, not on <main>, for an Edit #results navigation with the sample already in the cache', async () => {
  const request = mockRecordableApi()
  const auth = allowed('sample:view_list_detail', 'sample:edit')
  openWithNav('/samples/detail?sample_id=A%2BB&province=Bangkok', auth)
  expect(await screen.findByText('No test results have been recorded.', {}, pageTimeout)).toBeVisible()

  // Warm the lazy edit page once, then come back to the detail page so the next form mounts in the navigation commit.
  await userEvent.click(screen.getByRole('link', { name: 'test-edit' }))
  await screen.findByLabelText('Aflatoxin B1 (AFB1)', {}, pageTimeout)
  await waitFor(() => expect(screen.getByRole('main')).toHaveFocus())
  expect(editResultsRegion()).not.toHaveFocus()

  await userEvent.click(screen.getByRole('link', { name: 'test-detail' }))
  expect(await screen.findByText('No test results have been recorded.')).toBeVisible()
  await waitFor(() => expect(screen.getByRole('main')).toHaveFocus())

  await userEvent.click(screen.getByRole('link', { name: 'test-edit-results' }))
  await screen.findByRole('heading', { level: 1, name: 'Edit sample' }, pageTimeout)
  const results = editResultsRegion()
  await waitFor(() => expect(results).toHaveFocus())
  expect(results).toHaveAttribute('id', 'results')
  expect(request.mock.calls.filter(([url]) => url === '/api/v1/sample-details?sample_id=A%2BB')).toHaveLength(1)
})

it('leaves the focus on <main> when the sample of an Edit #results address does not exist', async () => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ code: 'RESOURCE_NOT_FOUND' }, { status: 404 }))
  open('/samples/edit?sample_id=GONE#results', allowed('sample:view_list_detail', 'sample:edit'))
  expect(await screen.findByRole('alert', {}, pageTimeout)).toBeVisible()
  expect(screen.getByRole('main')).toHaveFocus()
})

it('follows the Record results link from detail to an edit form with the results section on focus', async () => {
  mockRecordableApi()
  const auth = allowed('sample:view_list_detail', 'sample:edit')
  openWithNav('/samples/detail?sample_id=A%2BB&province=Bangkok', auth)
  expect(await screen.findByText('No test results have been recorded.', {}, pageTimeout)).toBeVisible()

  const link = within(screen.getByRole('region', { name: 'Mycotoxin results' })).getByRole('link', { name: 'Record results' })
  expect(link).toHaveAttribute('href', '/samples/edit?sample_id=A%2BB&province=Bangkok#results')
  await userEvent.click(link)
  await screen.findByRole('heading', { level: 1, name: 'Edit sample' }, pageTimeout)
  const results = editResultsRegion()
  await waitFor(() => expect(results).toHaveFocus())
  expect(screen.getByRole('main')).not.toHaveFocus()
})

it('focuses the #results section after the sample loads when arriving uncached at /samples/edit#results', async () => {
  mockRecordableApi()
  open('/samples/edit?sample_id=A%2BB&province=Bangkok#results', allowed('sample:view_list_detail', 'sample:edit'))
  await screen.findByRole('heading', { level: 1, name: 'Edit sample' }, pageTimeout)
  const results = await screen.findByRole('region', { name: 'Mycotoxin results' }, pageTimeout)
  await waitFor(() => expect(results).toHaveFocus())
  expect(screen.getByRole('main')).not.toHaveFocus()
})

it.each([
  ['/samples/edit?sample_id=A%2BB&province=Bangkok', 'plain edit'],
  ['/samples/edit?sample_id=A%2BB&province=Bangkok#other', 'edit with an unrelated hash'],
])('still focuses <main> and leaves results unfocused for %s (%s)', async (url) => {
  mockRecordableApi()
  open(url, allowed('sample:view_list_detail', 'sample:edit'))
  await screen.findByRole('heading', { level: 1, name: 'Edit sample' }, pageTimeout)
  await screen.findByLabelText('Aflatoxin B1 (AFB1)', {}, pageTimeout)
  await waitFor(() => expect(screen.getByRole('main')).toHaveFocus())
  const results = editResultsRegion()
  expect(results).toHaveAttribute('id', 'results')
  expect(results).not.toHaveFocus()
})

it('focuses <main> on a detail address even when it carries #results', async () => {
  mockRecordableApi()
  open('/samples/detail?sample_id=A%2BB&province=Bangkok#results', allowed('sample:view_list_detail', 'sample:edit'))
  await screen.findByRole('heading', { level: 1, name: 'A+B' }, pageTimeout)
  await screen.findByText('No test results have been recorded.')
  await waitFor(() => expect(screen.getByRole('main')).toHaveFocus())
  expect(editResultsRegion()).not.toHaveFocus()
})

it.each([
  ['a guest', { ...signedIn, session: null, can: () => false }, 'Sign in to edit samples'],
  ['an account that may not edit', allowed('sample:view_list_detail'), 'You do not have permission to edit samples.'],
] as const)('focuses <main> when %s opens /samples/edit#results, without asking the API', async (_who, auth, message) => {
  const request = vi.spyOn(globalThis, 'fetch')
  open('/samples/edit?sample_id=A%2BB#results', auth)
  expect(await screen.findByText(message, {}, pageTimeout)).toBeVisible()
  await waitFor(() => expect(screen.getByRole('main')).toHaveFocus())
  expect(screen.queryByRole('region', { name: 'Mycotoxin results' })).not.toBeInTheDocument()
  expect(request).not.toHaveBeenCalled()
})

function generalUser(): AuthContextValue {
  const session = signedIn.session
  if (!session) throw new Error('Expected the signed-in test fixture')
  const permissions = [
    { action: 'homepage:view_public', data_scope: 'public' },
    { action: 'dashboard:view_public', data_scope: 'public_aggregate' },
  ]
  return {
    ...signedIn,
    session: { ...session, user: { ...session.user, name: 'General Viewer', role: 'user' }, permissions },
    can: (action) => permissions.some((permission) => permission.action === action),
  }
}

it('shows the public dashboard and only accessible destinations for a general user', async () => {
  const request = vi.spyOn(globalThis, 'fetch')
  open('/dashboard', generalUser())
  expect(await screen.findByText('The public snapshot is not configured for this deployment.', {}, pageTimeout)).toBeVisible()
  expect(screen.queryByRole('form', { name: 'Dashboard Filters' })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'General Viewer — General user' })).toBeVisible()
  const navigation = screen.getByRole('navigation', { name: 'Workspace' })
  expect(within(navigation).getAllByRole('link').map((link) => link.getAttribute('href')).sort()).toEqual(['/', '/dashboard', '/guide'])
  await userEvent.click(screen.getByRole('button', { name: 'Toggle menu' }))
  const menu = screen.getByRole('navigation', { name: 'Toggle menu' })
  expect(within(menu).getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(['/#main-content', '/dashboard', '/guide'])
  expect(request).not.toHaveBeenCalled()
})

it.each([
  ['/samples', 'You do not have permission to view samples.'],
  ['/samples/detail?sample_id=OTHER', 'You do not have permission to view samples.'],
  ['/samples/edit?sample_id=OTHER', 'You do not have permission to edit samples.'],
  ['/samples/new', 'You do not have permission to add samples.'],
  ['/users', 'Only administrators can manage users.'],
  ['/audit', 'Only administrators can view the activity log.'],
])('shows the existing access message at %s for a general user', async (path, message) => {
  const request = vi.spyOn(globalThis, 'fetch')
  open(path, generalUser())
  expect(await screen.findByRole('heading', { name: message }, pageTimeout)).toBeVisible()
  expect(request).not.toHaveBeenCalled()
})

function researchAssistant(): AuthContextValue {
  const session = signedIn.session
  if (!session) throw new Error('Expected the signed-in test fixture')
  const permissions = [
    { action: 'sample:view_list_detail', data_scope: 'lab_all_samples' },
    { action: 'sample:edit', data_scope: 'own_samples' },
    { action: 'sample:import_results', data_scope: 'own_samples' },
  ]
  return {
    ...signedIn,
    session: { ...session, user: { ...session.user, role: 'research_assistant' }, permissions },
    can: (action) => permissions.some((permission) => permission.action === action),
  }
}

it.each([10, 22])('shows the assistant both sample details, with actions limited to the owner %s', async (owner) => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ ...recordableSample, recorded_by_id: owner }))
  open('/samples/detail?sample_id=A%2BB', researchAssistant())
  expect(await screen.findByText('No test results have been recorded.', {}, pageTimeout)).toBeVisible()
  if (owner === 10) {
    expect(screen.getByRole('link', { name: 'Edit' })).toHaveAttribute('href', '/samples/edit?sample_id=A%2BB')
    expect(screen.getByRole('link', { name: 'Record results' })).toHaveAttribute('href', '/samples/edit?sample_id=A%2BB#results')
  } else {
    expect(screen.queryByRole('link', { name: 'Edit' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Record results' })).not.toBeInTheDocument()
  }
})

it.each([10, 22])('guards a typed edit address for an assistant when the owner is %s', async (owner) => {
  const request = mockRecordableApi(owner)
  open('/samples/edit?sample_id=A%2BB#results', researchAssistant())
  if (owner === 10) {
    expect(await screen.findByLabelText('Aflatoxin B1 (AFB1)', {}, pageTimeout)).toBeVisible()
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeVisible()
  } else {
    expect(await screen.findByRole('alert', {}, pageTimeout)).toHaveTextContent('You can only edit samples that you recorded.')
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument()
  }
  expect(request).toHaveBeenCalledWith('/api/v1/sample-details?sample_id=A%2BB', expect.anything())
})

const restoredSession = {
  access_token: 'access-1',
  expires_in: 900,
  user: { id: 10, email: 'a@example.invalid', name: 'Researcher A', role: 'researcher', must_change_password: false },
  permissions: [{ action: 'sample:view_list_detail', data_scope: 'own_samples' }],
}

function Address() {
  const { pathname, search } = useLocation()
  return <span data-testid="address">{pathname + search}</span>
}

function openLive(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <LocaleProvider>
        <AuthProvider>
          <AppRoutes />
          <Address />
        </AuthProvider>
      </LocaleProvider>
    </MemoryRouter>,
  )
}

function hangUntilAbort(init?: RequestInit) {
  return new Promise<Response>((_resolve, reject) => {
    const signal = init?.signal
    if (!signal) return
    if (signal.aborted) {
      reject(signal.reason ?? new DOMException('aborted', 'AbortError'))
      return
    }
    signal.addEventListener('abort', () => {
      reject(signal.reason ?? new DOMException('aborted', 'AbortError'))
    })
  })
}

function samplesBody(path: string) {
  if (path === '/api/v1/sample-filter-options') return { locations: [], sub_types: [], toxins: [], provinces: [] }
  return emptyList
}

it('restores the samples page after a 503 refresh and keeps the filtered address', async () => {
  const user = userEvent.setup()
  let refreshes = 0
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (path) => {
    if (path === '/api/v1/auth/refresh') {
      refreshes += 1
      return refreshes === 1
        ? Response.json({ code: 'SERVICE_UNAVAILABLE' }, { status: 503 })
        : Response.json(restoredSession)
    }
    return Response.json(samplesBody(String(path)))
  })

  openLive('/samples?province=Bangkok')
  expect(screen.getByRole('status')).toHaveTextContent('Loading')
  expect(screen.getByRole('status').closest('section')).not.toHaveFocus()
  expect(await screen.findByRole('heading', { name: 'The server cannot be reached for the moment.' })).toBeVisible()
  expect(screen.getByRole('heading', { name: 'The server cannot be reached for the moment.' })).not.toHaveFocus()
  expect(screen.queryByRole('heading', { name: 'Sign in to view samples' })).not.toBeInTheDocument()
  expect(screen.getByTestId('address')).toHaveTextContent('/samples?province=Bangkok')

  let finishRetry!: (value: Response) => void
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (path) => {
    if (path === '/api/v1/auth/refresh') {
      return new Promise<Response>((resolve) => { finishRetry = resolve })
    }
    return Response.json(samplesBody(String(path)))
  })
  await user.click(screen.getByRole('button', { name: 'Try again' }))
  expect(screen.getByRole('status')).toHaveTextContent('Loading')
  expect(screen.getByRole('main')).toHaveFocus()
  await act(async () => { finishRetry(Response.json(restoredSession)) })
  expect(await screen.findByText('No samples match these filters.', {}, { timeout: 4000 })).toBeVisible()
  expect(screen.getByRole('heading', { name: 'Samples' })).toBeVisible()
  expect(screen.getByTestId('address')).toHaveTextContent('/samples?province=Bangkok')
  expect(document.body).not.toHaveFocus()
  expect(screen.getByRole('main')).toHaveFocus()
})

it('asks a guest to sign in when the retry after a 503 answers 401', async () => {
  const user = userEvent.setup()
  let refreshes = 0
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (path) => {
    if (path === '/api/v1/auth/refresh') {
      refreshes += 1
      return refreshes === 1
        ? Response.json({ code: 'SERVICE_UNAVAILABLE' }, { status: 503 })
        : Response.json({ code: 'MISSING_TOKEN' }, { status: 401 })
    }
    return Response.json(samplesBody(String(path)))
  })

  openLive('/samples?province=Bangkok')
  expect(await screen.findByRole('heading', { name: 'The server cannot be reached for the moment.' })).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Try again' }))
  expect(await screen.findByRole('heading', { name: 'Sign in to view samples' })).toBeVisible()
  expect(screen.queryByRole('heading', { name: 'The server cannot be reached for the moment.' })).not.toBeInTheDocument()
  expect(screen.getByTestId('address')).toHaveTextContent('/samples?province=Bangkok')
})

it('shows the unreachable message when the first refresh never answers, after the request time limit', async () => {
  vi.useFakeTimers()
  vi.spyOn(globalThis, 'fetch').mockImplementation((_url, init) => hangUntilAbort(init))
  openLive('/samples?province=Bangkok')
  expect(screen.getByRole('status')).toHaveTextContent('Loading')
  expect(screen.queryByRole('heading', { name: 'The server cannot be reached for the moment.' })).not.toBeInTheDocument()

  await act(async () => { await vi.advanceTimersByTimeAsync(15_000) })
  expect(screen.getByRole('heading', { name: 'The server cannot be reached for the moment.' })).toBeVisible()
  expect(screen.getByRole('heading', { name: 'The server cannot be reached for the moment.' })).not.toHaveFocus()
  expect(screen.queryByRole('heading', { name: 'Sign in to view samples' })).not.toBeInTheDocument()
  vi.useRealTimers()
})

it('never shows the unreachable message when refresh answers 401 at once', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ code: 'MISSING_TOKEN' }, { status: 401 }))
  openLive('/samples?province=Bangkok')
  expect(await screen.findByRole('heading', { name: 'Sign in to view samples' })).toBeVisible()
  expect(screen.queryByRole('heading', { name: 'The server cannot be reached for the moment.' })).not.toBeInTheDocument()
})

it('lets a person sign in from the header after a 503 restore, and then shows the samples page', async () => {
  const user = userEvent.setup()
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (path) => {
    if (path === '/api/v1/auth/refresh') return Response.json({ code: 'SERVICE_UNAVAILABLE' }, { status: 503 })
    if (path === '/api/v1/auth/login') return Response.json(restoredSession)
    return Response.json(samplesBody(String(path)))
  })

  openLive('/samples?province=Bangkok')
  expect(await screen.findByRole('heading', { name: 'The server cannot be reached for the moment.' })).toBeVisible()
  const header = within(screen.getByRole('banner'))
  await user.click(header.getByRole('button', { name: 'Sign in' }))
  const dialog = screen.getByRole('dialog')
  await user.type(within(dialog).getByLabelText('Email address'), 'a@example.invalid')
  await user.type(within(dialog).getByLabelText('Password'), 'secret')
  await user.click(within(dialog).getByRole('button', { name: 'Sign in' }))
  expect(await screen.findByText('No samples match these filters.', {}, { timeout: 4000 })).toBeVisible()
  expect(screen.queryByRole('heading', { name: 'The server cannot be reached for the moment.' })).not.toBeInTheDocument()
  expect(screen.getByTestId('address')).toHaveTextContent('/samples?province=Bangkok')
})

it('leaves the homepage, the public dashboard and the guide as they are when restore fails', async () => {
  vi.stubEnv('VITE_SNAPSHOT_URL', 'https://snapshot.test/v2/')
  const request = vi.spyOn(globalThis, 'fetch').mockImplementation(async (path) => {
    if (path === '/api/v1/auth/refresh') return Response.json({ code: 'SERVICE_UNAVAILABLE' }, { status: 503 })
    return Response.json({})
  })

  const home = openLive('/')
  expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('Unleash Global Food Security')
  expect(screen.queryByRole('heading', { name: 'The server cannot be reached for the moment.' })).not.toBeInTheDocument()
  home.unmount()

  const guide = openLive('/guide')
  expect(await screen.findByRole('heading', { level: 1, name: 'Guide' })).toBeVisible()
  expect(screen.queryByRole('heading', { name: 'The server cannot be reached for the moment.' })).not.toBeInTheDocument()
  guide.unmount()

  openLive('/dashboard')
  await waitFor(() => expect(request.mock.calls.map(([url]) => String(url))).toContain('https://snapshot.test/v2/manifest.json'), { timeout: 4000 })
  expect(screen.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible()
  expect(screen.queryByRole('heading', { name: 'The server cannot be reached for the moment.' })).not.toBeInTheDocument()
})
