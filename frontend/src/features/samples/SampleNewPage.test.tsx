import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, MemoryRouter, Outlet, Route, Routes, useLocation } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import { LocaleContext } from '../../shared/i18n/locale'
import { SampleNotice } from './SampleNotice'
import SampleNewPage from './SampleNewPage'

const created = {
  sample_id: 'RIC-2026-001', sub_type: 'Rice', province: 'Bangkok', region: 'Central', district: 'Muang', food_feed_type: null,
  collection_date: null, status: 'pending', tested_toxin_count: 1, positive_toxin_count: 1, received_at: '2026-05-01T00:00:00Z',
  screening_result: null, additional_info: null, purpose: null, sample_type: null, processing_type: null, collected_by: null,
  recorded_by_id: 7, recorded_by_name: 'Researcher A', updated_at: '2026-05-01T00:00:00.5Z', mycotoxin_results: [], process_logs: [],
}
const filterOptions = {
  locations: [{ region: 'Central', province: 'Bangkok' }], sub_types: ['Rice'],
  provinces: [{ province: 'Bangkok', province_th: 'กรุงเทพมหานคร', region: 'Central', districts: ['Chatuchak'] }],
  toxins: [{ code: 'AFB1', label: 'Aflatoxin B1' }, { code: 'DON', label: 'Deoxynivalenol' }],
}

function Landing() {
  const { pathname, search } = useLocation()
  return <><p>{pathname + search}</p><SampleNotice /></>
}

function open(signInAgain = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <MemoryRouter initialEntries={['/samples/new']}>
      <LocaleContext value={{ locale: 'en', setLocale: () => undefined }}>
        <QueryClientProvider client={client}>
          <Routes>
            <Route element={<Outlet context={{ token: 'access', scope: 'own_samples', signInAgain }} />}>
              <Route path="/samples/new" element={<><Link to="/guide">Guide</Link><SampleNewPage /></>} />
            </Route>
            <Route path="/samples/detail" element={<Landing />} />
            <Route path="/samples" element={<p>list</p>} />
            <Route path="/guide" element={<p>guide</p>} />
          </Routes>
        </QueryClientProvider>
      </LocaleContext>
    </MemoryRouter>,
  )
  return { client, signInAgain }
}

async function fillAndSubmit(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText(/^Commodity/), 'Rice')
  await user.selectOptions(screen.getByLabelText(/^Province/), 'Bangkok')
  await user.type(screen.getByLabelText(/^District/), 'Muang')
  await user.type(screen.getByLabelText('Aflatoxin B1 (AFB1)'), '0.00001')
  await user.click(screen.getByRole('button', { name: 'Create sample' }))
}

function mockApi(write: () => Response | Promise<Response>, options: () => Response = () => Response.json(filterOptions)) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (path, init) => {
    if (path === '/api/v1/sample-filter-options') return options()
    expect(init?.method).toBe('POST')
    return write()
  })
}

afterEach(() => vi.restoreAllMocks())

it('creates a sample with exact toxin strings, then opens its detail page with a success notice', async () => {
  const user = userEvent.setup()
  const request = mockApi(() => Response.json(created, { status: 201 }))
  const { client } = open()
  const invalidate = vi.spyOn(client, 'invalidateQueries')
  expect(screen.getByRole('heading', { level: 1, name: 'Add sample' })).toBeVisible()
  await waitFor(() => expect(request).toHaveBeenCalledWith('/api/v1/sample-filter-options', expect.anything()))
  await fillAndSubmit(user)
  expect(await screen.findByText('/samples/detail?sample_id=RIC-2026-001')).toBeVisible()
  expect(screen.getByRole('status')).toHaveTextContent('Sample RIC-2026-001 was created.')
  const [url, init] = request.mock.calls.at(-1) ?? []
  expect(url).toBe('/api/v1/samples')
  expect(init?.body).toBe('{"sub_type":"Rice","region":"Central","province":"Bangkok","district":"Muang","mycotoxin_results":{"AFB1":"0.00001"}}')
  expect(init?.headers).toMatchObject({ Authorization: 'Bearer access' })
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ['sample-list'], refetchType: 'none' })
})

