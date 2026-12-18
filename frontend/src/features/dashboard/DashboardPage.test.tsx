import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import { AuthContext, type AuthContextValue } from '../auth/auth'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import DashboardPage from './DashboardPage'
import fixture from './__fixtures__/response.json'

vi.mock('./RegionalRiskMap', () => ({ default: () => null }))
vi.mock('./DashboardAnalytics', () => ({ DashboardAnalytics: () => <h2>Analytics &amp; Trends</h2> }))

const viewPermission = { action: 'dashboard:view_internal', data_scope: 'own_samples' }
const auth: AuthContextValue = {
  session: {
    user: { id: 7, email: 'dev@example.invalid', name: 'Researcher', role: 'researcher' },
    accessToken: 'user-a', expiresIn: 600, permissions: [viewPermission],
  },
  initializing: false, login: vi.fn(), logout: vi.fn(), can: () => false, forgetSession: vi.fn(),
}
const weatherUnavailable = () => Response.json({ status: 'unavailable', data: null })

function RouteState() {
  const { search } = useLocation()
  return <span data-testid="route">{search}</span>
}

function tree(path: string, context: AuthContextValue, signIn: () => void, exportPath?: string) {
  return <MemoryRouter initialEntries={[path]}>
    <LocaleProvider><AuthContext value={context}>
      <DashboardPage onOpenSignIn={signIn} sampleExportPath={exportPath} />
      <RouteState />
    </AuthContext></LocaleProvider>
  </MemoryRouter>
}

function open(path = '/dashboard', context = auth, exportPath?: string) {
  const signIn = vi.fn()
  return { signIn, ...render(tree(path, context, signIn, exportPath)) }
}

function sessionWith(permissions: { action: string; data_scope: string }[], changes = {}) {
  if (!auth.session) throw new Error('test session required')
  return { ...auth.session, permissions, ...changes }
}

afterEach(() => vi.restoreAllMocks())

it('waits for auth and keeps analytics private from guests and sessions without a scoped permission', () => {
  const request = vi.spyOn(globalThis, 'fetch')
  const guest = { ...auth, session: null }
  const path = '/dashboard?province=Bangkok'
  const view = open(path, { ...guest, initializing: true })
  expect(screen.getByRole('status')).toHaveTextContent('Loading')
  view.rerender(tree(path, guest, view.signIn))
  expect(screen.getByRole('alert')).toHaveTextContent('You do not have permission to view this dashboard.')
  for (const permissions of [
    [], [{ ...viewPermission, data_scope: 'public' }],
    [{ action: 'sample:view_list_detail', data_scope: 'own_samples' }],
  ]) {
    view.rerender(tree(path, { ...auth, session: sessionWith(permissions) }, view.signIn))
    expect(screen.getByRole('alert')).toHaveTextContent('You do not have permission to view this dashboard.')
    expect(screen.getByRole('heading', { level: 1, name: 'Surveillance dashboard' })).toBeVisible()
  }
  expect(request).not.toHaveBeenCalled()
})

