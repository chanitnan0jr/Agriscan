import { Suspense } from 'react'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation, useSearchParams } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import { AuthContext, type AuthContextValue } from '../auth/auth'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import { LocaleContext } from '../../shared/i18n/locale'
import DashboardPage from './DashboardPage'
import fixture from './__fixtures__/response.json'

vi.mock('./RegionalRiskMap', () => ({ default: () => null }))
vi.mock('./DashboardAnalytics', () => ({ DashboardAnalytics: () => <h2>Analytics &amp; Trends</h2> }))

const viewPermission = { action: 'dashboard:view_internal', data_scope: 'own_samples' }
const auth: AuthContextValue = {
  session: {
    user: { id: 7, email: 'dev@example.invalid', name: 'Researcher', role: 'researcher', must_change_password: false },
    accessToken: 'user-a', expiresIn: 600, permissions: [viewPermission],
  },
  initializing: false, restoreFailed: false, restoreSession: vi.fn(), login: vi.fn(), logout: vi.fn(), can: () => false, forgetSession: vi.fn(), replaceSession: () => undefined, renameUser: () => undefined,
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
  await screen.findByRole('heading', { name: 'Regional Risk Ranking' })
  await screen.findByText('Weather data is unavailable.', undefined, { timeout: 4500 })
  expect(screen.getByText('Reporting scope').nextElementSibling).toHaveTextContent('Regional/National')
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
  expect(screen.getByTestId('route')).toBeEmptyDOMElement()
  await user.click(screen.getByLabelText('Filter by Region'))
  await user.click(screen.getByRole('checkbox', { name: 'Northern' }))
  expect(screen.getByTestId('route')).toHaveTextContent('?region=Northern')
  expect(screen.queryByRole('button', { name: 'Apply filters' })).not.toBeInTheDocument()
  expect(screen.getByRole('status')).toHaveTextContent('Loading')
  expect(screen.getAllByRole('status')).toHaveLength(1)
  const kept = screen.getByRole('heading', { name: 'Regional Risk Ranking' })
  expect(kept).toBeVisible()
  expect(kept.closest('.db-content')).toHaveAttribute('inert')
  expect(kept.closest('.db-content')).toHaveAttribute('aria-busy', 'true')
  expect(screen.getByRole('checkbox', { name: 'Central', hidden: true })).toBeInTheDocument()
  const oldExport = screen.getByRole('link', { name: 'Export sample records' })
  expect(kept.closest('.db-content')).toContainElement(oldExport)
  expect(oldExport).not.toHaveAttribute('href', expect.stringContaining('region'))
  expect(screen.getByRole('contentinfo')).not.toHaveTextContent('4 samples in view')
  await vi.waitFor(() => expect(finish).toBeDefined())
  await act(async () => finish?.(Response.json(changed)))
  expect(await screen.findByText('No samples match these filters.')).toBeVisible()
  expect(screen.getByRole('checkbox', { name: 'Northern', hidden: true })).toBeChecked()
  expect(screen.getByRole('checkbox', { name: 'Central', hidden: true })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Export sample records' })).toHaveAttribute('href', '/samples/export?region=Northern')
  expect(screen.getByRole('region', { name: 'KPI Summary' })).toBeVisible()
  await screen.findByText('Weather data is unavailable.', undefined, { timeout: 4500 })
  expect(request.mock.calls.filter(([path]) => String(path).includes('?')).map(([path]) => path)).toEqual([
    '/api/v1/dashboard?region=Northern', '/api/v1/dashboard/weather?region=Northern',
  ])
  await user.click(screen.getByRole('link', { name: 'Clear filters' }))
  expect(screen.getByTestId('route')).toBeEmptyDOMElement()
  expect(await screen.findByRole('heading', { name: 'Regional Risk Ranking' })).toBeVisible()
})

