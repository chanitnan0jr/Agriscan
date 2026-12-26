import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, MemoryRouter, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { LocaleContext } from '../../shared/i18n/locale'
import SampleEditPage from './SampleEditPage'
import { SampleNotice } from './SampleNotice'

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

function open(url: string, { scope = 'own_samples', userId = 7, signInAgain = vi.fn() }: { scope?: string; userId?: number; signInAgain?: () => void } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <MemoryRouter initialEntries={[url]}>
      <LocaleContext value={{ locale: 'en', setLocale: () => undefined }}>
        <QueryClientProvider client={client}>
          <Routes>
            <Route element={<Outlet context={{ token: 'access', scope, signInAgain, userId }} />}>
              <Route path="/samples/edit" element={<><EditHash /><Jump /><SampleEditPage /></>} />
            </Route>
            <Route path="/samples/detail" element={<Landing />} />
          </Routes>
        </QueryClientProvider>
      </LocaleContext>
    </MemoryRouter>,
  )
  return { signInAgain }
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
afterEach(() => vi.restoreAllMocks())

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

it('keeps the input and says so when reloading the latest version fails', async () => {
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
  expect(await screen.findByText('Could not save the sample. Try again.')).toBeVisible()
  expect(screen.getByLabelText('Collected by')).toHaveValue('Somchai')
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