it('applies filter changes once, retains choices on an empty result, and exports the applied URL only', async () => {
  const changed = {
    ...fixture, data_scope: 'lab_all_samples',
    sections: { ...fixture.sections, kpis: { total_samples: 0, positive_samples: 0, positive_pct: 0, provinces_covered: 0, active_toxins_detected: 0 } },
  }
  let finish: ((value: Response) => void) | undefined
  const request = vi.spyOn(globalThis, 'fetch').mockImplementation(async (path) => {
    const url = String(path)
    if (url.includes('/weather')) return weatherUnavailable()
    if (url.includes('?')) return new Promise((resolve) => { finish = resolve })
    return Response.json({ ...fixture, data_scope: 'lab_all_samples' })
  })
  const lab = { ...auth, session: sessionWith([{ ...viewPermission, data_scope: 'lab_all_samples' }]) }
  const user = userEvent.setup()
  open('/dashboard', lab, '/samples/export')
  expect(screen.getByRole('status')).toHaveTextContent('Loading')
  await screen.findByRole('heading', { name: 'Province ranking' })
  await screen.findByText('Weather data is unavailable.', undefined, { timeout: 4500 })
  expect(screen.getAllByText('All lab samples')).not.toHaveLength(0)
  for (const [label, value] of [
    ['Total samples', '4'], ['Positive samples', '2'], ['Detection rate', '50%'],
    ['Provinces covered', '2'], ['Toxins detected', '2'],
  ] as const) {
    const kpis = within(screen.getByRole('region', { name: 'KPI Summary' }))
    expect(kpis.getByText(label).nextElementSibling?.textContent).toBe(value)
  }
  await screen.findByRole('heading', { name: 'Analytics & Trends' }, { timeout: 4500 })
  expect(screen.queryByText('Loading…')).not.toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Export sample records' })).toHaveAttribute('href', '/samples/export')
  await user.selectOptions(screen.getByRole('combobox', { name: 'Region' }), 'Northern')
  expect(screen.getByTestId('route')).toBeEmptyDOMElement()
  await user.click(screen.getByRole('button', { name: 'Apply filters' }))
  expect(screen.getByTestId('route')).toHaveTextContent('?region=Northern')
  expect(screen.getByRole('status')).toHaveTextContent('Loading')
  expect(screen.queryByRole('heading', { name: 'Province ranking' })).not.toBeInTheDocument()
  expect(screen.getByRole('option', { name: 'Central' })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Export sample records' })).toHaveAttribute('href', '/samples/export?region=Northern')
  await vi.waitFor(() => expect(finish).toBeDefined())
  await act(async () => finish?.(Response.json(changed)))
  expect(await screen.findByText('No samples match these filters.')).toBeVisible()
  expect(screen.getByRole('combobox', { name: 'Region' })).toHaveValue('Northern')
  expect(screen.getByRole('option', { name: 'Central' })).toBeInTheDocument()
  await screen.findByText('Weather data is unavailable.', undefined, { timeout: 4500 })
  expect(request.mock.calls.filter(([path]) => String(path).includes('?')).map(([path]) => path)).toEqual([
    '/api/v1/dashboard?region=Northern', '/api/v1/dashboard/weather?region=Northern',
  ])
  await user.click(screen.getByRole('link', { name: 'Clear filters' }))
  expect(screen.getByTestId('route')).toBeEmptyDOMElement()
  expect(await screen.findByRole('heading', { name: 'Province ranking' })).toBeVisible()
})

it('keeps filters available for an invalid URL without requesting private data', () => {
  const request = vi.spyOn(globalThis, 'fetch')
  open('/dashboard?from=broken', auth, '/samples/export')
  expect(screen.getByText('My samples')).toBeVisible()
  expect(screen.getByRole('alert')).toHaveTextContent('Check the dashboard filters and collection dates.')
  expect(screen.getByRole('form', { name: 'Dashboard Filters' })).toBeVisible()
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Export sample records' })).not.toBeInTheDocument()
  expect(request).not.toHaveBeenCalled()
})

it('shows separable HTTP errors and retries a failing aggregate without losing navigation state', async () => {
  const request = vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json({}, { status: 503 }))
    .mockResolvedValueOnce(Response.json(fixture))
    .mockResolvedValueOnce(weatherUnavailable())
  open('/dashboard?sub_type=Rice')
  const message = await screen.findByRole('alert')
  expect(message).toHaveTextContent('Could not load the dashboard.')
  expect(request).toHaveBeenCalledOnce()
  expect(screen.queryByRole('link', { name: 'Export sample records' })).not.toBeInTheDocument()
  await userEvent.click(within(message).getByRole('button', { name: 'Retry' }))
  expect(await screen.findByRole('heading', { name: 'Province ranking' })).toBeVisible()
  expect(request).toHaveBeenNthCalledWith(2, '/api/v1/dashboard?sub_type=Rice', expect.any(Object))
})