it('keeps filters available for an invalid URL without requesting private data', () => {
  const request = vi.spyOn(globalThis, 'fetch')
  open('/dashboard?from=broken', auth, '/samples/export')
  expect(screen.getByRole('alert')).toHaveTextContent('Check the dashboard filters and collection dates.')
  expect(screen.getByRole('form', { name: 'Dashboard Filters' })).toBeVisible()
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Export sample records' })).not.toBeInTheDocument()
  expect(screen.getAllByText(/samples in view/)).toHaveLength(1)
  expect(screen.getByText(/samples in view/)).toHaveTextContent(/· 0 samples in view$/)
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
  expect(await screen.findByRole('heading', { name: 'Regional Risk Ranking' })).toBeVisible()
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
  expect(await screen.findByRole('heading', { name: 'Regional Risk Ranking' })).toBeVisible()
  expect(signals[0]?.aborted).toBe(true)
})

function serve(commodities: { commodity: string; sample_count: number; positive_count: number; positive_pct: number }[]) {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (path) => {
    if (String(path).includes('/weather')) return weatherUnavailable()
    return Response.json({ ...fixture, sections: { ...fixture.sections, commodities: { distribution: commodities } } })
  })
}

it.each([
  ['has no commodity breakdown', []],
  ['only has groups under 5 samples', [{ commodity: 'Rice', sample_count: 4, positive_count: 4, positive_pct: 100 }]],
])('shows a dash and "Not enough samples" when the aggregate %s', async (_name, commodities) => {
  serve(commodities)
  open()
  const kpis = within(await screen.findByRole('region', { name: 'KPI Summary' }))
  expect(kpis.getByText('Highest-risk commodity').nextElementSibling).toHaveTextContent('—')
  expect(kpis.getByText('Not enough samples')).toBeVisible()
  expect(kpis.queryByText('Top commodity')).not.toBeInTheDocument()
})

it('shows the highest-risk commodity among groups of at least 5 samples with its rate and size', async () => {
  serve([
    { commodity: 'Tiny', sample_count: 4, positive_count: 4, positive_pct: 100 },
    { commodity: 'Rice', sample_count: 25, positive_count: 7, positive_pct: 28 },
    { commodity: 'Maize', sample_count: 40, positive_count: 8, positive_pct: 20 },
  ])
  open()
  const kpis = within(await screen.findByRole('region', { name: 'KPI Summary' }))
  const tile = kpis.getByText('Highest-risk commodity').closest('.db-kpi') as HTMLElement
  expect(tile).toHaveTextContent('Rice')
  expect(within(tile).getByText('28% of 25 samples')).toBeVisible()
})

it('ticks several regions into repeated URL params and requests them as repeated params', async () => {
  const request = vi.spyOn(globalThis, 'fetch').mockImplementation(async (path) => {
    if (String(path).includes('/weather')) return weatherUnavailable()
    return Response.json(fixture)
  })
  const user = userEvent.setup()
  open('/dashboard?region=Central&province=Nan', auth, '/samples/export')
  await screen.findByRole('heading', { name: 'Regional Risk Ranking' })
  await user.click(screen.getByLabelText('Filter by Region: Central'))
  await user.click(screen.getByRole('checkbox', { name: 'Northern' }))
  expect(screen.getByTestId('route')).toHaveTextContent('?region=Central&region=Northern&province=Nan')
  expect(screen.getByLabelText('Filter by Region 2: Central, Northern')).toHaveTextContent('Region 2')
  expect(screen.getByLabelText('Filter by Region 2: Central, Northern')).toHaveAccessibleName('Filter by Region 2: Central, Northern')
  await vi.waitFor(() => expect(request).toHaveBeenCalledWith('/api/v1/dashboard?region=Central&region=Northern&province=Nan', expect.any(Object)))
  await user.click(await screen.findByRole('button', { name: 'Remove Nan' }))
  expect(screen.getByTestId('route')).toHaveTextContent(/^\?region=Central&region=Northern$/)
})

