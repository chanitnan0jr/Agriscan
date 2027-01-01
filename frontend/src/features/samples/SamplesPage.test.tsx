import { onlineManager, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import { createQueryClient } from '../../shared/api/queryClient'
import { LocaleContext, type Locale } from '../../shared/i18n/locale'
import SamplesPage from './SamplesPage'

const sample = {
  sample_id: 'A+B', sub_type: 'Rice', province: 'Bangkok', region: 'Central', district: 'Chatuchak', food_feed_type: 'food',
  collection_date: null, received_at: '2026-05-02T08:30:00Z', status: 'completed', tested_toxin_count: 3, positive_toxin_count: 1, recorded_by_id: 7,
}

const status_counts = { pending: 1, in_progress: 2, completed: 3, flagged: 4 }

// Stands in for the Import pop-up: the page only has to honour its contract.
vi.mock('./ImportDialog', () => ({
  default: ({ jobId, onJob, onClose }: { jobId: number | null; onJob: (id: number) => void; onClose: () => void }) => (
    <section aria-label="Import pop-up">
      <p>Job {jobId ?? 'none'}</p>
      <button type="button" onClick={() => onJob(12)}>Send file</button>
      <button type="button" onClick={onClose}>Close import</button>
    </section>
  ),
}))

/** Shows the address and acts as the browser's Back button. */
function Browser() {
  const { pathname, search } = useLocation()
  const navigate = useNavigate()
  return (
    <>
      <span data-testid="address">{pathname + search}</span>
      <button type="button" onClick={() => { void navigate(-1) }}>Back</button>
    </>
  )
}

function open(path: string | { pathname: string; state: unknown }, scope: 'own_samples' | 'lab_all_samples' = 'own_samples', canExport = false, canUpdate = false, locale: Locale = 'en', canAddSample = false, editScope: 'own_samples' | 'lab_all_samples' | null = null, canDelete = false) {
  const client = createQueryClient({ defaultOptions: { queries: { retry: false } } })
  const view = render(
    <MemoryRouter initialEntries={[path]}><LocaleContext value={{ locale, setLocale: () => undefined }}><QueryClientProvider client={client}>
      <Routes>
        <Route element={<Outlet context={{ token: 'access', scope, canExport, canUpdate, updateScope: canUpdate ? editScope : null, canAddSample, editScope, canDelete, userId: 7, signInAgain: vi.fn() }} />}>
          <Route element={<SamplesPage />}>
            <Route path="/samples" element={null} />
            <Route path="/samples/import" element={null} />
            <Route path="/samples/export" element={null} />
          </Route>
        </Route>
      </Routes>
      <Browser />
    </QueryClientProvider></LocaleContext></MemoryRouter>,
  )
  return { ...view, client }
}

function mockList() {
  const list = vi.fn<typeof fetch>()
  const locations = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({
    locations: [{ region: 'Central', province: 'Bangkok' }, { region: 'Northern', province: 'Chiang Mai' }],
    sub_types: ['Maize', 'Rice'],
    toxins: [],
    provinces: [],
  }))
  vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) =>
    input === '/api/v1/sample-filter-options' ? locations(input, init) : list(input, init))
  return { list, locations }
}

afterEach(() => {
  onlineManager.setOnline(true)
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.clear()
})

it('shows counts and moves between pages while preserving the filters and exact detail ID', async () => {
  const request = mockList().list.mockImplementation(async (input) => {
    const url = new URL(String(input), 'http://localhost')
    return Response.json({ data: [sample], total: 28, page: Number(url.searchParams.get('page') ?? 1), page_size: 25, status_counts })
  })
  open('/samples?province=Bangkok')
  expect(screen.getByText('Loading samples…')).toBeVisible()
  expect(screen.getAllByText('—')).toHaveLength(4)
  await screen.findByText('Page 1 / 2')
  const kpis = within(screen.getByRole('navigation', { name: 'Sample status summary' }))
  for (const [label, value, pct] of [
    ['Total samples', '10', '100%'], ['Completed', '3', '30%'],
    ['In analysis', '3', '30%'], ['Flagged', '4', '40%'],
  ] as const) {
    expect(kpis.getByRole('link', { name: new RegExp(label) })).toHaveTextContent(`${label}${value}${pct}`)
  }
  expect(screen.queryByText(/counts are for this page/)).not.toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Previous page' })).not.toBeInTheDocument()
  const table = within(screen.getByRole('table', { name: 'Samples' }))
  expect(table.getAllByRole('columnheader').map((head) => head.textContent)).toEqual([
    'Sample ID', 'Food / Feed', 'Province', 'Collection date', 'Status', 'Toxins', 'Risk', 'Actions',
  ])
  expect(table.getByText('Not specified')).toBeVisible()
  expect(table.getByRole('cell', { name: 'BangkokCentral' })).toBeVisible()
  expect(table.getByRole('cell', { name: '1 / 3 det.' })).toBeVisible()
  expect(screen.getByRole('link', { name: 'A+B' })).toHaveAttribute('href', '/samples/detail?sample_id=A%2BB&province=Bangkok')
  await userEvent.click(screen.getByRole('link', { name: 'Next page' }))
  await screen.findByText('Page 2 / 2')
  expect(screen.queryByRole('link', { name: 'Next page' })).not.toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Previous page' })).toHaveAttribute('href', '/samples?province=Bangkok')
  expect(request).toHaveBeenLastCalledWith('/api/v1/samples?province=Bangkok&page=2', expect.any(Object))
  expect(screen.getByRole('link', { name: 'A+B' })).toHaveAttribute('href', '/samples/detail?sample_id=A%2BB&province=Bangkok&page=2')
  await userEvent.click(screen.getByRole('checkbox', { name: 'Chiang Mai', hidden: true }))
  await screen.findByText('Page 1 / 2')
  expect(request).toHaveBeenLastCalledWith(expect.stringContaining('province=Chiang+Mai'), expect.any(Object))
})

it('sorts through column headers, resets to the first page, and keeps the filter and default page size', async () => {
  const request = mockList().list.mockImplementation(async (input) => {
    const url = new URL(String(input), 'http://localhost')
    return Response.json({ data: [sample], total: 30, page: Number(url.searchParams.get('page') ?? 1), page_size: 25, status_counts })
  })
  open('/samples?province=Bangkok&page=2&page_size=5')
  await screen.findByText('Page 2 / 2')
  expect(request).toHaveBeenLastCalledWith('/api/v1/samples?province=Bangkok&page=2', expect.any(Object))

  const received = screen.getByRole('columnheader', { name: 'Sample ID' })
  expect(received).not.toHaveAttribute('aria-sort')
  const id = screen.getByRole('columnheader', { name: 'Sample ID' })

  await userEvent.click(within(id).getByRole('link'))
  await screen.findByText('Page 1 / 2')
  expect(request).toHaveBeenLastCalledWith('/api/v1/samples?province=Bangkok&sort=sample_id_asc', expect.any(Object))
  expect(screen.getByRole('columnheader', { name: 'Sample ID' })).toHaveAttribute('aria-sort', 'ascending')
  expect(screen.getByRole('link', { name: 'Next page' })).toHaveAttribute('href', '/samples?province=Bangkok&sort=sample_id_asc&page=2')

  await userEvent.click(screen.getByRole('link', { name: 'Sample ID · Sort by · Sample ID Z–A' }))
  await screen.findByRole('link', { name: 'Sample ID · Sort by · Sample ID A–Z' })
  expect(screen.getByRole('columnheader', { name: 'Sample ID' })).toHaveAttribute('aria-sort', 'descending')
  expect(request).toHaveBeenLastCalledWith('/api/v1/samples?province=Bangkok&sort=sample_id_desc', expect.any(Object))

  await userEvent.click(screen.getByRole('link', { name: 'Collection date · Sort by · Oldest collection first' }))
  await screen.findByRole('link', { name: 'Collection date · Sort by · Newest collection first' })
  expect(screen.getByRole('columnheader', { name: 'Collection date' })).toHaveAttribute('aria-sort', 'ascending')
  expect(request).toHaveBeenLastCalledWith('/api/v1/samples?province=Bangkok&sort=collection_date_asc', expect.any(Object))

  await userEvent.click(screen.getByLabelText('Customize view'))
  await userEvent.click(screen.getByRole('switch', { name: 'Received at' }))
  await userEvent.click(screen.getByRole('link', { name: 'Received at · Sort by · Oldest received first' }))
  const newest = await screen.findByRole('link', { name: 'Received at · Sort by · Newest received first' })
  expect(newest).toHaveAttribute('href', '/samples?province=Bangkok')
  expect(newest.closest('th')).toHaveAttribute('aria-sort', 'ascending')
  await userEvent.click(newest)
  await screen.findByRole('link', { name: 'Received at · Sort by · Oldest received first' })
  expect(screen.getByRole('columnheader', { name: 'Received at' })).toHaveAttribute('aria-sort', 'descending')
  expect(request).toHaveBeenLastCalledWith('/api/v1/samples?province=Bangkok', expect.any(Object))
})

it.each([
  ['/samples?sort=sample_id_desc&page_size=10', 'There are no samples in your scope yet.'],
  ['/samples?status=flagged', 'No samples match these filters.'],
])('keeps filters when %s has no records', async (url, message) => {
  mockList().list.mockResolvedValue(Response.json({ data: [], total: 0, page: 1, page_size: 25, status_counts }))
  open(url)
  expect(await screen.findByText(message)).toBeVisible()
  expect(screen.getByRole('region', { name: 'Sample filters' })).toBeVisible()
  // Only an empty list, not a filter that matched nothing, points at the guide.
  const guide = screen.queryByRole('link', { name: 'How to add or import samples' })
  expect(guide?.getAttribute('href') ?? null).toBe(url.includes('status') ? null : '/guide#samples')
})

it('repairs an out-of-range page with one follow-up', async () => {
  const request = mockList().list
    .mockResolvedValueOnce(Response.json({ data: [], total: 1, page: 3, page_size: 25, status_counts }))
    .mockResolvedValueOnce(Response.json({ data: [sample], total: 1, page: 1, page_size: 25, status_counts }))
  open('/samples?page=3')
  expect(await screen.findByRole('link', { name: 'A+B' })).toBeVisible()
  expect(request.mock.calls.map(([path]) => path)).toEqual(['/api/v1/samples?page=3', '/api/v1/samples'])
})

it('does not request data for invalid URLs and supports retry when an API call is unavailable', async () => {
  const request = mockList().list
  open('/samples?page=bad')
  expect(screen.getByRole('alert')).toHaveTextContent('Check the filters')
  expect(request).not.toHaveBeenCalled()
  request.mockResolvedValueOnce(Response.json({ code: 'SERVICE_UNAVAILABLE' }, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ data: [{ ...sample, collection_date: '2026-05-01' }], total: 1, page: 1, page_size: 25, status_counts }))
  await userEvent.click(screen.getByRole('link', { name: 'Completed' }))
  await userEvent.click(await screen.findByRole('button', { name: 'Retry' }))
  expect(await screen.findByText('01/05/2026')).toBeVisible()
})