it('shows a denied state for HTTP 403 and offers reauthentication for 401', async () => {
  const mock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({}, { status: 403 }))
  const denied = open()
  expect(await screen.findByRole('alert')).toHaveTextContent('You do not have permission to view this dashboard.')
  expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument()
  denied.unmount()

  mock.mockResolvedValueOnce(Response.json({}, { status: 401 }))
  const forgetSession = vi.fn()
  const expired = open('/dashboard', { ...auth, forgetSession })
  const message = await screen.findByRole('alert')
  expect(message).toHaveTextContent('Your session has expired. Sign in again.')
  await userEvent.click(within(message).getByRole('button', { name: 'Sign in' }))
  expect(forgetSession).toHaveBeenCalledOnce()
  expect(expired.signIn).toHaveBeenCalledOnce()
})

it('does not reuse an in-flight dashboard across users', async () => {
  const signals: AbortSignal[] = []
  const request = vi.spyOn(globalThis, 'fetch').mockImplementation(async (path, init) => {
    if (new Headers(init?.headers).get('Authorization') === 'Bearer user-a') {
      if (init?.signal) signals.push(init.signal)
      return new Promise(() => {})
    }
    return String(path).includes('/weather') ? weatherUnavailable() : Response.json(fixture)
  })
  const view = open()
  await vi.waitFor(() => expect(request).toHaveBeenCalledOnce())
  const b = sessionWith([viewPermission], { user: { ...auth.session?.user, id: 8 }, accessToken: 'user-b' })
  view.rerender(tree('/dashboard', { ...auth, session: b }, view.signIn))
  expect(await screen.findByRole('heading', { name: 'Province ranking' })).toBeVisible()
  expect(signals[0]?.aborted).toBe(true)
})

it('shows an unavailable top commodity when an aggregate has no commodity breakdown', async () => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (path) => {
    if (String(path).includes('/weather')) return weatherUnavailable()
    return Response.json({ ...fixture, sections: { ...fixture.sections, commodities: { distribution: [] } } })
  })
  open()
  const kpis = within(await screen.findByRole('region', { name: 'KPI Summary' }))
  expect(kpis.getByText('Top commodity').nextElementSibling).toHaveTextContent('—')
})

it.each([
  [401, 'Your session has expired. Sign in again.'],
  [403, 'You do not have permission to view this dashboard.'],
  [503, 'Could not load the dashboard.'],
])('handles cached analytics after scoped revalidation returns %i', async (status, message) => {
  let denied = false
  const now = Date.now()
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (path) => {
    if (String(path).includes('/weather')) return weatherUnavailable()
    if (denied) return Response.json({}, { status })
    return Response.json(fixture)
  })
  const user = userEvent.setup()
  open()
  await screen.findByRole('heading', { name: 'Public Health Summary' })
  await user.selectOptions(screen.getByRole('combobox', { name: 'Region' }), 'Northern')
  await user.click(screen.getByRole('button', { name: 'Apply filters' }))
  await screen.findByRole('heading', { name: 'Public Health Summary' })
  vi.spyOn(Date, 'now').mockReturnValue(now + 60_000)
  denied = true
  await user.click(screen.getByRole('link', { name: 'Clear filters' }))
  expect(await screen.findByRole('alert')).toHaveTextContent(message)
  if (status === 503) {
    expect(screen.getByRole('heading', { name: 'Public Health Summary' })).toBeVisible()
    expect(screen.getByRole('option', { name: 'Central' })).toBeInTheDocument()
  } else {
    expect(screen.queryByRole('heading', { name: 'Public Health Summary' })).not.toBeInTheDocument()
    expect(screen.queryByRole('option', { name: 'Central' })).not.toBeInTheDocument()
  }
})