it('shows when the data was last updated as dd/mm/yyyy HH:mm in Bangkok time', async () => {
  vi.spyOn(Date, 'now').mockReturnValue(Date.UTC(2026, 11, 19, 3, 4))
  serve([])
  open()
  await screen.findByRole('heading', { name: 'Regional Risk Ranking' })
  expect(screen.getByRole('contentinfo')).toHaveTextContent('AgriScan Pro mycotoxin surveillance dashboard · 4 samples in view · Last updated 19/12/2026 10:04')
  expect(screen.queryByText(/from API/)).not.toBeInTheDocument()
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
  await screen.findByRole('heading', { name: 'Public Health Risk Summary' })
  await user.click(screen.getByLabelText('Filter by Region'))
  await user.click(screen.getByRole('checkbox', { name: 'Northern' }))
  await screen.findByRole('heading', { name: 'Public Health Risk Summary' })
  vi.spyOn(Date, 'now').mockReturnValue(now + 60_000)
  denied = true
  await user.click(screen.getByRole('link', { name: 'Clear filters' }))
  expect(await screen.findByRole('alert')).toHaveTextContent(message)
  if (status === 503) {
    expect(screen.getByRole('heading', { name: 'Public Health Risk Summary' })).toBeVisible()
    expect(screen.getByRole('checkbox', { name: 'Central', hidden: true })).toBeInTheDocument()
  } else {
    expect(screen.queryByRole('heading', { name: 'Public Health Risk Summary' })).not.toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: 'Central', hidden: true })).not.toBeInTheDocument()
  }
})

it('renders the page in legacy order with no heading strip, one footer line, own-scope wording and Thai copy', async () => {
  serve([{ commodity: 'Rice', sample_count: 25, positive_count: 7, positive_pct: 28 }])
  render(<MemoryRouter><LocaleContext value={{ locale: 'th', setLocale: () => undefined }}><AuthContext value={auth}>
    <DashboardPage onOpenSignIn={vi.fn()} sampleExportPath={undefined} />
  </AuthContext></LocaleContext></MemoryRouter>)
  const summary = await screen.findByRole('region', { name: 'สรุปความเสี่ยงด้านสาธารณสุข' })
  const kpis = screen.getByRole('region', { name: 'สรุปตัวชี้วัด' })
  const filters = screen.getByRole('form', { name: 'ตัวกรองแดชบอร์ด' })
  expect(filters.compareDocumentPosition(summary) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(summary.compareDocumentPosition(kpis) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(screen.getByRole('heading', { level: 1, name: 'แดชบอร์ดเฝ้าระวัง' })).toHaveClass('sr-only')
  expect(document.title).toBe('แดชบอร์ดเฝ้าระวัง | AgriScan Pro')
  expect(within(kpis).getByText('ขอบเขตรายงาน').nextElementSibling).toHaveTextContent('ตัวอย่างของฉัน')
  for (const label of ['ตัวอย่างทั้งหมด', 'ตัวอย่างที่ตรวจพบ', 'อัตราการตรวจพบ', 'จังหวัดที่ครอบคลุม', 'สินค้าเสี่ยงสูงสุด', 'ชนิดสารที่ตรวจพบ']) {
    expect(within(kpis).getByText(label)).toBeVisible()
  }
  expect(within(kpis).getByText('Rice')).toBeVisible()
  expect(within(kpis).getByText('28% จาก 25 ตัวอย่าง')).toBeVisible()
  const footer = screen.getAllByText(/อัปเดตล่าสุด/)
  expect(footer).toHaveLength(1)
  expect(footer[0]).toHaveTextContent(/AgriScan Pro · 4 ตัวอย่างในมุมมอง · อัปเดตล่าสุด \d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/)
  expect(footer[0]?.tagName).toBe('FOOTER')
})

function deferredDashboard(options: { initial?: unknown; onQuery?: (query: string, signal: AbortSignal | null | undefined) => Promise<Response> }) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (path, init) => {
    const url = String(path)
    if (url.includes('/weather')) return weatherUnavailable()
    const query = url.split('?')[1] ?? ''
    if (!query) return Response.json(options.initial ?? fixture)
    return options.onQuery?.(query, init?.signal) ?? Response.json(fixture)
  })
}