it('shows the server validation errors on the form and keeps the input', async () => {
  const user = userEvent.setup()
  mockApi(() => Response.json({
    code: 'SAMPLE_INVALID', detail: 'invalid', errors: [{ field: 'mycotoxin_results.AFB1', code: 'INVALID_TOXIN_VALUE', message: 'bad' }],
  }, { status: 422 }))
  open()
  await fillAndSubmit(user)
  expect(await screen.findByLabelText('Aflatoxin B1 (AFB1)')).toHaveAccessibleDescription('Enter a number, <LOD, or ND.')
  expect(screen.getByLabelText('Aflatoxin B1 (AFB1)')).toHaveValue('0.00001')
  expect(screen.getByRole('alert')).toHaveTextContent('Aflatoxin B1 (AFB1): Enter a number, <LOD, or ND.')
  expect(screen.getByRole('button', { name: 'Create sample' })).toBeEnabled()
})

it('reports a duplicate sample id against the Sample ID field', async () => {
  const user = userEvent.setup()
  mockApi(() => Response.json({ code: 'DUPLICATE_SAMPLE_ID', detail: 'exists' }, { status: 409 }))
  open()
  await user.type(screen.getByLabelText('Sample ID'), 'RIC-2026-001')
  await fillAndSubmit(user)
  expect(await screen.findByLabelText('Sample ID')).toHaveAccessibleDescription(/This sample ID already exists\./)
})

it('re-prompts sign-in on 401', async () => {
  const user = userEvent.setup()
  mockApi(() => Response.json({ code: 'INVALID_TOKEN' }, { status: 401 }))
  const { signInAgain } = open()
  await fillAndSubmit(user)
  const alert = await screen.findByRole('alert')
  await user.click(within(alert).getByRole('button', { name: 'Sign in' }))
  expect(signInAgain).toHaveBeenCalledOnce()
})

it('keeps the form closed to submission until the toxin list loads, and retries after a failure', async () => {
  const user = userEvent.setup()
  let loads = 0
  mockApi(() => Response.json(created, { status: 201 }), () => (++loads === 1 ? Response.json({}, { status: 500 }) : Response.json(filterOptions)))
  open()
  expect(screen.getByText('Loading the toxin list…')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Create sample' })).toBeDisabled()
  const alert = await screen.findByText('Could not load the toxin list, so results cannot be entered yet.')
  expect(screen.queryByLabelText('Aflatoxin B1 (AFB1)')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Create sample' })).toBeDisabled()
  await user.click(within(alert.closest('section') as HTMLElement).getByRole('button', { name: 'Try again' }))
  expect(await screen.findByLabelText('Aflatoxin B1 (AFB1)')).toBeVisible()
  expect(screen.getAllByRole('textbox').filter((input) => input.getAttribute('name')?.startsWith('toxin-'))).toHaveLength(2)
  await fillAndSubmit(user)
  expect(await screen.findByText('/samples/detail?sample_id=RIC-2026-001')).toBeVisible()
})

it('does not open the sample when create finishes after the person has left the page', async () => {
  const user = userEvent.setup()
  let release: (response: Response) => void = () => undefined
  mockApi(() => new Promise<Response>((resolve) => { release = resolve }))
  const { client } = open()
  const invalidate = vi.spyOn(client, 'invalidateQueries')
  await fillAndSubmit(user)
  expect(await screen.findByRole('button', { name: 'Saving…' })).toBeDisabled()
  await user.click(screen.getByRole('link', { name: 'Guide' }))
  expect(screen.getByText('guide')).toBeVisible()
  release(Response.json(created, { status: 201 }))
  await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ['sample-list'], refetchType: 'none' }))
  expect(screen.getByText('guide')).toBeVisible()
  expect(screen.queryByText('/samples/detail?sample_id=RIC-2026-001')).not.toBeInTheDocument()
})

it('disables Create while the request is in flight', async () => {
  const user = userEvent.setup()
  let release: (response: Response) => void = () => undefined
  mockApi(() => new Promise<Response>((resolve) => { release = resolve }))
  open()
  await fillAndSubmit(user)
  expect(await screen.findByRole('button', { name: 'Saving…' })).toBeDisabled()
  release(Response.json(created, { status: 201 }))
  expect(await screen.findByText('/samples/detail?sample_id=RIC-2026-001')).toBeVisible()
})