it('keeps a valid empty deep link instead of navigating or treating page as a filter', async () => {
  const request = mockList().list.mockResolvedValue(Response.json({ data: [], total: 0, page: 4, page_size: 25, status_counts }))
  open('/samples?page=4')
  expect(await screen.findByText('There are no samples in your scope yet.')).toBeVisible()
  expect(within(screen.getByRole('navigation', { name: 'Status' })).getByRole('link', { name: /Flagged/ })).toBeVisible()
  expect(screen.queryByRole('link', { name: 'Reset all filters' })).not.toBeInTheDocument()
  expect(request.mock.calls.map(([url]) => url)).toEqual(['/api/v1/samples?page=4'])
})

it('summarizes all statuses, lab scope, toxin indicators, and active-filter reset CTA', async () => {
  const rows = [
    { ...sample, sample_id: 'S-1', status: 'completed', tested_toxin_count: 4, positive_toxin_count: 2 },
    { ...sample, sample_id: 'X-2', status: 'in_progress', province: 'Chiang Mai', region: 'Northern', tested_toxin_count: 3, positive_toxin_count: 0 },
    { ...sample, sample_id: 'X-3', status: 'pending', province: 'Khon Kaen', region: 'Northeastern', tested_toxin_count: 0, positive_toxin_count: 0 },
    { ...sample, sample_id: 'S-4', status: 'flagged', province: 'Songkhla', region: 'Southern', tested_toxin_count: 2, positive_toxin_count: 0 },
  ]
  mockList().list
    .mockResolvedValueOnce(Response.json({ data: rows, total: 4, page: 1, page_size: 25, status_counts: { pending: 1, in_progress: 1, completed: 1, flagged: 1 } }))
    .mockResolvedValueOnce(Response.json({ data: [], total: 0, page: 1, page_size: 25, status_counts }))

  open('/samples?province=Bangkok', 'lab_all_samples')
  expect(screen.getByText('All lab samples')).toBeVisible()
  await screen.findByRole('link', { name: 'S-1' })

  const tabs = within(screen.getByRole('navigation', { name: 'Status' }))
  expect(tabs.getByRole('link', { name: /All samples/ })).toHaveAttribute('aria-current', 'page')
  expect(tabs.getByRole('link', { name: /All samples/ })).toHaveTextContent('All samples4')
  const kpis = within(screen.getByRole('navigation', { name: 'Sample status summary' }))
  for (const [label, value] of [['Total samples', '4'], ['Completed', '1'], ['In analysis', '2'], ['Flagged', '1']] as const) {
    expect(kpis.getByRole('link', { name: new RegExp(label) })).toHaveTextContent(value)
  }
  expect(tabs.getByRole('link', { name: /Completed/ })).toHaveAttribute('href', '/samples?province=Bangkok&status=completed')
  expect(tabs.getByRole('link', { name: /In analysis/ })).toHaveAttribute('href', '/samples?province=Bangkok&status=in_analysis')
  expect(tabs.getByRole('link', { name: /Flagged/ })).toHaveAttribute('href', '/samples?province=Bangkok&status=flagged')
  expect(tabs.getByRole('link', { name: /Flagged/ })).not.toHaveAttribute('aria-current')
  expect(screen.getByRole('status')).toHaveTextContent('1–4 of 4 matching samples')
  expect(within(screen.getByRole('table')).getByText('Chiang Mai')).toBeVisible()

  const s1Row = within(screen.getByRole('row', { name: /S-1/ }))
  expect(s1Row.getByText('Completed').closest('.samples-status-pill')).toHaveAttribute('data-tone', 'completed')
  expect(s1Row.getByRole('cell', { name: '2 / 4 det.' })).toBeVisible()
  expect(within(screen.getByRole('row', { name: /X-2/ })).getByText('In progress').closest('.samples-status-pill')).toHaveAttribute('data-tone', 'in_progress')
  expect(within(screen.getByRole('row', { name: /X-2/ })).getByRole('cell', { name: '0 / 3' })).toBeVisible()
  expect(within(screen.getByRole('row', { name: /X-3/ })).getByRole('cell', { name: '—' })).toBeVisible()
  expect(within(screen.getByRole('row', { name: /X-3/ })).getByText('Pending').closest('.samples-status-pill')).toHaveAttribute('data-tone', 'pending')
  expect(within(screen.getByRole('row', { name: /S-4/ })).getByText('Flagged').closest('.samples-status-pill')).toHaveAttribute('data-tone', 'flagged')

  await userEvent.click(screen.getByRole('button', { name: 'Remove filter: Province Bangkok' }))
  expect(await screen.findByText('There are no samples in your scope yet.')).toBeVisible()
  expect(tabs.getByRole('link', { name: /All samples/ })).toHaveAttribute('aria-current', 'page')
})

it('shows reset CTA when active filters return no matches', async () => {
  mockList().list.mockResolvedValue(Response.json({ data: [], total: 0, page: 1, page_size: 25, status_counts }))
  open('/samples?status=flagged&sort=sample_id_asc')
  expect(await screen.findByText('No samples match these filters.')).toBeVisible()
  expect(screen.getByText('My samples')).toBeVisible()
  expect(screen.getByRole('link', { name: 'Reset all filters' })).toHaveAttribute('href', '/samples?sort=sample_id_asc')
})

it('keeps prior rows inert while fetching, cancels stale results, and reuses scoped options', async () => {
  const { list, locations } = mockList()
  const page = { data: [sample], total: 28, page: 1, page_size: 25, status_counts }
  let staleSignal: AbortSignal | null | undefined
  let finishStale: ((value: Response) => void) | undefined
  list.mockResolvedValueOnce(Response.json(page))
    .mockImplementationOnce((_input, init) => {
      staleSignal = init?.signal
      return new Promise<Response>((resolve) => { finishStale = resolve })
    })
    .mockResolvedValueOnce(Response.json({ ...page, data: [{ ...sample, sample_id: 'Current' }], total: 1 }))
  open('/samples')
  await screen.findByRole('link', { name: 'A+B' })
  await userEvent.click(screen.getByRole('radio', { name: 'Animal feed', hidden: true }))
  expect(await screen.findByText('Updating samples…')).toBeVisible()
  expect(screen.getByRole('rowheader', { name: 'A+B' })).toBeVisible()
  expect(screen.queryByRole('link', { name: 'A+B' })).not.toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Next page' })).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('radio', { name: 'Food', hidden: true }))
  expect(staleSignal?.aborted).toBe(true)
  await screen.findByRole('link', { name: 'Current' })
  finishStale?.(Response.json(page))
  expect(screen.queryByRole('rowheader', { name: 'A+B' })).not.toBeInTheDocument()
  expect(screen.getByRole('status')).toHaveTextContent('1–1 of 1 matching samples')
  expect(locations).toHaveBeenCalledOnce()
})

it('lets users retry an options failure while keeping the list available', async () => {
  const { list, locations } = mockList()
  list.mockResolvedValueOnce(Response.json({ data: [sample], total: 1, page: 1, page_size: 25, status_counts }))
  locations.mockResolvedValueOnce(Response.json({ code: 'SERVICE_UNAVAILABLE' }, { status: 503 }))
  open('/samples')
  await screen.findByRole('link', { name: 'A+B' })
  const retry = await screen.findByRole('button', { name: 'Retry loading locations' })
  await userEvent.click(retry)
  await screen.findByRole('checkbox', { name: 'Chiang Mai', hidden: true })
  expect(locations).toHaveBeenCalledTimes(2)
  expect(list).toHaveBeenCalledOnce()
})

it('replaces an empty result with a loading status while the new filter and geography are pending', async () => {
  const { list, locations } = mockList()
  list.mockResolvedValueOnce(Response.json({ data: [], total: 0, page: 1, page_size: 25, status_counts }))
    .mockImplementationOnce(() => new Promise(() => {}))
  locations.mockImplementationOnce(() => new Promise(() => {}))
  open('/samples')
  await screen.findByText('There are no samples in your scope yet.')
  expect(screen.getByText('Loading locations…')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Region: All regions' })).toBeDisabled()
  await userEvent.click(screen.getByRole('radio', { name: 'Food', hidden: true }))
  expect(await screen.findByText('Loading samples…')).toBeVisible()
  expect(screen.queryByRole('link', { name: 'Reset all filters' })).not.toBeInTheDocument()
  expect(locations).toHaveBeenCalledOnce()
})

it('persists supported column visibility, keeps the ID and row detail action, and restores defaults', async () => {
  const user = userEvent.setup()
  const { list } = mockList()
  list.mockImplementation(async () => Response.json({ data: [sample], total: 1, page: 1, page_size: 25, status_counts }))
  localStorage.setItem('agriscan.samples.hidden-columns', '["province","id"]')
  open('/samples')
  const table = within(await screen.findByRole('table'))
  expect(table.getByRole('columnheader', { name: 'Sample ID' })).toBeVisible()
  expect(table.queryByRole('columnheader', { name: 'Province' })).not.toBeInTheDocument()

  await user.click(screen.getByLabelText('Customize view'))
  const id = screen.getByRole('switch', { name: 'Sample ID' })
  expect(id).toBeDisabled()
  expect(id).toBeChecked()
  expect(id).toHaveAttribute('aria-checked', 'true')
  const province = screen.getByRole('switch', { name: 'Province' })
  expect(province).not.toBeChecked()
  expect(province).toHaveAttribute('aria-checked', 'false')
  await user.type(screen.getByRole('searchbox', { name: 'Search columns' }), ' District ')
  expect(screen.queryByRole('switch', { name: 'Province' })).not.toBeInTheDocument()
  await user.click(screen.getByRole('switch', { name: 'District' }))
  expect(table.queryByRole('columnheader', { name: 'District' })).not.toBeInTheDocument()
  expect(screen.getByRole('switch', { name: 'District' })).not.toBeChecked()
  expect(screen.getByRole('switch', { name: 'District' })).toHaveAttribute('aria-checked', 'false')
  expect(localStorage.getItem('agriscan.samples.hidden-columns')).toContain('district')
  await user.click(screen.getByRole('switch', { name: 'District' }))
  expect(table.getByRole('columnheader', { name: 'District' })).toBeVisible()
  expect(screen.getByRole('switch', { name: 'District' })).toBeChecked()
  await user.click(screen.getByRole('button', { name: 'Restore defaults' }))
  expect(table.getByRole('columnheader', { name: 'Province' })).toBeVisible()
  expect(table.queryByRole('columnheader', { name: 'District' })).not.toBeInTheDocument()
  const columnSearch = screen.getByRole('searchbox', { name: 'Search columns' })
  await user.clear(columnSearch)
  await user.type(columnSearch, 'no such column')
  expect(screen.getByText('No columns match your search.')).toBeVisible()
  expect(table.getByRole('link', { name: 'View details · A+B' })).toHaveAttribute('href', '/samples/detail?sample_id=A%2BB')
  expect(screen.queryByRole('button', { name: 'Export as CSV' })).not.toBeInTheDocument()
})

it('applies the selected status and page size, preserving other filters and resetting pagination', async () => {
  const { list } = mockList()
  list.mockImplementation(async (path) => {
    const params = new URL(String(path), 'http://localhost').searchParams
    return Response.json({ data: [sample], total: 130, page: Number(params.get('page') ?? 1), page_size: Number(params.get('page_size') ?? 25), status_counts })
  })
  open('/samples?province=Bangkok&page=2&page_size=50&sort=sample_id_asc')
  await screen.findByText('51–51 of 130 matching samples')
  const filters = within(screen.getByRole('navigation', { name: 'Status' }))
  await userEvent.click(filters.getByRole('link', { name: /In analysis/ }))
  await screen.findByText('1–1 of 130 matching samples')
  expect(list).toHaveBeenLastCalledWith('/api/v1/samples?province=Bangkok&status=in_analysis&sort=sample_id_asc&page_size=50', expect.any(Object))
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Rows per page' }), '100')
  expect(list).toHaveBeenLastCalledWith('/api/v1/samples?province=Bangkok&status=in_analysis&sort=sample_id_asc&page_size=100', expect.any(Object))
  expect(screen.getByRole('combobox', { name: 'Rows per page' })).toHaveValue('100')
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Rows per page' }), '25')
  expect(list).toHaveBeenLastCalledWith('/api/v1/samples?province=Bangkok&status=in_analysis&sort=sample_id_asc', expect.any(Object))
  expect(filters.getByRole('link', { name: /In analysis/ })).toHaveAttribute('aria-current', 'page')
  expect(filters.getByRole('link', { name: /All samples/ })).not.toHaveAttribute('aria-current')
  await userEvent.click(filters.getByRole('link', { name: /All samples/ }))
  expect(list).toHaveBeenLastCalledWith('/api/v1/samples?province=Bangkok&sort=sample_id_asc', expect.any(Object))
})

it('downloads a scoped CSV when permitted and exposes a retryable failure', async () => {
  const user = userEvent.setup()
  const create = vi.fn(() => 'blob:sample-report')
  const revoke = vi.fn()
  vi.stubGlobal('URL', class extends URL { static createObjectURL = create; static revokeObjectURL = revoke })
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
  const { list } = mockList()
  list.mockResolvedValueOnce(Response.json({ data: [sample], total: 1, page: 1, page_size: 25, status_counts }))
    .mockResolvedValueOnce(Response.json({ data: [sample], total: 1, page: 1, page_size: 25, status_counts }))
    .mockResolvedValueOnce(Response.json({ code: 'SERVICE_UNAVAILABLE' }, { status: 503 }))
    .mockResolvedValueOnce(new Response('Sample ID', { headers: { 'Content-Type': 'text/csv', 'Content-Disposition': 'attachment; filename="scoped.csv"' } }))
  open('/samples?province=Bangkok', 'own_samples', true)
  await screen.findByRole('link', { name: 'A+B' })
  await user.click(screen.getByRole('link', { name: 'Export' }))
  expect(screen.getByRole('dialog', { name: 'Export samples' })).toBeVisible()
  await screen.findByText('1 records')
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Export as CSV' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not export the samples.')
  await user.click(screen.getByRole('button', { name: 'Export as CSV' }))
  await screen.findByRole('button', { name: 'Export as CSV' })
  expect(list).toHaveBeenLastCalledWith('/api/v1/samples/export?province=Bangkok&format=csv', expect.any(Object))
  expect(create).toHaveBeenCalledOnce()
  expect(click.mock.instances[0]).toHaveAttribute('download', 'scoped.csv')
  await waitFor(() => expect(revoke).toHaveBeenCalledWith('blob:sample-report'), { timeout: 2000 })
})