it('keeps the same old content DOM in place, inert and busy, with one loading message and no old footer total until new data arrives', async () => {
  let finish: ((value: Response) => void) | undefined
  deferredDashboard({
    onQuery: () => new Promise<Response>((resolve) => { finish = resolve }),
  })
  const user = userEvent.setup()
  open('/dashboard', auth, '/samples/export')
  const firstStatus = screen.getByRole('status')
  expect(firstStatus).toHaveTextContent('Loading…')
  expect(screen.getByRole('contentinfo')).toHaveTextContent(/· 0 samples in view$/)
  expect(screen.getByRole('contentinfo')).not.toHaveTextContent('—')
  expect(firstStatus.closest('.db-loading-float')).toBeNull()

  await screen.findByRole('heading', { name: 'Analytics & Trends' })
  await screen.findByText('Weather data is unavailable.', undefined, { timeout: 4500 })
  const beforeKpi = screen.getByText('Total samples').nextElementSibling
  const beforeHeading = screen.getByRole('heading', { name: 'Regional Risk Ranking' })
  const beforeBox = beforeHeading.closest('.db-content')
  if (!(beforeBox instanceof HTMLElement)) throw new Error('Expected content container')
  expect(beforeBox).toHaveAttribute('aria-busy', 'false')
  expect(beforeBox).not.toHaveAttribute('inert')
  expect(screen.getByRole('contentinfo')).toHaveTextContent(/· 4 samples in view/)

  await user.click(screen.getByLabelText('Filter by Region'))
  await user.click(screen.getByRole('checkbox', { name: 'Northern' }))

  expect(screen.getByTestId('route')).toHaveTextContent('?region=Northern')
  expect(screen.getByRole('heading', { name: 'Regional Risk Ranking' })).toBe(beforeHeading)
  expect(screen.getByRole('heading', { name: 'Analytics & Trends' })).toBeInTheDocument()
  expect(screen.getByText('Total samples').nextElementSibling).toBe(beforeKpi)
  expect(beforeKpi).toHaveTextContent('4')
  expect(beforeBox).toHaveAttribute('inert')
  expect(beforeBox).toHaveAttribute('aria-busy', 'true')
  expect(beforeHeading).toBeVisible()
  const status = screen.getByRole('status')
  expect(screen.getAllByRole('status')).toHaveLength(1)
  expect(status).toHaveTextContent('Loading…')
  expect(status.closest('.db-loading-float')).not.toBeNull()
  expect(screen.getByRole('form', { name: 'Dashboard Filters' }).closest('[inert]')).toBeNull()
  expect(screen.getByLabelText('Filter by Region: Northern')).toBeEnabled()
  expect(screen.getByRole('contentinfo')).not.toHaveTextContent('4 samples in view')
  expect(screen.getByRole('contentinfo')).toHaveTextContent(/· — samples in view/)
  expect(screen.getByRole('contentinfo')).not.toHaveTextContent('Last updated')

  const next = {
    ...fixture,
    sections: { ...fixture.sections, kpis: { ...fixture.sections.kpis, total_samples: 9, positive_samples: 3, positive_pct: 33.3 } },
  }
  await act(async () => { finish?.(Response.json(next)) })

  await waitFor(() => expect(beforeBox).toHaveAttribute('aria-busy', 'false'))
  expect(beforeBox).not.toHaveAttribute('inert')
  expect(screen.getByRole('heading', { name: 'Regional Risk Ranking' })).toBe(beforeHeading)
  expect(screen.getByText('Total samples').nextElementSibling).toHaveTextContent('9')
  expect(screen.getByRole('contentinfo')).toHaveTextContent(/· 9 samples in view/)
  await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument())
})

