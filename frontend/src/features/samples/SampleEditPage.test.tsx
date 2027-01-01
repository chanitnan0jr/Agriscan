import { onlineManager, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, MemoryRouter, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createQueryClient } from '../../shared/api/queryClient'
import { LocaleContext, type Locale } from '../../shared/i18n/locale'
import SampleEditPage from './SampleEditPage'
import { SampleNotice } from './SampleNotice'
import { listSamples } from './samplesApi'

const detail = {
  sample_id: 'A/B', sub_type: 'Rice', province: 'Bangkok', region: 'Central', district: '', food_feed_type: 'food',
  collection_date: '2026-03-04', status: 'completed', tested_toxin_count: 1, positive_toxin_count: 1, received_at: '2026-05-01T00:00:00Z',
  screening_result: 'positive', additional_info: null, purpose: null, sample_type: null, processing_type: null, collected_by: null,
  recorded_by_id: 7, recorded_by_name: 'Researcher A', updated_at: '2026-05-02T00:00:00.123456Z',
  process_logs: [{ state: 'registered', test_id: '', notes: '', conducted_by: 'Dr A', performed_by: '', created_at: '2026-05-01T03:00:00Z' }],
  mycotoxin_results: [{ toxin_code: 'AFB1', label: 'Aflatoxin B1', value: '0.00001', is_below_lod: false, unit: 'ug_kg', updated_at: '2026-05-02T00:00:00Z' }],
}
const detailPath = '/api/v1/sample-details?sample_id=A%2FB'
const patchPath = '/api/v1/samples/A%2FB'

function Landing() {
  const { pathname, search } = useLocation()
  return <><p>{pathname + search}</p><SampleNotice /></>
}

function EditHash() {
  return <p>{useLocation().hash}</p>
}

function Jump() {
  const navigate = useNavigate()
  return <><Link to="/samples/edit?sample_id=C">Edit C</Link><button type="button" onClick={() => { void navigate(-1) }}>Back</button></>
}

function open(url: string, { scope = 'own_samples', userId = 7, signInAgain = vi.fn(), locale = 'en' }: {
  scope?: string; userId?: number; signInAgain?: () => void; locale?: Locale
} = {}) {
  const client = createQueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <MemoryRouter initialEntries={[url]}>
      <LocaleContext value={{ locale, setLocale: () => undefined }}>
        <QueryClientProvider client={client}>
          <Routes>
            <Route element={<Outlet context={{ token: 'access', scope, signInAgain, userId }} />}>
              <Route path="/samples/edit" element={<><EditHash /><Jump /><Link to="/guide">Guide</Link><SampleEditPage /></>} />
            </Route>
            <Route path="/samples/detail" element={<Landing />} />
            <Route path="/guide" element={<p>guide</p>} />
          </Routes>
        </QueryClientProvider>
      </LocaleContext>
    </MemoryRouter>,
  )
  return { signInAgain, client }
}

const provinces = [
  { province: 'Bangkok', province_th: 'กรุงเทพมหานคร', region: 'Central', districts: ['Chatuchak', 'Dusit'] },
  { province: 'Nonthaburi', province_th: 'นนทบุรี', region: 'Central', districts: [] },
  { province: 'Chiang Mai', province_th: 'เชียงใหม่', region: 'Northern', districts: ['Mueang Chiang Mai'] },
]
const filterOptions = { locations: [], sub_types: [], toxins: [{ code: 'AFB1', label: 'Aflatoxin B1' }], provinces }
type Handlers = { get?: () => Response | Promise<Response>; patch?: () => Response | Promise<Response>; options?: () => Response }
function mockApi({ get = () => Response.json(detail), patch = () => Response.json(detail), options = () => Response.json(filterOptions) }: Handlers = {}) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (path, init) => {
    if (path === '/api/v1/sample-filter-options') return options()
    if (path === detailPath) return get()
    expect(path).toBe(patchPath)
    expect(init?.method).toBe('PATCH')
    return patch()
  })
}

// jsdom has no scrollIntoView.
beforeEach(() => { Element.prototype.scrollIntoView = () => undefined })
afterEach(() => {
  onlineManager.setOnline(true)
  vi.restoreAllMocks()
})