it.each(['{}', 'malformed-json'])('falls back to visible columns for invalid preferences %s', async (value) => {
  localStorage.setItem('agriscan.samples.hidden-columns', value)
  mockList().list.mockResolvedValue(Response.json({ data: [sample], total: 1, page: 1, page_size: 25, status_counts }))
  open('/samples')
  expect(await screen.findByRole('columnheader', { name: 'Province' })).toBeVisible()
})

it('disables export while pending and aborts it when the workspace unmounts', async () => {
  const user = userEvent.setup()
  let controller: AbortSignal | null | undefined
  let rejectExport: ((error: Error) => void) | undefined
  mockList().list
    .mockResolvedValueOnce(Response.json({ data: [sample], total: 1, page: 1, page_size: 25, status_counts }))
    .mockResolvedValueOnce(Response.json({ data: [sample], total: 1, page: 1, page_size: 25, status_counts }))
    .mockImplementationOnce((_input, init) => {
      controller = init?.signal
      return new Promise((_resolve, reject) => { rejectExport = reject })
    })
  const view = open('/samples', 'own_samples', true)
  await screen.findByRole('link', { name: 'A+B' })
  await user.click(screen.getByRole('link', { name: 'Export' }))
  await screen.findByText('1 records')
  await user.click(screen.getByRole('button', { name: 'Export as CSV' }))
  expect(screen.getByRole('button', { name: 'Exporting…' })).toBeDisabled()
  view.unmount()
  expect(controller?.aborted).toBe(true)
  act(() => rejectExport?.(new DOMException('Aborted', 'AbortError')))
})

it('shows Import for update-only permissions and keeps the current list query', async () => {
  mockList().list.mockResolvedValue(Response.json({ data: [sample], total: 27, page: 2, page_size: 25, status_counts }))
  open('/samples?province=Bangkok&page=2', 'own_samples', false, true)
  expect(screen.getByRole('link', { name: 'Import Data' })).toHaveAttribute('href', '/samples/import?province=Bangkok&page=2')
  await screen.findByText('Page 2 / 2')
})

const full = {
  ...sample, sample_id: 'S-20260830-64', region: 'Southern', province: 'Phuket', district: 'Mueang',
  food_feed_type: 'feed', sub_type: 'Cassava', collection_date: '2026-08-30', received_at: '2026-08-30T23:30:00Z',
}

function listOf(...rows: object[]) {
  mockList().list.mockImplementation(async () => Response.json({ data: rows, total: rows.length, page: 1, page_size: 25, status_counts }))
}

it('renders compact default columns and toggles hidden location, date, risk, and toxin columns on demand', async () => {
  const user = userEvent.setup()
  listOf(full, { ...full, sample_id: 'X-2', food_feed_type: 'food', sub_type: 'Wheat' }, { ...full, sample_id: 'X-3', food_feed_type: null, sub_type: 'Corn', collection_date: null })
  localStorage.clear()
  open('/samples')
  const row = within(await screen.findByRole('row', { name: /S-20260830-64/ }))
  expect(row.getAllByRole('cell').map((cell) => cell.textContent).slice(0, 3)).toEqual(['Animal feedCassava', 'PhuketSouthern', '30/08/2026'])
  expect(row.getByText('Animal feed').closest('.samples-food-pill')).toHaveAttribute('data-kind', 'feed')
  expect(row.getByText('30/08/2026', { selector: 'time[datetime="2026-08-30"]' })).toBeVisible()
  const wheat = within(screen.getByRole('row', { name: /X-2/ }))
  expect(wheat.getByText('Food').closest('.samples-food-pill')).toHaveAttribute('data-kind', 'food')
  const corn = within(screen.getByRole('row', { name: /X-3/ }))
  expect(corn.getByRole('cell', { name: 'Corn' })).toBeVisible()
  expect(corn.queryByText('Food')).not.toBeInTheDocument()
  expect(corn.queryByText('Animal feed')).not.toBeInTheDocument()
  expect(corn.getByText('Not specified')).toBeVisible()
  const table = within(screen.getByRole('table'))
  for (const hiddenCol of ['Region', 'District', 'Received at', 'Toxins tested', 'Toxins detected']) {
    expect(table.queryByRole('columnheader', { name: hiddenCol })).not.toBeInTheDocument()
  }
  expect(table.getByRole('columnheader', { name: 'Risk' })).toBeVisible()

  await user.click(screen.getByLabelText('Customize view'))
  await user.click(screen.getByRole('switch', { name: 'Region' }))
  await user.click(screen.getByRole('switch', { name: 'District' }))
  await user.click(screen.getByRole('switch', { name: 'Received at' }))
  expect(row.getByText('31/08/2026', { selector: 'time[datetime="2026-08-30T23:30:00Z"]' })).toBeVisible()
  expect(row.getByText('Mueang')).toBeVisible()
  expect(row.getByText('Phuket')).toBeVisible()
})

it('shows the unspecified copy for an empty district when toggled on', async () => {
  const user = userEvent.setup()
  listOf({ ...full, district: '  ' })
  open('/samples')
  await screen.findByRole('row', { name: /S-20260830-64/ })
  await user.click(screen.getByLabelText('Customize view'))
  await user.click(screen.getByRole('switch', { name: 'District' }))
  expect(within(screen.getByRole('row', { name: /S-20260830-64/ })).getByText('Not specified')).toBeVisible()
})

it('formats dates, badges, toxin ratio and the toolbar count in Thai', async () => {
  listOf(full)
  open('/samples', 'own_samples', false, false, 'th')
  const row = within(await screen.findByRole('row', { name: /S-20260830-64/ }))
  expect(row.getByText('30/08/2026', { selector: 'time[datetime="2026-08-30"]' })).toBeVisible()
  expect(row.getByText('อาหารสัตว์').closest('.samples-food-pill')).toHaveAttribute('data-kind', 'feed')
  expect(row.getByRole('cell', { name: '1 / 3 พบ' })).toBeVisible()
  expect(screen.getByText('แสดง 1 จาก 1 ตัวอย่าง')).toBeVisible()
})

it('keeps risk, tested and positive toggleable and restores defaults on reset', async () => {
  const user = userEvent.setup()
  listOf(full)
  open('/samples')
  const table = within(await screen.findByRole('table'))
  expect(table.getByRole('columnheader', { name: 'Risk' })).toBeVisible()
  await user.click(screen.getByLabelText('Customize view'))
  const risk = screen.getByRole('switch', { name: 'Risk' })
  expect(risk).toBeChecked()
  await user.click(risk)
  expect(table.queryByRole('columnheader', { name: 'Risk' })).not.toBeInTheDocument()
  const tested = screen.getByRole('switch', { name: 'Toxins tested' })
  const positive = screen.getByRole('switch', { name: 'Toxins detected' })
  expect(tested).not.toBeChecked()
  expect(positive).not.toBeChecked()
  await user.click(tested)
  await user.click(positive)
  expect(table.getByRole('columnheader', { name: 'Toxins tested' })).toBeVisible()
  expect(table.getByRole('columnheader', { name: 'Toxins detected' })).toBeVisible()
  expect(table.getAllByRole('columnheader').map((head) => head.textContent).slice(-3)).toEqual(['Toxins tested', 'Toxins detected', 'Actions'])
  await user.click(screen.getByRole('button', { name: 'Restore defaults' }))
  expect(table.getByRole('columnheader', { name: 'Risk' })).toBeVisible()
  expect(table.queryByRole('columnheader', { name: 'Toxins tested' })).not.toBeInTheDocument()
  expect(table.queryByRole('columnheader', { name: 'Toxins detected' })).not.toBeInTheDocument()
  expect(localStorage.getItem('agriscan.samples.hidden-columns')).toBe('["region","district","received","tested","positive","recordedBy"]')
})