it('shows kept content unchanged while the router navigation is still on its way, then keeps it inert until data arrives', async () => {
  let slow: Promise<void> | undefined
  function SlowRoute() {
    const [params] = useSearchParams()
    if (slow) throw slow
    return <span data-testid="slow-address">{params.toString()}</span>
  }

  const replies: ((value: Response) => void)[] = []
  deferredDashboard({
    onQuery: () => new Promise<Response>((resolve) => { replies.push(resolve) }),
  })
  const user = userEvent.setup()
  render(
    <MemoryRouter initialEntries={['/dashboard']}>
      <LocaleContext value={{ locale: 'en', setLocale: () => undefined }}>
        <AuthContext value={auth}>
          <Suspense fallback={<output>Route pending</output>}>
            <SlowRoute />
            <DashboardPage onOpenSignIn={vi.fn()} sampleExportPath={undefined} />
          </Suspense>
        </AuthContext>
      </LocaleContext>
    </MemoryRouter>,
  )
  await screen.findByRole('heading', { name: 'Regional Risk Ranking' })
  await screen.findByText('Weather data is unavailable.', undefined, { timeout: 4500 })
  const originalHeading = screen.getByRole('heading', { name: 'Regional Risk Ranking' })
  const box = originalHeading.closest('.db-content')
  if (!(box instanceof HTMLElement)) throw new Error('Expected content container')
  expect(box).toHaveAttribute('aria-busy', 'false')

  let arrive: () => void = () => undefined
  slow = new Promise<void>((resolve) => { arrive = resolve })
  await user.click(screen.getByLabelText('Filter by Region'))
  await user.click(screen.getByRole('checkbox', { name: 'Northern' }))

  // The navigation is still suspended: the address and the page still show the old filter, untouched.
  expect(screen.getByTestId('slow-address')).toBeEmptyDOMElement()
  expect(originalHeading).toBeVisible()
  expect(box).not.toHaveAttribute('inert')

  await act(async () => { slow = undefined; arrive() })
  await waitFor(() => expect(screen.getByTestId('slow-address')).toHaveTextContent('region=Northern'))
  expect(screen.getByRole('heading', { name: 'Regional Risk Ranking' })).toBe(originalHeading)
  expect(box).toHaveAttribute('inert')
  expect(box).toHaveAttribute('aria-busy', 'true')
  expect(screen.getAllByRole('status')).toHaveLength(1)

  await act(async () => { replies[0]?.(Response.json(fixture)) })
  await waitFor(() => expect(box).toHaveAttribute('aria-busy', 'false'))
  expect(box).not.toHaveAttribute('inert')
  expect(screen.getByRole('heading', { name: 'Regional Risk Ranking' })).toBe(originalHeading)
})

it.each([
  { status: 503, message: 'Could not load the dashboard.' },
  { status: 401, message: 'Your session has expired. Sign in again.' },
  { status: 403, message: 'You do not have permission to view this dashboard.' },
  { status: 0, message: 'Could not load the dashboard.' },
])('replaces kept old content with the error state when a filter change fails with $status', async ({ status, message }) => {
  let fail: (() => void) | undefined
  deferredDashboard({
    onQuery: () => new Promise<Response>((resolve, reject) => {
      fail = () => {
        if (status === 0) reject(new TypeError('Failed to fetch'))
        else resolve(Response.json({}, { status }))
      }
    }),
  })
  const user = userEvent.setup()
  open('/dashboard', auth, '/samples/export')
  await screen.findByRole('heading', { name: 'Regional Risk Ranking' })
  await screen.findByText('Weather data is unavailable.', undefined, { timeout: 4500 })

  await user.click(screen.getByLabelText('Filter by Region'))
  await user.click(screen.getByRole('checkbox', { name: 'Northern' }))
  const box = screen.getByRole('heading', { name: 'Regional Risk Ranking' }).closest('.db-content')
  expect(box).toHaveAttribute('inert')
  expect(box).toHaveAttribute('aria-busy', 'true')
  expect(screen.getByRole('status')).toHaveTextContent('Loading…')

  await act(async () => { fail?.() })

  expect(await screen.findByRole('alert')).toHaveTextContent(message)
  expect(screen.queryByRole('heading', { name: 'Regional Risk Ranking' })).not.toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Export sample records' })).not.toBeInTheDocument()
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  expect(screen.getByRole('contentinfo')).toHaveTextContent(/· 0 samples in view$/)
  expect(screen.getByRole('contentinfo')).not.toHaveTextContent('4 samples in view')
})