it('asks for a sample id when none is given', () => {
  const request = mockApi()
  open('/samples/edit')
  expect(screen.getByRole('alert')).toHaveTextContent('Enter one sample ID.')
  expect(request).not.toHaveBeenCalled()
})

it('loads the sample, saves only the changed field with updated_at, and returns to the detail page with the criteria', async () => {
  const user = userEvent.setup()
  const request = mockApi({ patch: () => Response.json({ ...detail, province: 'Chiang Mai', region: 'Northern', updated_at: '2026-05-03T00:00:00Z' }) })
  open('/samples/edit?sample_id=A%2FB&province=Bangkok&page=2')
  expect(screen.getByText('Loading sample…')).toBeVisible()
  expect(await screen.findByLabelText('Aflatoxin B1 (AFB1)')).toHaveValue('0.00001')
  expect(screen.getByRole('heading', { level: 1, name: 'Edit sample' })).toBeVisible()
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled()
  await user.selectOptions(screen.getByLabelText(/^Province/), 'Chiang Mai')
  expect(screen.getByText('Region: Northern')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Save changes' }))
  expect(await screen.findByText('/samples/detail?sample_id=A%2FB&province=Bangkok&page=2')).toBeVisible()
  expect(screen.getByRole('status')).toHaveTextContent('Sample A/B was saved.')
  const [, init] = request.mock.calls.at(-1) ?? []
  expect(init?.body).toBe('{"updated_at":"2026-05-02T00:00:00.123456Z","region":"Northern","province":"Chiang Mai"}')
})

it('refuses a researcher editing someone else’s sample but lets an administrator edit it', async () => {
  mockApi({ get: () => Response.json({ ...detail, recorded_by_id: 99 }) })
  open('/samples/edit?sample_id=A%2FB', { scope: 'own_samples', userId: 7 })
  expect(await screen.findByRole('alert')).toHaveTextContent('You can only edit samples that you recorded.')
  expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument()
})

it('lets an administrator edit any sample', async () => {
  mockApi({ get: () => Response.json({ ...detail, recorded_by_id: 99 }) })
  open('/samples/edit?sample_id=A%2FB', { scope: 'lab_all_samples', userId: 1 })
  expect(await screen.findByRole('button', { name: 'Save changes' })).toBeVisible()
})

it('keeps the typed input on a 409, then reloads the latest version on request', async () => {
  const user = userEvent.setup()
  let latest = detail
  const request = mockApi({
    get: () => Response.json(latest),
    patch: () => Response.json({ code: 'VERSION_CONFLICT', detail: 'changed' }, { status: 409 }),
  })
  open('/samples/edit?sample_id=A%2FB')
  await user.selectOptions(await screen.findByLabelText(/^Province/), 'Nonthaburi')
  await user.click(screen.getByRole('button', { name: 'Save changes' }))
  const alert = await screen.findByRole('alert')
  expect(within(alert).getByText('Someone else saved this sample first')).toBeVisible()
  expect(screen.getByLabelText(/^Province/)).toHaveValue('Nonthaburi')

  latest = { ...detail, region: 'East', updated_at: '2026-05-04T00:00:00Z' }
  await user.click(within(alert).getByRole('button', { name: 'Reload latest' }))
  expect(await screen.findByText('Region: East')).toBeVisible()
  expect(screen.getByLabelText(/^Province/)).toHaveValue('Bangkok')
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(request.mock.calls.filter(([path]) => path === detailPath)).toHaveLength(2)
})

it('keeps the input and says the latest version could not be loaded when reloading fails with 500', async () => {
  const user = userEvent.setup()
  let fail = false
  mockApi({
    get: () => (fail ? Response.json({}, { status: 500 }) : Response.json(detail)),
    patch: () => Response.json({ code: 'VERSION_CONFLICT' }, { status: 409 }),
  })
  open('/samples/edit?sample_id=A%2FB')
  await user.type(await screen.findByLabelText('Collected by'), 'Somchai')
  await user.click(screen.getByRole('button', { name: 'Save changes' }))
  const reload = await screen.findByRole('button', { name: 'Reload latest' })
  fail = true
  await user.click(reload)
  const alert = await screen.findByRole('alert')
  expect(alert).toHaveTextContent('Could not load the latest version. Try again.')
  expect(alert).not.toHaveTextContent('Could not save the sample. Try again.')
  expect(within(alert).getByRole('button', { name: 'Reload latest' })).toBeVisible()
  expect(screen.getByLabelText('Collected by')).toHaveValue('Somchai')
})

it.each([
  [401, 'UNAUTHENTICATED', 'Your session has expired. Sign in again to continue.'],
  [403, 'INSUFFICIENT_PERMISSION', 'You do not have permission to save this sample.'],
  [404, 'RESOURCE_NOT_FOUND', 'This sample no longer exists.'],
] as const)('says why reloading the latest version failed on HTTP %i and keeps what was typed', async (status, code, message) => {
  const user = userEvent.setup()
  let fail = false
  const signInAgain = vi.fn()
  mockApi({
    get: () => (fail ? Response.json({ code }, { status }) : Response.json(detail)),
    patch: () => Response.json({ code: 'VERSION_CONFLICT' }, { status: 409 }),
  })
  open('/samples/edit?sample_id=A%2FB', { signInAgain })
  await user.type(await screen.findByLabelText('Collected by'), 'Somchai')
  await user.click(screen.getByRole('button', { name: 'Save changes' }))
  await screen.findByText('Someone else saved this sample first')
  fail = true
  await user.click(screen.getByRole('button', { name: 'Reload latest' }))

  const alert = await screen.findByRole('alert')
  expect(alert).toHaveTextContent(message)
  expect(alert).not.toHaveTextContent('Could not save the sample. Try again.')
  expect(alert).not.toHaveTextContent('Could not load the latest version. Try again.')
  expect(screen.getByLabelText('Collected by')).toHaveValue('Somchai')
  if (status === 401) {
    expect(within(alert).queryByRole('button', { name: 'Reload latest' })).not.toBeInTheDocument()
    await user.click(within(alert).getByRole('button', { name: 'Sign in' }))
    expect(signInAgain).toHaveBeenCalledOnce()
  } else {
    expect(within(alert).queryByRole('button')).not.toBeInTheDocument()
    expect(signInAgain).not.toHaveBeenCalled()
  }
})

it('keeps what was typed when a newer version arrives unasked after the access was refused', async () => {
  const user = userEvent.setup()
  let answer = () => Response.json(detail)
  mockApi({ get: () => answer(), patch: () => Response.json({ code: 'VERSION_CONFLICT' }, { status: 409 }) })
  const { client } = open('/samples/edit?sample_id=A%2FB')
  await user.type(await screen.findByLabelText('Collected by'), 'Somchai')
  await user.click(screen.getByRole('button', { name: 'Save changes' }))
  await screen.findByText('Someone else saved this sample first')
  answer = () => Response.json({ code: 'INSUFFICIENT_PERMISSION' }, { status: 403 })
  await user.click(screen.getByRole('button', { name: 'Reload latest' }))
  await waitFor(() => expect(client.getQueryState(['sample-detail', 'own_samples', 'A/B'])).toMatchObject({ status: 'error', data: undefined }))
  answer = () => Response.json({ ...detail, collected_by: 'Somebody else', updated_at: '2027-01-01T00:00:00Z' })
  await act(async () => { await client.refetchQueries({ queryKey: ['sample-detail'] }) })
  await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
  expect(screen.getByLabelText('Collected by')).toHaveValue('Somchai')
})

it('says why reloading failed in Thai and keeps Reload latest for a network failure', async () => {
  const user = userEvent.setup()
  let offline = false
  mockApi({
    get: () => (offline ? Promise.reject(new TypeError('Failed to fetch')) : Promise.resolve(Response.json(detail))),
    patch: () => Response.json({ code: 'VERSION_CONFLICT' }, { status: 409 }),
  })
  open('/samples/edit?sample_id=A%2FB', { locale: 'th' })
  await user.type(await screen.findByLabelText('ผู้เก็บตัวอย่าง'), 'สมชาย')
  await user.click(screen.getByRole('button', { name: 'บันทึกการเปลี่ยนแปลง' }))
  const reload = await screen.findByRole('button', { name: 'โหลดเวอร์ชันล่าสุด' })
  offline = true
  await user.click(reload)
  const alert = await screen.findByRole('alert')
  expect(alert).toHaveTextContent('โหลดเวอร์ชันล่าสุดไม่สำเร็จ ลองอีกครั้ง')
  expect(alert).not.toHaveTextContent('บันทึกตัวอย่างไม่สำเร็จ')
  expect(within(alert).getByRole('button', { name: 'โหลดเวอร์ชันล่าสุด' })).toBeVisible()
  expect(screen.getByLabelText('ผู้เก็บตัวอย่าง')).toHaveValue('สมชาย')
})

it('announces the same reload failure again on a second failed attempt', async () => {
  const user = userEvent.setup()
  let detailCalls = 0
  let releaseSecondReload: ((response: Response) => void) | undefined
  mockApi({
    get: () => {
      detailCalls += 1
      if (detailCalls === 1) return Response.json(detail)
      if (detailCalls === 2) return Response.json({}, { status: 500 })
      return new Promise<Response>((resolve) => { releaseSecondReload = resolve })
    },
    patch: () => Response.json({ code: 'VERSION_CONFLICT' }, { status: 409 }),
  })
  open('/samples/edit?sample_id=A%2FB')
  await user.type(await screen.findByLabelText('Collected by'), 'Somchai')
  await user.click(screen.getByRole('button', { name: 'Save changes' }))
  await user.click(await screen.findByRole('button', { name: 'Reload latest' }))
  const firstAlert = await screen.findByRole('alert')
  expect(firstAlert).toHaveTextContent('Could not load the latest version. Try again.')

  await user.click(within(firstAlert).getByRole('button', { name: 'Reload latest' }))
  expect(detailCalls).toBe(3)
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  await act(async () => { releaseSecondReload?.(Response.json({}, { status: 500 })) })

  const secondAlert = await screen.findByRole('alert')
  expect(secondAlert).toHaveTextContent('Could not load the latest version. Try again.')
  expect(secondAlert).not.toBe(firstAlert)
  expect(screen.getByLabelText('Collected by')).toHaveValue('Somchai')
})

it('replaces a failed reload message with the result of a later save', async () => {
  const user = userEvent.setup()
  let failReload = false
  let saveCalls = 0
  mockApi({
    get: () => (failReload ? Response.json({}, { status: 500 }) : Response.json(detail)),
    patch: () => {
      saveCalls += 1
      return saveCalls === 1
        ? Response.json({ code: 'VERSION_CONFLICT' }, { status: 409 })
        : Response.json({}, { status: 500 })
    },
  })
  open('/samples/edit?sample_id=A%2FB')
  await user.type(await screen.findByLabelText('Collected by'), 'Somchai')
  await user.click(screen.getByRole('button', { name: 'Save changes' }))
  await screen.findByText('Someone else saved this sample first')
  failReload = true
  await user.click(screen.getByRole('button', { name: 'Reload latest' }))
  expect(await screen.findByText('Could not load the latest version. Try again.')).toBeVisible()

  await user.click(screen.getByRole('button', { name: 'Save changes' }))
  expect(await screen.findByText('Could not save the sample. Try again.')).toBeVisible()
  expect(screen.queryByText('Could not load the latest version. Try again.')).not.toBeInTheDocument()
  expect(screen.getByLabelText('Collected by')).toHaveValue('Somchai')
})

it('takes a failed reload message away once a later save is sent, even before the save finishes', async () => {
  const user = userEvent.setup()
  let failReload = false
  let releaseSave: ((response: Response) => void) | undefined
  let saveCalls = 0
  mockApi({
    get: () => (failReload ? Response.json({}, { status: 500 }) : Response.json(detail)),
    patch: () => {
      saveCalls += 1
      if (saveCalls === 1) return Response.json({ code: 'VERSION_CONFLICT' }, { status: 409 })
      return new Promise<Response>((resolve) => { releaseSave = resolve })
    },
  })
  open('/samples/edit?sample_id=A%2FB')
  await user.type(await screen.findByLabelText('Collected by'), 'Somchai')
  await user.click(screen.getByRole('button', { name: 'Save changes' }))
  await screen.findByText('Someone else saved this sample first')
  failReload = true
  await user.click(screen.getByRole('button', { name: 'Reload latest' }))
  expect(await screen.findByText('Could not load the latest version. Try again.')).toBeVisible()

  await user.click(screen.getByRole('button', { name: 'Save changes' }))
  expect(screen.queryByText('Could not load the latest version. Try again.')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Saving…' })).toBeVisible()
  await act(async () => { releaseSave?.(Response.json({ ...detail, updated_at: '2026-05-05T00:00:00Z' })) })
  expect(await screen.findByText('Sample A/B was saved.')).toBeVisible()
})

it('clears a failed reload message when a later reload succeeds', async () => {
  const user = userEvent.setup()
  let failReload = false
  let latest = detail
  mockApi({
    get: () => (failReload ? Response.json({}, { status: 500 }) : Response.json(latest)),
    patch: () => Response.json({ code: 'VERSION_CONFLICT' }, { status: 409 }),
  })
  open('/samples/edit?sample_id=A%2FB')
  await user.type(await screen.findByLabelText('Collected by'), 'Somchai')
  await user.click(screen.getByRole('button', { name: 'Save changes' }))
  await screen.findByText('Someone else saved this sample first')
  failReload = true
  await user.click(screen.getByRole('button', { name: 'Reload latest' }))
  expect(await screen.findByText('Could not load the latest version. Try again.')).toBeVisible()
  expect(screen.getByLabelText('Collected by')).toHaveValue('Somchai')

  failReload = false
  latest = { ...detail, region: 'East', updated_at: '2026-05-04T00:00:00Z' }
  await user.click(screen.getByRole('button', { name: 'Reload latest' }))
  expect(await screen.findByText('Region: East')).toBeVisible()
  expect(screen.queryByText('Could not load the latest version. Try again.')).not.toBeInTheDocument()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

it('marks a previously loaded sample list stale after a save so it is fetched again', async () => {
  const user = userEvent.setup()
  const client = createQueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  let listLoads = 0
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    if (url.startsWith('/api/v1/sample-filter-options')) return Response.json(filterOptions)
    if (url === '/api/v1/samples') {
      listLoads += 1
      return Response.json({
        data: [{ ...detail, process_state: 'completed', province: listLoads === 1 ? 'Bangkok' : 'Chiang Mai' }],
        total: 1, page: 1, page_size: 25,
        status_counts: { pending: 0, in_progress: 0, completed: 1, flagged: 0 },
      })
    }
    if (url === detailPath && init?.method !== 'PATCH') return Response.json(detail)
    return Response.json({ ...detail, province: 'Chiang Mai', updated_at: '2026-05-03T00:00:00Z' })
  })

  function SampleList() {
    const list = useQuery({ queryKey: ['sample-list', 'own_samples'], queryFn: ({ signal }) => listSamples('', 'access', signal) })
    return <p>{`List province: ${list.data?.data[0]?.province ?? 'loading'}`}</p>
  }

  render(
    <MemoryRouter initialEntries={['/samples']}>
      <LocaleContext value={{ locale: 'en', setLocale: () => undefined }}>
        <QueryClientProvider client={client}>
          <Routes>
            <Route element={<Outlet context={{ token: 'access', scope: 'own_samples', signInAgain: vi.fn(), userId: 7 }} />}>
              <Route path="/samples" element={<><SampleList /><Link to="/samples/edit?sample_id=A%2FB">Edit sample</Link></>} />
              <Route path="/samples/edit" element={<SampleEditPage />} />
              <Route path="/samples/detail" element={<><Landing /><Link to="/samples">Back to list</Link></>} />
            </Route>
          </Routes>
        </QueryClientProvider>
      </LocaleContext>
    </MemoryRouter>,
  )

  expect(await screen.findByText('List province: Bangkok')).toBeVisible()
  expect(listLoads).toBe(1)
  await user.click(screen.getByRole('link', { name: 'Edit sample' }))
  await user.selectOptions(await screen.findByLabelText(/^Province/), 'Chiang Mai')
  await user.click(screen.getByRole('button', { name: 'Save changes' }))
  expect(await screen.findByText('/samples/detail?sample_id=A%2FB')).toBeVisible()

  expect(listLoads).toBe(1)
  expect(client.getQueryState(['sample-list', 'own_samples'])?.isInvalidated).toBe(true)
  await user.click(screen.getByRole('link', { name: 'Back to list' }))
  expect(await screen.findByText('List province: Chiang Mai')).toBeVisible()
  expect(listLoads).toBe(2)
})

it('maps 422 errors onto the fields', async () => {
  const user = userEvent.setup()
  mockApi({ patch: () => Response.json({ code: 'SAMPLE_INVALID', errors: [{ field: 'region', code: 'REGION_MISMATCH', message: 'region must be Central' }] }, { status: 422 }) })
  open('/samples/edit?sample_id=A%2FB')
  await user.type(await screen.findByLabelText('Collected by'), 'x')
  await user.click(screen.getByRole('button', { name: 'Save changes' }))
  const province = await screen.findByLabelText(/^Province/)
  expect(province).toHaveAccessibleDescription('The region is set automatically from the province. The region does not match this province. Choose the province again.')
  expect(province).toHaveFocus()
  expect(screen.queryByLabelText('Region')).not.toBeInTheDocument()
})

it.each([
  [404, 'Sample not found.', false], [500, 'Could not load the samples.', true],
] as const)('shows a %i load failure with the shared error panel', async (status, message, retry) => {
  const user = userEvent.setup()
  mockApi({ get: () => Response.json({ code: 'X' }, { status }) })
  open('/samples/edit?sample_id=A%2FB')
  const alert = await screen.findByRole('alert')
  expect(alert).toHaveTextContent(message)
  if (retry) {
    await user.click(within(alert).getByRole('button', { name: 'Retry' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(message)
  }
})

it('ignores invalid list criteria when building the return link', async () => {
  mockApi()
  open('/samples/edit?sample_id=A%2FB&page=0')
  expect(await screen.findByRole('link', { name: 'Cancel' })).toHaveAttribute('href', '/samples/detail?sample_id=A%2FB')
})

it('retries loading the toxin list after a failure', async () => {
  const user = userEvent.setup()
  let loads = 0
  mockApi({ options: () => (++loads === 1 ? Response.json({}, { status: 500 }) : Response.json(filterOptions)) })
  open('/samples/edit?sample_id=A%2FB')
  await user.click(await screen.findByRole('button', { name: 'Try again' }))
  expect(await screen.findByLabelText('Aflatoxin B1 (AFB1)')).toBeVisible()
})

it('focuses the results section once the sample arrives when opened with #results, also when it loads after mount', async () => {
  let releaseSample: (() => void) | undefined
  const gate = new Promise<void>((resolve) => { releaseSample = resolve })
  mockApi({ get: async () => { await gate; return Response.json(detail) } })
  open('/samples/edit?sample_id=A%2FB&province=Bangkok#results')
  expect(screen.getByText('Loading sample…')).toBeVisible()
  expect(screen.queryByRole('region', { name: 'Mycotoxin results' })).not.toBeInTheDocument()
  expect(screen.getByText('#results')).toBeInTheDocument()

  await act(async () => { releaseSample?.() })
  const results = await screen.findByRole('region', { name: 'Mycotoxin results' })
  await waitFor(() => expect(results).toHaveFocus())
  expect(results).toHaveAttribute('id', 'results')
  expect(results).toHaveAttribute('tabindex', '-1')
  expect(screen.getByText('#results')).toBeInTheDocument()
})

it('does not jump back to the results when Reload latest redraws the form with #results still in the address', async () => {
  const user = userEvent.setup()
  let latest = detail
  mockApi({
    get: () => Response.json(latest),
    patch: () => Response.json({ code: 'VERSION_CONFLICT' }, { status: 409 }),
  })
  open('/samples/edit?sample_id=A%2FB#results')
  const initialResults = await screen.findByRole('region', { name: 'Mycotoxin results' })
  await waitFor(() => expect(initialResults).toHaveFocus())

  await user.type(screen.getByLabelText('Collected by'), 'Somchai')
  expect(screen.getByLabelText('Collected by')).toHaveFocus()
  await user.click(screen.getByRole('button', { name: 'Save changes' }))
  const alert = await screen.findByRole('alert')
  latest = { ...detail, region: 'East', updated_at: '2026-05-04T00:00:00Z' }
  await user.click(within(alert).getByRole('button', { name: 'Reload latest' }))

  expect(await screen.findByText('Region: East')).toBeVisible()
  expect(screen.getByLabelText('Collected by')).toHaveValue('')
  expect(screen.getByText('#results')).toBeInTheDocument()
  expect(screen.getByRole('region', { name: 'Mycotoxin results' })).not.toHaveFocus()
})

it.each(['/samples/edit?sample_id=A%2FB', '/samples/edit?sample_id=A%2FB#collection'])('does not focus the results section at %s', async (url) => {
  mockApi()
  open(url)
  const results = await screen.findByRole('region', { name: 'Mycotoxin results' })
  expect(results).toHaveAttribute('id', 'results')
  expect(results).not.toHaveFocus()
})

it('says the sample could not be saved when the network is down, keeps what was typed, and does not save again by itself', async () => {
  const user = userEvent.setup()
  let offline = false
  let patches = 0
  mockApi({
    patch: () => {
      patches += 1
      return offline ? Promise.reject(new TypeError('Failed to fetch')) : Response.json(detail)
    },
  })
  open('/samples/edit?sample_id=A%2FB')
  await user.type(await screen.findByLabelText('Collected by'), 'Somchai')
  offline = true
  onlineManager.setOnline(false)
  await user.click(screen.getByRole('button', { name: 'Save changes' }))
  expect(await screen.findByText('Could not save the sample. Try again.', {}, { timeout: 2000 })).toBeVisible()
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled()
  expect(screen.queryByRole('button', { name: 'Saving…' })).not.toBeInTheDocument()
  expect(screen.getByLabelText('Collected by')).toHaveValue('Somchai')
  expect(patches).toBe(1)

  offline = false
  onlineManager.setOnline(true)
  await act(async () => { await new Promise((resolve) => { setTimeout(resolve, 50) }) })
  expect(patches).toBe(1)
  expect(screen.getByText('Could not save the sample. Try again.')).toBeVisible()
  expect(screen.getByLabelText('Collected by')).toHaveValue('Somchai')
})

it('does not open the sample when save finishes after the person has left the page', async () => {
  const user = userEvent.setup()
  let release: (response: Response) => void = () => undefined
  mockApi({ patch: () => new Promise<Response>((resolve) => { release = resolve }) })
  const { client } = open('/samples/edit?sample_id=A%2FB')
  const invalidate = vi.spyOn(client, 'invalidateQueries')
  await user.type(await screen.findByLabelText('Collected by'), 'Somchai')
  await user.click(screen.getByRole('button', { name: 'Save changes' }))
  expect(await screen.findByRole('button', { name: 'Saving…' })).toBeDisabled()
  await user.click(screen.getByRole('link', { name: 'Guide' }))
  expect(screen.getByText('guide')).toBeVisible()
  release(Response.json({ ...detail, collected_by: 'Somchai', updated_at: '2026-05-03T00:00:00Z' }))
  await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ['sample-list'], refetchType: 'none' }))
  expect(screen.getByText('guide')).toBeVisible()
  expect(screen.queryByText('/samples/detail?sample_id=A%2FB')).not.toBeInTheDocument()
})

it('never shows what was typed for one sample in the form of another, also when both were saved at the same moment', async () => {
  const user = userEvent.setup()
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (path) => Response.json(
    path === '/api/v1/sample-filter-options' ? filterOptions : path === detailPath ? detail : { ...detail, sample_id: 'C', collected_by: 'Collector of C' }))
  open('/samples/edit?sample_id=A%2FB')
  expect(await screen.findByLabelText('Collected by')).toHaveValue('')
  await user.click(screen.getByRole('link', { name: 'Edit C' }))
  await waitFor(() => expect(screen.getByLabelText('Collected by')).toHaveValue('Collector of C'))
  await user.type(screen.getByLabelText('Notes'), 'for C')
  await user.click(screen.getByRole('button', { name: 'Back' }))
  expect(await screen.findByRole('heading', { level: 1, name: 'Edit sample' })).toBeVisible()
  await waitFor(() => expect(screen.getByLabelText('Collected by')).toHaveValue(''))
  expect(screen.getByLabelText('Notes')).toHaveValue('')
})