it.each([
  [{ tested_toxin_count: 5, positive_toxin_count: 2 }, 'Positive', 'positive'],
  [{ tested_toxin_count: 5, positive_toxin_count: 0 }, 'Not detected', 'zero'],
  [{ tested_toxin_count: 0, positive_toxin_count: 0 }, 'No results', 'pending'],
])('renders the risk pill and row highlight from %o', async (counts, label, tone) => {
  listOf({ ...full, ...counts })
  open('/samples')
  const tr = await screen.findByRole('row', { name: /S-20260830-64/ })
  if (tone === 'positive') expect(tr).toHaveAttribute('data-risk', 'positive')
  else expect(tr).not.toHaveAttribute('data-risk')
  const pill = within(tr).getByText(label).closest('.samples-risk-pill')
  expect(pill).toHaveAttribute('data-tone', tone)
})

it('shows Edit and Export in the row overflow menu only when permitted', async () => {
  const user = userEvent.setup()
  mockList().list.mockImplementation(async () => Response.json({ data: [sample], total: 1, page: 1, page_size: 25, status_counts }))
  const both = open('/samples?province=Bangkok', 'own_samples', true, false, 'en', false, 'own_samples')
  await user.click(await screen.findByLabelText('More actions · A+B'))
  expect(screen.getByRole('link', { name: 'Edit' })).toHaveAttribute('href', '/samples/edit?sample_id=A%2BB&province=Bangkok')
  expect(screen.getByRole('link', { name: 'Export this sample' })).toHaveAttribute('href', '/samples/export?sample_id=A%2BB&province=Bangkok')
  both.unmount()

  const none = open('/samples', 'own_samples', false, false, 'en', false, null)
  await screen.findByRole('link', { name: 'A+B' })
  expect(screen.queryByLabelText('More actions · A+B')).not.toBeInTheDocument()
  none.unmount()
})

it.each([
  ['Region', 'region', 'Region A–Z', 'Region Z–A'],
  ['Province', 'province', 'Province A–Z', 'Province Z–A'],
  ['District', 'district', 'District A–Z', 'District Z–A'],
  ['Food / Feed', 'food_feed_type', 'Feed, then food', 'Food, then feed'],
  ['Status', 'status', 'Status A–Z', 'Status Z–A'],
])('sorts by the %s header and toggles direction', async (name, key, ascLabel, descLabel) => {
  const user = userEvent.setup()
  localStorage.setItem('agriscan.samples.hidden-columns', '[]')
  const { list } = mockList()
  list.mockImplementation(async () => Response.json({ data: [full], total: 1, page: 1, page_size: 25, status_counts }))
  open('/samples')
  const header = await screen.findByRole('columnheader', { name })
  expect(header).not.toHaveAttribute('aria-sort')
  expect(within(header).getByRole('link', { name: `${name} · Sort by · ${ascLabel}` })).toHaveAccessibleName(`${name} · Sort by · ${ascLabel}`)
  await user.click(within(header).getByRole('link', { name: `${name} · Sort by · ${ascLabel}` }))
  await waitFor(() => expect(list).toHaveBeenLastCalledWith(`/api/v1/samples?sort=${key}_asc`, expect.any(Object)))
  expect(screen.getByRole('columnheader', { name })).toHaveAttribute('aria-sort', 'ascending')
  await user.click(within(screen.getByRole('columnheader', { name })).getByRole('link', { name: `${name} · Sort by · ${descLabel}` }))
  await waitFor(() => expect(list).toHaveBeenLastCalledWith(`/api/v1/samples?sort=${key}_desc`, expect.any(Object)))
  expect(screen.getByRole('columnheader', { name })).toHaveAttribute('aria-sort', 'descending')
  expect(within(screen.getByRole('columnheader', { name })).getByRole('link', { name: `${name} · Sort by · ${ascLabel}` })).toHaveAccessibleName(`${name} · Sort by · ${ascLabel}`)
})

it('names sort headers in Thai with column, sort label and next order', async () => {
  localStorage.setItem('agriscan.samples.hidden-columns', '[]')
  listOf(full)
  open('/samples?sort=sample_id_asc', 'own_samples', false, false, 'th')
  const header = await screen.findByRole('columnheader', { name: 'รหัสตัวอย่าง' })
  expect(within(header).getByRole('link', { name: 'รหัสตัวอย่าง · เรียงตาม · รหัสตัวอย่าง Z–A' })).toHaveAccessibleName('รหัสตัวอย่าง · เรียงตาม · รหัสตัวอย่าง Z–A')
})

it('does not offer sorting for the risk or toxins columns', async () => {
  localStorage.setItem('agriscan.samples.hidden-columns', '[]')
  listOf(full)
  open('/samples')
  expect(within(await screen.findByRole('columnheader', { name: 'Risk' })).queryByRole('link')).not.toBeInTheDocument()
  expect(within(screen.getByRole('columnheader', { name: 'Toxins' })).queryByRole('link')).not.toBeInTheDocument()
})

it('shows the count toolbar with its actions in the loading, empty and error states', async () => {
  const { list } = mockList()
  list.mockImplementationOnce(() => new Promise(() => {}))
  const first = open('/samples', 'own_samples', true, true)
  expect(screen.getByText('Loading samples…')).toBeVisible()
  expect(screen.queryByText(/^Showing/)).not.toBeInTheDocument()
  expect(screen.getByLabelText('Customize view')).toBeVisible()
  expect(screen.getByRole('link', { name: 'Export' })).toBeVisible()
  expect(screen.getByRole('link', { name: 'Import Data' })).toBeVisible()
  first.unmount()

  list.mockResolvedValueOnce(Response.json({ data: [], total: 0, page: 1, page_size: 25, status_counts }))
  const empty = open('/samples', 'own_samples', true, true)
  expect(await screen.findByText('There are no samples in your scope yet.')).toBeVisible()
  expect(screen.getByText('Showing 0 of 0 samples')).toBeVisible()
  expect(screen.getByRole('link', { name: 'Import Data' })).toBeVisible()
  empty.unmount()

  list.mockResolvedValueOnce(Response.json({ code: 'SERVICE_UNAVAILABLE' }, { status: 503 }))
  open('/samples', 'own_samples', false, true)
  expect(await screen.findByRole('button', { name: 'Retry' })).toBeVisible()
  expect(screen.getByRole('link', { name: 'Import Data' })).toBeVisible()
  expect(screen.getByLabelText('Customize view')).toBeVisible()
  expect(screen.queryByRole('link', { name: 'Export' })).not.toBeInTheDocument()
})

it('counts the rows on the current page against the total and hides actions without permission', async () => {
  mockList().list.mockResolvedValue(Response.json({ data: [full, { ...full, sample_id: 'X-2' }], total: 30, page: 1, page_size: 25, status_counts }))
  open('/samples')
  expect(await screen.findByText('Showing 2 of 30 samples')).toBeVisible()
  expect(screen.queryByRole('link', { name: 'Import Data' })).not.toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Export' })).not.toBeInTheDocument()
})

it('keeps Import reachable but hides export when the filters are invalid', () => {
  mockList()
  open('/samples?page=bad', 'own_samples', true, true)
  expect(screen.getByRole('link', { name: 'Import Data' })).toHaveAttribute('href', '/samples/import')
  expect(screen.queryByRole('link', { name: 'Export' })).not.toBeInTheDocument()
})

it('offers Add sample as the primary action to accounts that may create, demoting Import', async () => {
  mockList().list.mockResolvedValue(Response.json({ data: [sample], total: 1, page: 1, page_size: 25, status_counts }))
  open('/samples', 'own_samples', false, true, 'en', true)
  const add = await screen.findByRole('link', { name: 'Add sample' })
  expect(add).toHaveAttribute('href', '/samples/new')
  expect(add).toHaveClass('ws-primary')
  expect(screen.getByRole('link', { name: 'Import Data' })).not.toHaveClass('ws-primary')
})

it('keeps Import primary and hides Add sample without the create permission', async () => {
  mockList().list.mockResolvedValue(Response.json({ data: [sample], total: 1, page: 1, page_size: 25, status_counts }))
  open('/samples', 'own_samples', false, true)
  expect(await screen.findByRole('link', { name: 'Import Data' })).toHaveClass('ws-primary')
  expect(screen.queryByRole('link', { name: 'Add sample' })).not.toBeInTheDocument()
})

it('confirms a deleted sample after returning to the list', async () => {
  mockList().list.mockResolvedValue(Response.json({ data: [sample], total: 1, page: 1, page_size: 25, status_counts }))
  open({ pathname: '/samples', state: { notice: { kind: 'deleted', id: 'C-9' } } })
  expect(await screen.findByText('Sample C-9 was deleted.')).toBeVisible()
})

it('sends two values of one field and keeps them in tabs, sort, page, record and export links', async () => {
  const user = userEvent.setup()
  const { list } = mockList()
  list.mockImplementation(async (input) => {
    const params = new URL(String(input), 'http://localhost').searchParams
    return Response.json({ data: [sample], total: 130, page: Number(params.get('page') ?? 1), page_size: Number(params.get('page_size') ?? 25), status_counts })
  })
  open('/samples?province=Bangkok', 'own_samples', true, true)
  await screen.findByRole('link', { name: 'A+B' })
  await user.click(await screen.findByRole('checkbox', { name: 'Chiang Mai', hidden: true }))
  const both = 'province=Bangkok&province=Chiang+Mai'
  expect(list).toHaveBeenLastCalledWith(`/api/v1/samples?${both}`, expect.any(Object))
  expect(await screen.findByRole('link', { name: 'A+B' })).toHaveAttribute('href', `/samples/detail?sample_id=A%2BB&${both}`)
  expect(screen.getByRole('link', { name: 'Next page' })).toHaveAttribute('href', `/samples?${both}&page=2`)
  expect(within(screen.getByRole('navigation', { name: 'Status' })).getByRole('link', { name: /^Flagged/ })).toHaveAttribute('href', `/samples?${both}&status=flagged`)
  expect(within(screen.getByRole('columnheader', { name: 'Sample ID' })).getByRole('link')).toHaveAttribute('href', `/samples?${both}&sort=sample_id_asc`)
  expect(screen.getByRole('link', { name: 'Import Data' })).toHaveAttribute('href', `/samples/import?${both}`)
  expect(screen.getByRole('link', { name: 'Export' })).toHaveAttribute('href', `/samples/export?${both}`)
  await user.selectOptions(screen.getByRole('combobox', { name: 'Rows per page' }), '50')
  expect(list).toHaveBeenLastCalledWith(`/api/v1/samples?${both}&page_size=50`, expect.any(Object))
})

const listBody = { data: [sample], total: 1, page: 1, page_size: 25, status_counts }
const job = {
  id: 12, user_name: 'Ann', filename: 'batch.csv', mode: 'create', status: 'processing', error_code: null, total_rows: 40, processed_rows: 10,
  created_count: 1, overwritten_count: 0, updated_count: 0, skipped_count: 0, unmatched_count: 0, failed_count: 0,
  created_at: '2026-12-25T08:00:00Z', unmatched_sample_ids: [], failed_rows: [],
}
const address = () => screen.getByTestId('address')