it('updates only the single loading message language during a placeholder load and keeps the old numbers busy', async () => {
  let finish: ((value: Response) => void) | undefined
  deferredDashboard({
    onQuery: () => new Promise<Response>((resolve) => { finish = resolve }),
  })
  const user = userEvent.setup()
  function Host({ locale }: { locale: 'en' | 'th' }) {
    return <MemoryRouter initialEntries={['/dashboard']}>
      <LocaleContext value={{ locale, setLocale: () => undefined }}><AuthContext value={auth}>
        <DashboardPage onOpenSignIn={vi.fn()} sampleExportPath={undefined} />
      </AuthContext></LocaleContext>
    </MemoryRouter>
  }
  const view = render(<Host locale="en" />)
  await screen.findByRole('heading', { name: 'Regional Risk Ranking' })
  await screen.findByText('Weather data is unavailable.', undefined, { timeout: 4500 })

  await user.click(screen.getByLabelText('Filter by Region'))
  await user.click(screen.getByRole('checkbox', { name: 'Northern' }))
  const box = screen.getByRole('heading', { name: 'Regional Risk Ranking' }).closest('.db-content')
  expect(screen.getByRole('status')).toHaveTextContent('Loading…')

  if (!(box instanceof HTMLElement)) throw new Error('Expected content container')
  view.rerender(<Host locale="th" />)
  expect(screen.getAllByRole('status')).toHaveLength(1)
  expect(screen.getByRole('status')).toHaveTextContent('กำลังโหลด…')
  expect(box).toHaveAttribute('inert')
  expect(box).toHaveAttribute('aria-busy', 'true')
  expect(within(box).getByText('ตัวอย่างทั้งหมด').nextElementSibling).toHaveTextContent('4')
  expect(screen.getByRole('contentinfo')).toHaveTextContent('— ตัวอย่างในมุมมอง')

  const next = {
    ...fixture,
    sections: { ...fixture.sections, kpis: { ...fixture.sections.kpis, total_samples: 6, positive_samples: 1, positive_pct: 16.7 } },
  }
  await act(async () => { finish?.(Response.json(next)) })
  await waitFor(() => expect(box).toHaveAttribute('aria-busy', 'false'))
  expect(box).not.toHaveAttribute('inert')
  expect(screen.getByRole('contentinfo')).toHaveTextContent('6 ตัวอย่างในมุมมอง')
})

it('requests each quarter arrow step on the dashboard and aborts the request the next step replaces', async () => {
  const signals: AbortSignal[] = []
  const requests: string[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (path, init) => {
    const url = String(path)
    if (url.includes('/weather')) return weatherUnavailable()
    if (!url.includes('?')) {
      return Response.json({
        ...fixture,
        sections: {
          ...fixture.sections,
          filter_options: { ...fixture.sections.filter_options, date_range: { from: '2025-10-01', to: '2026-05-31' } },
        },
      })
    }
    requests.push(url)
    if (init?.signal) signals.push(init.signal)
    return new Promise<Response>(() => {})
  })
  const user = userEvent.setup()
  open()
  await screen.findByRole('heading', { name: 'Public Health Risk Summary' })

  const trigger = screen.getByLabelText('Filter by Quarter')
  await user.click(trigger)
  const group = within(screen.getByRole('group', { name: 'Quarter' }))
  act(() => group.getByRole('radio', { name: 'All' }).focus())

  await user.keyboard('{ArrowDown}')
  expect(trigger.closest('details')).toHaveAttribute('open')
  expect(group.getByRole('radio', { name: '2026 Q1' })).toBeChecked()
  await vi.waitFor(() => expect(requests).toEqual(['/api/v1/dashboard?from=2026-01-01&to=2026-03-31']))

  await user.keyboard('{ArrowDown}')
  expect(trigger.closest('details')).toHaveAttribute('open')
  expect(group.getByRole('radio', { name: '2026 Q2' })).toBeChecked()
  expect(group.getByRole('radio', { name: '2026 Q2' })).toHaveFocus()
  await vi.waitFor(() => expect(requests).toEqual([
    '/api/v1/dashboard?from=2026-01-01&to=2026-03-31',
    '/api/v1/dashboard?from=2026-04-01&to=2026-06-30',
  ]))
  expect(signals[0]?.aborted).toBe(true)
  expect(signals[1]?.aborted).toBe(false)
})