it.each(['Export', 'Import Data'])('opens %s over the mounted list, keeping the filters, and Back closes it', async (name) => {
  const { list } = mockList()
  list.mockImplementation(async () => Response.json(listBody))
  const user = userEvent.setup()
  open('/samples?province=Bangkok', 'own_samples', true, true)
  const record = await screen.findByRole('link', { name: 'A+B' })
  await user.click(screen.getByRole('link', { name }))
  expect(address()).toHaveTextContent(/^\/samples\/(export|import)\?province=Bangkok$/)
  expect(record).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Back' }))
  expect(address()).toHaveTextContent('/samples?province=Bangkok')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'Import pop-up' })).not.toBeInTheDocument()
  // The same nodes, so the page was never remounted; Export asks the list once more, to count what it would download.
  expect(record).toBeInTheDocument()
  expect(list.mock.calls.filter(([url]) => url === '/api/v1/samples?province=Bangkok')).toHaveLength(name === 'Export' ? 2 : 1)
})

it('closes the export pop-up in place of its own entry and gives focus back to Export', async () => {
  mockList().list.mockImplementation(async () => Response.json(listBody))
  const user = userEvent.setup()
  open('/samples?province=Bangkok', 'own_samples', true)
  await screen.findByRole('link', { name: 'A+B' })
  const opener = screen.getByRole('link', { name: 'Export' })
  await user.click(opener)
  await user.click(screen.getByRole('button', { name: 'Close' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(opener).toHaveFocus()
  expect(address()).toHaveTextContent('/samples?province=Bangkok')
  await user.click(screen.getByRole('button', { name: 'Back' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

it.each([
  ['/samples/export?province=Bangkok', true, 'Export samples', /Records matching the current filters/],
  ['/samples/export?sample_id=A%2BB', true, 'Export this sample', /CSV/],
] as const)('opens the export pop-up from the address %s', async (path, canExport, title, radio) => {
  mockList().list.mockImplementation(async () => Response.json(listBody))
  open(path, 'own_samples', canExport)
  const dialog = within(screen.getByRole('dialog', { name: title }))
  expect(dialog.getByRole('radio', { name: radio })).toBeVisible()
  expect(await screen.findByRole('link', { name: 'A+B' })).toBeVisible()
})

it('says in the pop-up that the account may not export', () => {
  mockList().list.mockImplementation(async () => Response.json(listBody))
  open('/samples/export')
  expect(within(screen.getByRole('dialog')).getByRole('alert')).toHaveTextContent('You do not have permission to export samples.')
})

it.each(['sample_id=', 'sample_id=A&sample_id=B', 'sample_ids=A,B', 'status=bad'])('exports nothing for the unusable address %s', (query) => {
  mockList().list.mockImplementation(async () => Response.json(listBody))
  open('/samples/export?' + query, 'own_samples', true)
  expect(within(screen.getByRole('dialog')).getByRole('alert')).toHaveTextContent('The export filters are invalid.')
  expect(screen.queryByRole('button', { name: /Export as/ })).not.toBeInTheDocument()
})

it('keeps the pop-up open when the page number is past the end', async () => {
  mockList().list.mockImplementation(async (input) => Response.json({
    ...listBody, total: 30, page: Number(new URL(String(input), 'http://localhost').searchParams.get('page') ?? 1),
  }))
  open('/samples/export?page=9', 'own_samples', true)
  // The same pop-up, not a new one: a second one would flash and lose what was chosen in it.
  const popup = screen.getByRole('dialog', { name: 'Export samples' })
  await waitFor(() => expect(address()).toHaveTextContent('/samples/export?page=2'))
  expect(popup).toBeVisible()
})

function listPastLastPage(list: ReturnType<typeof mockList>['list']) {
  list.mockImplementation(async (input) => {
    const url = String(input)
    if (url.includes('/export')) {
      return new Response('Sample ID', { headers: { 'Content-Type': 'text/csv', 'Content-Disposition': 'attachment; filename="one.csv"' } })
    }
    return Response.json({
      ...listBody, total: 30, page: Number(new URL(url, 'http://localhost').searchParams.get('page') ?? 1),
    })
  })
}

it('keeps one-sample export when a page past the end is mended, and closing drops only that sample', async () => {
  const user = userEvent.setup()
  vi.stubGlobal('URL', class extends URL { static createObjectURL = () => 'blob:one'; static revokeObjectURL = () => undefined })
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
  const { list } = mockList()
  listPastLastPage(list)
  open('/samples/export?sample_id=DEV-MOCK-A-024&page=9', 'own_samples', true)
  const popup = screen.getByRole('dialog', { name: 'Export this sample' })
  await waitFor(() => expect(address()).toHaveTextContent('/samples/export?sample_id=DEV-MOCK-A-024&page=2'))
  expect(popup).toBeVisible()
  expect(within(popup).getByText('DEV-MOCK-A-024')).toBeVisible()
  expect(screen.queryByRole('dialog', { name: 'Export samples' })).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Export as CSV' }))
  await waitFor(() => expect(list).toHaveBeenCalledWith('/api/v1/samples/export?sample_id=DEV-MOCK-A-024&format=csv', expect.any(Object)))
  expect(list).not.toHaveBeenCalledWith('/api/v1/samples/export?format=csv', expect.any(Object))
  await user.click(screen.getByRole('button', { name: 'Close' }))
  expect(address().textContent).toBe('/samples?page=2')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

it('still refuses sample_ids when a page past the end is mended', async () => {
  const { list } = mockList()
  listPastLastPage(list)
  open('/samples/export?sample_ids=A,B&page=9&marker=first&marker=second', 'own_samples', true)
  await waitFor(() => expect(address().textContent).toMatch(/^\/samples\/export\?.*page=2/))
  const shown = new URL(address().textContent ?? '', 'http://localhost')
  expect(shown.searchParams.get('sample_ids')).toBe('A,B')
  expect(shown.searchParams.getAll('marker')).toEqual(['first', 'second'])
  expect(shown.searchParams.get('page')).toBe('2')
  expect(within(screen.getByRole('dialog')).getByRole('alert')).toHaveTextContent('The export filters are invalid.')
  expect(screen.queryByRole('button', { name: /Export as/ })).not.toBeInTheDocument()
})

it('keeps a line about the import after its pop-up closes, refreshes the list when it ends, and reopens on it', async () => {
  const { list } = mockList()
  let ended = false
  list.mockImplementation(async (input) => String(input) === '/api/v1/imports/12'
    ? Response.json(ended ? { ...job, status: 'completed', processed_rows: 40, created_count: 3 } : job)
    : Response.json(listBody))
  const listed = () => list.mock.calls.filter(([url]) => url === '/api/v1/samples').length
  const user = userEvent.setup()
  open('/samples/import', 'own_samples', false, true)
  await user.click(await screen.findByRole('button', { name: 'Send file' }))
  await user.click(screen.getByRole('button', { name: 'Close import' }))
  expect(await screen.findByText('10 of 40 rows handled')).toBeVisible()
  expect(listed()).toBe(1)
  ended = true
  expect(await screen.findByText('Import finished: batch.csv · Samples saved: 3', {}, { timeout: 3000 })).toBeVisible()
  await waitFor(() => expect(listed()).toBe(2))
  await user.click(screen.getByRole('link', { name: 'View import' }))
  expect(await screen.findByText('Job 12')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Close import' }))
  await user.click(screen.getByRole('link', { name: 'Import Data' }))
  expect(await screen.findByText('Job none')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Close import' }))
  await user.click(screen.getByRole('button', { name: 'Dismiss' }))
  expect(screen.queryByText(/^Import finished/)).not.toBeInTheDocument()
  expect(listed()).toBe(2)
})

it('keeps every status on the cards and tabs while the table shows one status', async () => {
  mockList().list.mockImplementation(async () => Response.json({ data: [sample], total: 3, page: 1, page_size: 25, status_counts }))
  open('/samples?status=completed')
  await screen.findByRole('link', { name: 'A+B' })
  const kpis = within(screen.getByRole('navigation', { name: 'Sample status summary' }))
  expect(kpis.getByRole('link', { name: /Total samples/ })).toHaveTextContent('Total samples10100%')
  expect(kpis.getByRole('link', { name: /Flagged/ })).toHaveTextContent('Flagged440%')
  const tabs = within(screen.getByRole('navigation', { name: 'Status' }))
  expect(tabs.getByRole('link', { name: /All samples/ })).toHaveTextContent('All samples10')
  expect(screen.getByRole('status')).toHaveTextContent('of 3 matching samples')
})

it('returns to the same filtered list after exporting one row', async () => {
  const user = userEvent.setup()
  const { list } = mockList()
  list.mockImplementation(async () => Response.json(listBody))
  open('/samples?province=Bangkok&status=completed', 'own_samples', true)
  await user.click(await screen.findByLabelText('More actions · A+B'))
  await user.click(screen.getByRole('link', { name: 'Export this sample' }))
  await user.click(within(screen.getByRole('dialog', { name: 'Export this sample' })).getByRole('button', { name: 'Close' }))
  expect(address().textContent).toBe('/samples?province=Bangkok&status=completed')
  expect(list).toHaveBeenLastCalledWith('/api/v1/samples?province=Bangkok&status=completed', expect.any(Object))
})

it('shows the current step below the status pill for every status but completed, skipping null and naming unknown steps', async () => {
  listOf(
    { ...sample, sample_id: 'ST-1', status: 'in_progress', process_state: 'preparing' },
    { ...sample, sample_id: 'ST-2', status: 'pending', process_state: 'registered' },
    { ...sample, sample_id: 'ST-3', status: 'in_progress', process_state: 'prepared' },
    { ...sample, sample_id: 'ST-4', status: 'flagged', process_state: 'analyzing' },
    { ...sample, sample_id: 'ST-5', status: 'in_progress', process_state: 'recorded' },
    { ...sample, sample_id: 'ST-6', status: 'completed', process_state: 'completed' },
    { ...sample, sample_id: 'ST-7', status: 'pending', process_state: null },
    { ...sample, sample_id: 'ST-8', status: 'in_progress', process_state: 'future_state' },
    { ...sample, sample_id: 'ST-9', status: 'in_progress' },
    { ...sample, sample_id: 'ST-0', status: 'in_progress', process_state: '', positive_toxin_count: 0 },
  )
  open('/samples')
  const pairs: [string, string, string][] = [
    ['ST-1', 'In progress', 'Preparing'],
    ['ST-2', 'Pending', 'Registered'],
    ['ST-3', 'In progress', 'Prepared'],
    ['ST-4', 'Flagged', 'Analyzing'],
    ['ST-5', 'In progress', 'Recorded'],
    ['ST-8', 'In progress', 'future_state'],
  ]
  await screen.findByRole('row', { name: /ST-0/ })
  for (const [id, statusLabel, stepLabel] of pairs) {
    const tr = within(screen.getByRole('row', { name: new RegExp(id) }))
    const pillText = tr.getByText(statusLabel)
    const pill = pillText.closest('.samples-status-pill')
    const step = tr.getByText(stepLabel)
    expect(step).toBeVisible()
    expect(step.closest('td')).toHaveClass('samples-status-cell')
    expect(step.parentElement).toHaveTextContent(`Current step: ${stepLabel}`)
    expect(step.previousElementSibling).toHaveClass('sr-only')
    expect(pill?.nextElementSibling).toBe(step.parentElement)
  }
  for (const [id, statusLabel] of [['ST-6', 'Completed'], ['ST-7', 'Pending'], ['ST-9', 'In progress'], ['ST-0', 'In progress']] as const) {
    const tr = within(screen.getByRole('row', { name: new RegExp(id) }))
    expect(tr.getAllByText(statusLabel)).toHaveLength(1)
    expect(tr.queryByText(/Current step/)).not.toBeInTheDocument()
    expect(tr.getByText(statusLabel).closest('td')).toHaveClass('samples-status-cell')
  }
  await userEvent.click(screen.getByLabelText('Customize view'))
  await userEvent.click(screen.getByRole('switch', { name: 'Toxins tested' }))
  await userEvent.click(screen.getByRole('switch', { name: 'Toxins detected' }))
  const firstCells = within(screen.getByRole('row', { name: /ST-1/ }))
  expect(firstCells.getByRole('cell', { name: '3' }).closest('td')).toHaveClass('samples-num-col')
  expect(firstCells.getByRole('cell', { name: '1' }).closest('td')).toHaveClass('samples-num-col')
  expect(firstCells.getByRole('cell', { name: '1' }).firstElementChild).toHaveClass('samples-positive-count')
  expect(within(screen.getByRole('row', { name: /ST-0/ })).getByRole('cell', { name: '0' }).firstElementChild).not.toHaveClass('samples-positive-count')
})

it('shows the current step in Thai with Thai screen-reader context and keeps process_state completed under a non-completed status', async () => {
  listOf(
    { ...sample, sample_id: 'TH-1', status: 'in_progress', process_state: 'preparing' },
    { ...sample, sample_id: 'TH-2', status: 'flagged', process_state: 'completed' },
  )
  open('/samples', 'own_samples', false, false, 'th')
  const first = within(await screen.findByRole('row', { name: /TH-1/ }))
  expect(first.getByText('กำลังดำเนินการ')).toBeVisible()
  const step = first.getByText('กำลังเตรียม')
  expect(step).toBeVisible()
  expect(step.parentElement).toHaveTextContent('ขั้นตอนปัจจุบัน: กำลังเตรียม')
  const second = within(screen.getByRole('row', { name: /TH-2/ }))
  expect(second.getByText('ต้องตรวจสอบ')).toBeVisible()
  expect(second.getByText('เสร็จสิ้น')).toBeVisible()
})

it('filters by Sample type with translated controls, raw URL codes, chips and links, and keeps it across opening a sample', async () => {
  const user = userEvent.setup()
  const { list } = mockList()
  list.mockImplementation(async () => Response.json({ data: [sample], total: 1, page: 1, page_size: 25, status_counts }))
  open('/samples?sample_type=field&sample_type=market', 'own_samples', true, true)
  await screen.findByRole('link', { name: 'A+B' })
  expect(list).toHaveBeenLastCalledWith('/api/v1/samples?sample_type=field&sample_type=market', expect.any(Object))
  expect(screen.getByLabelText('Sample type 2: Field, Market')).toHaveAccessibleName('Sample type 2: Field, Market')
  expect(screen.getByLabelText('Sample type 2: Field, Market')).toHaveTextContent(/^Sample type 2$/)
  expect(screen.getByText('Sample type: Field')).toBeVisible()
  expect(screen.getByText('Sample type: Market')).toBeVisible()
  expect(screen.getByRole('link', { name: 'A+B' })).toHaveAttribute('href', '/samples/detail?sample_id=A%2BB&sample_type=field&sample_type=market')
  expect(screen.getByRole('link', { name: 'Export' })).toHaveAttribute('href', '/samples/export?sample_type=field&sample_type=market')
  expect(screen.getByRole('link', { name: 'Import Data' })).toHaveAttribute('href', '/samples/import?sample_type=field&sample_type=market')

  await user.click(screen.getByRole('link', { name: 'A+B' }))
  expect(address()).toHaveTextContent('/samples/detail?sample_id=A%2BB&sample_type=field&sample_type=market')
  await user.click(screen.getByRole('button', { name: 'Back' }))
  expect(address()).toHaveTextContent(/^\/samples\?sample_type=field&sample_type=market$/)
  expect(await screen.findByLabelText('Sample type 2: Field, Market')).toBeInTheDocument()
  expect(screen.getByText('Sample type: Field')).toBeVisible()
  expect(screen.getByText('Sample type: Market')).toBeVisible()

  await user.click(screen.getByRole('button', { name: 'Remove filter: Sample type Market' }))
  await waitFor(() => expect(address()).toHaveTextContent(/^\/samples\?sample_type=field$/))
  expect(list).toHaveBeenLastCalledWith('/api/v1/samples?sample_type=field', expect.any(Object))
  await user.click(screen.getByRole('link', { name: 'Clear filters' }))
  await waitFor(() => expect(address()).toHaveTextContent(/^\/samples$/))
  expect(list).toHaveBeenLastCalledWith('/api/v1/samples', expect.any(Object))

  await user.click(await screen.findByLabelText('Sample type: All sample types'))
  await user.click(screen.getByRole('checkbox', { name: 'Field', hidden: true }))
  await user.click(screen.getByRole('checkbox', { name: 'Market', hidden: true }))
  await waitFor(() => expect(address()).toHaveTextContent(/^\/samples\?sample_type=field&sample_type=market$/))
  expect(list).toHaveBeenLastCalledWith('/api/v1/samples?sample_type=field&sample_type=market', expect.any(Object))
  expect(screen.queryByText(/แปลงเพาะปลูก/)).not.toBeInTheDocument()
})

it('labels the Sample type filter and its chips in Thai, also in the Export pop-up, and sends codes to the API', async () => {
  const user = userEvent.setup()
  const { list } = mockList()
  list.mockImplementation(async () => Response.json({ data: [sample], total: 1, page: 1, page_size: 25, status_counts }))
  open('/samples?sample_type=field', 'own_samples', true, false, 'th')
  await screen.findByRole('link', { name: 'A+B' })
  expect(screen.getByLabelText('ประเภทตัวอย่าง: แปลงเพาะปลูก')).toHaveTextContent(/^แปลงเพาะปลูก$/)
  expect(screen.getByText('ประเภทตัวอย่าง: แปลงเพาะปลูก')).toBeVisible()
  expect(list).toHaveBeenLastCalledWith('/api/v1/samples?sample_type=field', expect.any(Object))
  await user.click(screen.getByRole('link', { name: 'ส่งออก' }))
  expect(within(await screen.findByRole('dialog', { name: 'ส่งออกตัวอย่าง' })).getByText('ประเภทตัวอย่าง · แปลงเพาะปลูก')).toBeVisible()
})

it('treats an unknown sample_type in the address like an unknown status and still filters Sample type when locations fail', async () => {
  const { list, locations } = mockList()
  list.mockResolvedValue(Response.json({ data: [sample], total: 1, page: 1, page_size: 25, status_counts }))
  const bad = open('/samples?sample_type=bogus')
  expect(screen.getByRole('alert')).toHaveTextContent('Check the filters')
  expect(list).not.toHaveBeenCalled()
  bad.unmount()

  const badExport = open('/samples/export?sample_type=bogus', 'own_samples', true)
  expect(within(screen.getByRole('dialog')).getByRole('alert')).toHaveTextContent('The export filters are invalid.')
  badExport.unmount()
  list.mockClear()

  locations.mockResolvedValueOnce(Response.json({ code: 'SERVICE_UNAVAILABLE' }, { status: 503 }))
  const user = userEvent.setup()
  open('/samples')
  await screen.findByRole('link', { name: 'A+B' })
  expect(await screen.findByRole('button', { name: 'Retry loading locations' })).toBeVisible()
  await user.click(screen.getByLabelText('Sample type: All sample types'))
  await user.click(screen.getByRole('checkbox', { name: 'Market', hidden: true }))
  await waitFor(() => expect(list).toHaveBeenLastCalledWith('/api/v1/samples?sample_type=market', expect.any(Object)))
})

const bulkRows = (prefix: string, count: number, start = 1) =>
  Array.from({ length: count }, (_, i) => ({ ...sample, sample_id: `${prefix}-${start + i}` }))

function adminOpen(path = '/samples', canDelete = true) {
  return open(path, 'lab_all_samples', false, false, 'en', false, 'lab_all_samples', canDelete)
}

it('shows the checkbox column and bulk bar only to those who can delete and keeps Customize view unchanged', async () => {
  const user = userEvent.setup()
  const rows = bulkRows('A', 3)
  mockList().list.mockImplementation(async () => Response.json({ data: rows, total: 3, page: 1, page_size: 25, status_counts }))
  const viewer = adminOpen('/samples', false)
  await screen.findByText('Page 1 / 1')
  expect(screen.queryByRole('checkbox', { name: /Select/ })).not.toBeInTheDocument()
  expect(screen.getAllByRole('columnheader')).toHaveLength(8)
  expect(within(screen.getByRole('table', { name: 'Samples' })).queryByRole('checkbox')).not.toBeInTheDocument()
  viewer.unmount()

  adminOpen('/samples', true)
  await screen.findByText('Page 1 / 1')
  const table = within(screen.getByRole('table', { name: 'Samples' }))
  const headers = table.getAllByRole('columnheader')
  expect(headers).toHaveLength(8)
  expect(headers[0]).toHaveTextContent('Sample ID')
  expect(table.getByRole('checkbox', { name: 'Select all on this page' })).toBeVisible()
  expect(table.getByRole('rowheader', { name: 'A-1' })).toBeVisible()
  expect(table.getByRole('link', { name: 'A-1' })).toHaveAttribute('href', '/samples/detail?sample_id=A-1')
  expect(table.getAllByRole('checkbox')).toHaveLength(4)

  await user.click(screen.getByLabelText('Customize view'))
  expect(screen.getAllByRole('switch')).toHaveLength(13)
  expect(screen.queryByRole('switch', { name: /Select/ })).not.toBeInTheDocument()
  await user.click(screen.getByLabelText('Customize view'))

  await user.click(screen.getByRole('checkbox', { name: 'Select A-1' }))
  await user.click(screen.getByRole('checkbox', { name: 'Select A-3' }))
  expect(screen.getByText('2 selected')).toBeVisible()
  expect(screen.getByText('Showing 3 of 3 samples')).not.toBeVisible()
  expect(screen.getByText('Customize view')).not.toBeVisible()
  expect(screen.getByRole('button', { name: 'Delete selected' })).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Clear selection' }))
  expect(screen.queryByRole('button', { name: 'Delete selected' })).not.toBeInTheDocument()
  expect(screen.getByRole('checkbox', { name: 'Select A-1' })).not.toBeChecked()
})

type Person = ReturnType<typeof userEvent.setup>
it.each<[string, string, (user: Person) => Promise<void>]>([
  ['the next page', '?page=2', (user) => user.click(screen.getByRole('link', { name: 'Next page' }))],
  ['another page size', '?page_size=50', (user) => user.selectOptions(screen.getByRole('combobox', { name: 'Rows per page' }), '50')],
  ['a status tab', '?status=completed', (user) => user.click(within(screen.getByRole('navigation', { name: 'Status' })).getByRole('link', { name: /Completed/ }))],
  ['another order', '?sort=sample_id_asc', (user) => user.click(screen.getByRole('link', { name: /Sample ID · Sort by/ }))],
  ['a filter', '?food_feed_type=food', (user) => user.click(screen.getByRole('radio', { name: 'Food', hidden: true }))],
])('clears the selection on %s and does not bring it back with Back', async (_, query, change) => {
  const user = userEvent.setup()
  mockList().list.mockImplementation(async (input) => {
    const page = Number(new URL(String(input), 'http://localhost').searchParams.get('page') ?? 1)
    return Response.json({ data: bulkRows(`P${page}`, 3), total: 30, page, page_size: 25, status_counts })
  })
  adminOpen()
  await user.click(await screen.findByRole('checkbox', { name: 'Select P1-1' }))
  expect(screen.getByRole('button', { name: 'Delete selected' })).toBeVisible()

  await change(user)
  await waitFor(() => expect(address()).toHaveTextContent(`/samples${query}`))
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Delete selected' })).not.toBeInTheDocument())
  expect(await screen.findByRole('checkbox', { name: query === '?page=2' ? 'Select P2-1' : 'Select P1-1' })).not.toBeChecked()

  await user.click(screen.getByRole('button', { name: 'Back' }))
  await waitFor(() => expect(address().textContent).toBe('/samples'))
  expect(await screen.findByRole('checkbox', { name: 'Select P1-1' })).not.toBeChecked()
  expect(screen.queryByRole('button', { name: 'Delete selected' })).not.toBeInTheDocument()
})

it('keeps the choice while the export pop-up is opened and closed', async () => {
  const user = userEvent.setup()
  mockList().list.mockImplementation(async () => Response.json({ data: bulkRows('A', 3), total: 3, page: 1, page_size: 25, status_counts }))
  open('/samples', 'lab_all_samples', true, false, 'en', false, 'lab_all_samples', true)
  await user.click(await screen.findByRole('checkbox', { name: 'Select A-1' }))
  await user.click(screen.getByRole('link', { name: 'Export' }))
  const dialog = await screen.findByRole('dialog', { name: 'Export samples' })
  expect(screen.getByRole('checkbox', { name: 'Select A-1', hidden: true })).toBeChecked()
  await user.click(within(dialog).getByRole('button', { name: 'Close' }))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Export samples' })).not.toBeInTheDocument())
  expect(screen.getByRole('checkbox', { name: 'Select A-1' })).toBeChecked()
})

it('makes checkboxes do nothing while the next page loads with old rows still on screen', async () => {
  const user = userEvent.setup()
  let releasePage2: (response: Response) => void = () => undefined
  mockList().list.mockImplementation(async (input) => {
    const url = new URL(String(input), 'http://localhost')
    const page = Number(url.searchParams.get('page') ?? 1)
    if (page === 2) return new Promise<Response>((resolve) => { releasePage2 = resolve })
    return Response.json({ data: bulkRows('R', 25, 1), total: 30, page: 1, page_size: 25, status_counts })
  })
  adminOpen()
  await screen.findByRole('link', { name: 'R-1' })
  await user.click(screen.getByRole('checkbox', { name: 'Select R-1' }))
  await user.click(screen.getByRole('link', { name: 'Next page' }))

  const oldBox = await screen.findByRole('checkbox', { name: 'Select R-1' })
  await waitFor(() => expect(oldBox).toBeDisabled())
  expect(screen.getByText('R-1')).toBeVisible()
  expect(oldBox).not.toBeChecked()
  await user.click(oldBox)
  expect(oldBox).not.toBeChecked()

  releasePage2(Response.json({ data: bulkRows('R', 5, 26), total: 30, page: 2, page_size: 25, status_counts }))
  await screen.findByRole('link', { name: 'R-26' })
  await waitFor(() => expect(screen.getByRole('checkbox', { name: 'Select R-26' })).toBeEnabled())
})

it('drops chosen rows removed by a refetch without URL change and never rechecks them on return', async () => {
  const user = userEvent.setup()
  const rows = bulkRows('A', 2)
  const { list } = mockList()
  list.mockImplementation(async () => Response.json({ data: rows, total: 2, page: 1, page_size: 25, status_counts }))
  const { client } = adminOpen()
  await screen.findByRole('link', { name: 'A-1' })
  await user.click(screen.getByRole('checkbox', { name: 'Select A-1' }))
  await user.click(screen.getByRole('checkbox', { name: 'Select A-2' }))
  expect(screen.getByText('2 selected')).toBeVisible()

  list.mockImplementation(async () => Response.json({ data: [rows[1]], total: 1, page: 1, page_size: 25, status_counts }))
  await act(async () => { await client.invalidateQueries({ queryKey: ['sample-list'] }) })
  await screen.findByText('1 selected')
  expect(screen.queryByRole('checkbox', { name: 'Select A-1' })).not.toBeInTheDocument()
  expect(screen.getByRole('checkbox', { name: 'Select A-2' })).toBeChecked()

  list.mockImplementation(async () => Response.json({ data: rows, total: 2, page: 1, page_size: 25, status_counts }))
  await act(async () => { await client.invalidateQueries({ queryKey: ['sample-list'] }) })
  await screen.findByRole('checkbox', { name: 'Select A-1' })
  expect(screen.getByRole('checkbox', { name: 'Select A-1' })).not.toBeChecked()
  expect(screen.getByRole('checkbox', { name: 'Select A-2' })).toBeChecked()
  expect(screen.getByText('1 selected')).toBeVisible()
})

it('deletes on the current page and shows notice with focus while nothing is chosen', async () => {
  const user = userEvent.setup()
  const rows = bulkRows('A', 4)
  let deleted = false
  const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    if (input === '/api/v1/sample-deletions') {
      deleted = true
      return new Response(null, { status: 204 })
    }
    if (input === '/api/v1/sample-filter-options') {
      return Response.json({ locations: [], sub_types: [], toxins: [], provinces: [] })
    }
    const data = deleted ? rows.slice(2) : rows
    return Response.json({ data, total: data.length, page: 1, page_size: 25, status_counts: { ...status_counts, pending: data.length } })
  })
  const { client } = adminOpen()
  const invalidate = vi.spyOn(client, 'invalidateQueries')
  await screen.findByRole('link', { name: 'A-1' })
  await user.click(screen.getByRole('checkbox', { name: 'Select A-1' }))
  await user.click(screen.getByRole('checkbox', { name: 'Select A-2' }))
  await user.click(screen.getByRole('button', { name: 'Delete selected' }))
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete selected' }))

  const notice = await screen.findByText('2 samples were deleted.')
  await waitFor(() => expect(notice).toHaveFocus())
  expect(document.activeElement).not.toBe(document.body)
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  await waitFor(() => expect(screen.queryByRole('checkbox', { name: 'Select A-1' })).not.toBeInTheDocument())
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ['sample-list'], refetchType: 'active' })
  const post = fetchMock.mock.calls.find(([path]) => path === '/api/v1/sample-deletions')
  expect(initBody(post?.[1])).toBe(JSON.stringify({ sample_ids: ['A-1', 'A-2'] }))
})

function initBody(init: RequestInit | undefined) {
  return typeof init?.body === 'string' ? init.body : String(init?.body)
}

it('when the last page becomes empty, shows the page before and keeps focus on the notice, not body', async () => {
  const user = userEvent.setup()
  let deleted = false
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    if (input === '/api/v1/sample-deletions') {
      deleted = true
      return new Response(null, { status: 204 })
    }
    if (input === '/api/v1/sample-filter-options') {
      return Response.json({ locations: [], sub_types: [], toxins: [], provinces: [] })
    }
    const url = new URL(String(input), 'http://localhost')
    const page = Number(url.searchParams.get('page') ?? 1)
    const total = deleted ? 25 : 26
    const data = page === 2 ? (deleted ? [] : bulkRows('A', 1, 26)) : bulkRows('A', 25, 1)
    return Response.json({ data, total, page, page_size: 25, status_counts: { ...status_counts, pending: total } })
  })
  adminOpen('/samples?page=2')
  await screen.findByRole('link', { name: 'A-26' })
  await user.click(screen.getByRole('checkbox', { name: 'Select A-26' }))
  await user.click(screen.getByRole('button', { name: 'Delete selected' }))
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete selected' }))

  await screen.findByText('Page 1 / 1')
  await screen.findByRole('link', { name: 'A-1' })
  const notice = screen.getByText('1 sample was deleted.')
  await waitFor(() => expect(notice).toHaveFocus())
  expect(document.activeElement).not.toBe(document.body)
  expect(screen.queryByRole('checkbox', { name: 'Select A-26' })).not.toBeInTheDocument()
})

it('offers an assistant edit for their own row and import from the list without row selection', async () => {
  const { list } = mockList()
  const data = [sample, { ...sample, sample_id: 'OTHER', recorded_by_id: 8 }, { ...sample, sample_id: 'UNASSIGNED', recorded_by_id: null }]
  list.mockImplementation(async () => Response.json({ data, total: data.length, page: 1, page_size: 25, status_counts }))
  const addressQuery = '?sort=sample_id_desc&province=Bangkok%20'
  open('/samples' + addressQuery, 'lab_all_samples', true, true, 'en', true, 'own_samples')
  const user = userEvent.setup()
  const ownMenu = await screen.findByLabelText('More actions · A+B')
  await user.click(ownMenu)
  expect(screen.getByRole('link', { name: 'Edit' })).toHaveAttribute('href', '/samples/edit?sample_id=A%2BB&province=Bangkok&sort=sample_id_desc')
  await user.click(ownMenu)
  const otherRow = within(screen.getByRole('row', { name: /OTHER/ }))
  await user.click(otherRow.getByLabelText('More actions · OTHER'))
  expect(otherRow.getByRole('link', { name: 'Export this sample' })).toBeVisible()
  expect(otherRow.queryByRole('link', { name: 'Edit' })).not.toBeInTheDocument()
  const unassignedRow = within(screen.getByRole('row', { name: /UNASSIGNED/ }))
  await user.click(unassignedRow.getByLabelText('More actions · UNASSIGNED'))
  expect(unassignedRow.getByRole('link', { name: 'Export this sample' })).toBeVisible()
  expect(unassignedRow.queryByRole('link', { name: 'Edit' })).not.toBeInTheDocument()

  const table = screen.getByRole('table', { name: 'Samples' })
  expect(within(table).queryByRole('checkbox')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Delete selected' })).not.toBeInTheDocument()
  await user.click(screen.getByRole('link', { name: 'Import Data' }))
  expect(await screen.findByRole('region', { name: 'Import pop-up' })).toBeVisible()
  expect(screen.getByTestId('address')).toHaveTextContent('/samples/import?province=Bangkok&sort=sample_id_desc')
  await user.click(screen.getByRole('button', { name: 'Close import' }))
  expect(screen.queryByRole('region', { name: 'Import pop-up' })).not.toBeInTheDocument()
  expect(screen.getByTestId('address')).toHaveTextContent('/samples?province=Bangkok&sort=sample_id_desc')
  expect(within(table).queryByRole('checkbox')).not.toBeInTheDocument()
})

it('says the samples could not be loaded when a filter runs with the network down, then loads the new filter when the network returns', async () => {
  const user = userEvent.setup()
  const { list } = mockList()
  let offline = false
  list.mockImplementation(async (input) => {
    if (offline) throw new TypeError('Failed to fetch')
    const url = new URL(String(input), 'http://localhost')
    const id = url.searchParams.get('food_feed_type') === 'feed' ? 'Feed-1' : 'A+B'
    return Response.json({ data: [{ ...sample, sample_id: id }], total: 1, page: 1, page_size: 25, status_counts })
  })
  open('/samples')
  await screen.findByRole('link', { name: 'A+B' })
  offline = true
  onlineManager.setOnline(false)
  await user.click(screen.getByRole('radio', { name: 'Animal feed', hidden: true }))
  const alert = await screen.findByRole('alert', {}, { timeout: 2000 })
  expect(alert).toHaveTextContent('Could not load the samples.')
  expect(within(alert).getByRole('button', { name: 'Retry' })).toBeVisible()
  expect(screen.queryByText('Updating samples…')).not.toBeInTheDocument()
  expect(screen.queryByRole('rowheader', { name: 'A+B' })).not.toBeInTheDocument()

  offline = false
  onlineManager.setOnline(true)
  expect(await screen.findByRole('link', { name: 'Feed-1' })).toBeVisible()
  expect(screen.queryByRole('rowheader', { name: 'A+B' })).not.toBeInTheDocument()
})

it('asks the list for recorded_by=me and can show the recorder name from Customize view', async () => {
  const user = userEvent.setup()
  const request = mockList().list
  request.mockImplementation(async () => Response.json({
    data: [{ ...sample, recorded_by_name: 'Researcher A' }],
    total: 1, page: 1, page_size: 25, status_counts,
  }))
  open('/samples?recorded_by=me')
  await screen.findByRole('row', { name: /A\+B/ })
  expect(request).toHaveBeenCalledWith('/api/v1/samples?recorded_by=me', expect.any(Object))
  expect(screen.getByLabelText('Recorded by: Recorded by me')).toBeVisible()
  expect(screen.getByText('Recorded by: Me')).toBeVisible()
  const table = within(screen.getByRole('table'))
  expect(table.queryByRole('columnheader', { name: 'Recorded by' })).not.toBeInTheDocument()
  await user.click(screen.getByLabelText('Customize view'))
  await user.click(screen.getByRole('switch', { name: 'Recorded by' }))
  expect(table.getByRole('columnheader', { name: 'Recorded by' })).toBeVisible()
  expect(table.getByRole('cell', { name: 'Researcher A' })).toBeVisible()
})

it('shows Not specified when a visible recorder name is missing', async () => {
  const user = userEvent.setup()
  mockList().list.mockImplementation(async () => Response.json({
    data: [{ ...sample, collection_date: '2026-05-02', recorded_by_name: null }],
    total: 1, page: 1, page_size: 25, status_counts,
  }))
  open('/samples')
  await screen.findByRole('row', { name: /A\+B/ })
  await user.click(screen.getByLabelText('Customize view'))
  await user.click(screen.getByRole('switch', { name: 'Recorded by' }))
  expect(within(screen.getByRole('table')).getByRole('cell', { name: 'Not specified' })).toBeVisible()
})

it('normalizes the list address when closing a directly opened import', async () => {
  mockList().list.mockImplementation(async () => Response.json(listBody))
  open('/samples/import?province=Bangkok%20', 'own_samples', false, true)
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: 'Close import' }))
  expect(screen.queryByRole('region', { name: 'Import pop-up' })).not.toBeInTheDocument()
  expect(address().textContent).toBe('/samples?province=Bangkok+')
  await user.click(screen.getByRole('button', { name: 'Back' }))
  expect(screen.queryByRole('region', { name: 'Import pop-up' })).not.toBeInTheDocument()
})

const loadedList = { data: [sample], total: 1, page: 1, page_size: 25, status_counts }
const reloadList = (client: ReturnType<typeof open>['client']) => act(async () => { await client.refetchQueries({ queryKey: ['sample-list'] }) })

it('keeps the loaded samples when loading them again fails, and retries', async () => {
  const { list } = mockList()
  list.mockResolvedValueOnce(Response.json(loadedList))
  const { client } = open('/samples', 'lab_all_samples', false, false, 'en', false, 'lab_all_samples', true)
  await userEvent.click(await screen.findByRole('checkbox', { name: `Select ${sample.sample_id}` }))
  list.mockResolvedValueOnce(Response.json({ code: 'SERVICE_UNAVAILABLE' }, { status: 503 }))
  await reloadList(client)
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the samples.')
  const table = screen.getByRole('table', { name: 'Samples' })
  expect(screen.getByRole('alert').compareDocumentPosition(table)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  expect(screen.getByRole('checkbox', { name: `Select ${sample.sample_id}` })).toBeChecked()
  expect(screen.getByText('Showing 1 of 1 samples')).toBeInTheDocument()
  expect(within(screen.getByRole('navigation', { name: 'Status' })).getByRole('link', { name: /^All samples/ })).toHaveTextContent('All samples10')
  list.mockResolvedValueOnce(Response.json(loadedList))
  await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
  await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
  expect(screen.getByRole('table', { name: 'Samples' })).toBe(table)
})

it.each([401, 403])('takes the loaded samples away when loading them again answers %i', async (status) => {
  const { list } = mockList()
  list.mockResolvedValueOnce(Response.json(loadedList))
  const { client } = open('/samples')
  await screen.findByRole('table', { name: 'Samples' })
  list.mockResolvedValueOnce(Response.json({ code: 'X' }, { status }))
  await reloadList(client)
  expect(await screen.findByRole('alert')).toBeVisible()
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
  expect(screen.queryByText(/^Showing/)).not.toBeInTheDocument()
  expect(within(screen.getByRole('navigation', { name: 'Status' })).getByRole('link', { name: /^All samples/ })).toHaveTextContent(/^All samples$/)
})

it('shows no rows of the old filter when the new one fails to load', async () => {
  const { list } = mockList()
  list.mockResolvedValueOnce(Response.json(loadedList))
  open('/samples')
  await screen.findByRole('table', { name: 'Samples' })
  list.mockResolvedValueOnce(Response.json({ code: 'SERVICE_UNAVAILABLE' }, { status: 503 }))
  await userEvent.click(within(screen.getByRole('navigation', { name: 'Status' })).getByRole('link', { name: /^Completed/ }))
  expect(await screen.findByRole('alert')).toBeVisible()
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
  expect(screen.queryByText(/^Showing/)).not.toBeInTheDocument()
})

it('does not bring the rows of an earlier filter back once the access is refused', async () => {
  const { list } = mockList()
  list.mockResolvedValueOnce(Response.json(loadedList))
  const { client } = open('/samples')
  await screen.findByRole('table', { name: 'Samples' })
  // Fresh for long: only the refusal makes the first address ask again.
  client.setQueryDefaults(['sample-list'], { staleTime: Infinity })
  const status = (name: RegExp) => within(screen.getByRole('navigation', { name: 'Status' })).getByRole('link', { name })
  list.mockResolvedValueOnce(Response.json({ code: 'INSUFFICIENT_PERMISSION' }, { status: 403 }))
  await userEvent.click(status(/^Completed/))
  expect(await screen.findByRole('alert')).toBeVisible()
  list.mockReturnValue(new Promise(() => undefined))
  await userEvent.click(status(/^Flagged/))
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
  await userEvent.click(status(/^All/))
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
  expect(list).toHaveBeenCalledTimes(4)
})

async function reloadOptions(client: ReturnType<typeof open>['client']) {
  await act(async () => { await client.refetchQueries({ queryKey: ['sample-filter-options'] }) })
  await act(async () => { await new Promise((resolve) => { setTimeout(resolve) }) })
}

it('keeps the loaded locations when loading them again fails', async () => {
  const { list, locations } = mockList()
  list.mockImplementation(async () => Response.json(loadedList))
  const { client } = open('/samples')
  await screen.findByRole('table', { name: 'Samples' })
  expect(await screen.findByRole('checkbox', { name: 'Chiang Mai', hidden: true })).toBeInTheDocument()
  expect(screen.getByLabelText('Region: All regions')).toBeEnabled()
  expect(screen.getByLabelText('Province: All provinces')).toBeEnabled()
  expect(screen.getByLabelText('Variety: All varieties')).toBeEnabled()
  locations.mockResolvedValueOnce(Response.json({ code: 'SERVICE_UNAVAILABLE' }, { status: 503 }))
  await reloadOptions(client)
  expect(locations).toHaveBeenCalledTimes(2)
  await expect(locations.mock.results[1]?.value).resolves.toMatchObject({ status: 503 })
  expect(screen.getByRole('checkbox', { name: 'Chiang Mai', hidden: true })).toBeInTheDocument()
  expect(screen.getByRole('checkbox', { name: 'Rice', hidden: true })).toBeInTheDocument()
  expect(screen.getByLabelText('Region: All regions')).toBeEnabled()
  expect(screen.getByLabelText('Province: All provinces')).toBeEnabled()
  expect(screen.getByLabelText('Variety: All varieties')).toBeEnabled()
  expect(screen.queryByText('Could not load locations.')).not.toBeInTheDocument()
})

it.each([401, 403])('takes the loaded locations away when loading them again answers %i', async (status) => {
  const { list, locations } = mockList()
  list.mockImplementation(async () => Response.json(loadedList))
  const { client } = open('/samples')
  await screen.findByRole('table', { name: 'Samples' })
  expect(await screen.findByRole('checkbox', { name: 'Chiang Mai', hidden: true })).toBeInTheDocument()
  locations.mockResolvedValueOnce(Response.json({ code: 'X' }, { status }))
  await reloadOptions(client)
  expect(locations).toHaveBeenCalledTimes(2)
  await expect(locations.mock.results[1]?.value).resolves.toMatchObject({ status })
  expect(await screen.findByText('Could not load locations.')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Region: All regions' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Province: All provinces' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Variety: All varieties' })).toBeDisabled()
  expect(screen.queryByRole('checkbox', { name: 'Chiang Mai', hidden: true })).not.toBeInTheDocument()
})

it.each([401, 403])('keeps the locations away after %i even when Retry answers 503', async (status) => {
  const { list, locations } = mockList()
  list.mockImplementation(async () => Response.json(loadedList))
  const { client } = open('/samples')
  await screen.findByRole('table', { name: 'Samples' })
  expect(await screen.findByRole('checkbox', { name: 'Chiang Mai', hidden: true })).toBeInTheDocument()
  locations.mockResolvedValueOnce(Response.json({ code: 'X' }, { status }))
  await reloadOptions(client)
  expect(locations).toHaveBeenCalledTimes(2)
  await expect(locations.mock.results[1]?.value).resolves.toMatchObject({ status })
  expect(await screen.findByText('Could not load locations.')).toBeVisible()
  locations.mockResolvedValueOnce(Response.json({ code: 'SERVICE_UNAVAILABLE' }, { status: 503 }))
  await userEvent.click(screen.getByRole('button', { name: 'Retry loading locations' }))
  await waitFor(() => expect(locations).toHaveBeenCalledTimes(3))
  await act(async () => { await new Promise((resolve) => { setTimeout(resolve) }) })
  expect(locations).toHaveBeenCalledTimes(3)
  await expect(locations.mock.results[2]?.value).resolves.toMatchObject({ status: 503 })
  expect(screen.getByText('Could not load locations.')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Region: All regions' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Province: All provinces' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Variety: All varieties' })).toBeDisabled()
  expect(screen.queryByRole('checkbox', { name: 'Chiang Mai', hidden: true })).not.toBeInTheDocument()
  expect(screen.queryByRole('checkbox', { name: 'Rice', hidden: true })).not.toBeInTheDocument()
})
