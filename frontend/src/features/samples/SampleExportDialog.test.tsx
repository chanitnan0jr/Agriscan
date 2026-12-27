import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import { SampleExportDialog } from './SampleExportDialog'

type Options = { scope?: 'own_samples' | 'lab_all_samples'; canExport?: boolean; sampleId?: string; criteria?: null }

function open(query = '', { scope = 'lab_all_samples', canExport = true, sampleId, criteria }: Options = {}) {
  const onClose = vi.fn()
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <MemoryRouter>
      <LocaleProvider>
        <QueryClientProvider client={client}>
          <Routes>
            <Route element={<Outlet context={{ token: 'export-token', scope, canExport, signInAgain: vi.fn() }} />}>
              <Route path="/" element={<SampleExportDialog criteria={criteria === null ? null : new URLSearchParams(query)} sampleId={sampleId} onClose={onClose} />} />
            </Route>
          </Routes>
        </QueryClientProvider>
      </LocaleProvider>
    </MemoryRouter>,
  )
  return { onClose, user: userEvent.setup() }
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function mockApi(total: number | 'error') {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input)
    if (url.includes('/samples/export')) return Response.json({}, { status: 404 })
    if (total === 'error') return Response.json({}, { status: 500 })
    return Response.json({ data: [], total, page: 1, page_size: 25, status_counts: { pending: 0, in_progress: 0, completed: 0, flagged: 0 } })
  })
}

const listCalls = (request: ReturnType<typeof mockApi>) => request.mock.calls.map(([url]) => String(url)).filter((url) => !url.includes('/export'))

it('counts and exports the recorded_by=me filter with the other current filters', async () => {
  const request = mockApi(2)
  const { user } = open('recorded_by=me&province=Bangkok')
  expect(await screen.findByText('2 records')).toBeVisible()
  expect(listCalls(request)).toEqual(['/api/v1/samples?recorded_by=me&province=Bangkok'])
  expect(within(screen.getByRole('list', { name: 'Active filters' })).getByText('Recorded by · Me')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Export as CSV' }))
  expect(request).toHaveBeenLastCalledWith('/api/v1/samples/export?recorded_by=me&province=Bangkok&format=csv', expect.any(Object))
})

it('opens as a pop-up on the current filters, shows their count, and lets the user switch records and format', async () => {
  const request = mockApi(7)
  const { user, onClose } = open('province=Bangkok&status=in_analysis&sort=sample_id_asc&page=2&page_size=50')
  const dialog = screen.getByRole('dialog', { name: 'Export samples' })
  expect(within(dialog).getByRole('heading', { name: 'Export samples' })).toHaveFocus()
  expect(within(dialog).getByText(/written as "<LOD"/)).toBeVisible()
  const filtered = screen.getByRole('radio', { name: /Records matching the current filters/ })
  const all = screen.getByRole('radio', { name: /All records in my scope/ })
  expect(filtered).toBeChecked()
  expect(all).not.toBeChecked()
  expect(screen.getByText('Every sample in the laboratory.')).toBeVisible()
  expect(await screen.findByText('7 records')).toBeVisible()
  expect(listCalls(request)).toEqual(['/api/v1/samples?province=Bangkok&status=in_analysis'])
  const chips = within(screen.getByRole('list', { name: 'Active filters' }))
  expect(chips.getByText('Province · Bangkok')).toBeVisible()
  expect(chips.getByText('Status · In analysis')).toBeVisible()
  await user.click(screen.getByRole('radio', { name: /Excel \(\.xlsx\)/ }))
  await user.click(screen.getByRole('button', { name: 'Export as Excel (XLSX)' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('No samples match these filters.')
  expect(request).toHaveBeenLastCalledWith('/api/v1/samples/export?province=Bangkok&status=in_analysis&sort=sample_id_asc&format=xlsx', expect.any(Object))
  await user.click(all)
  expect(filtered).not.toBeChecked()
  expect(screen.queryByRole('list', { name: 'Active filters' })).not.toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: /CSV/ }))
  await user.click(screen.getByRole('button', { name: 'Export as CSV' }))
  await waitFor(() => expect(request).toHaveBeenLastCalledWith('/api/v1/samples/export?format=csv', expect.any(Object)))
  expect(listCalls(request)).toContain('/api/v1/samples')
  await user.click(filtered)
  expect(filtered).toBeChecked()
  expect(onClose).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Close' }))
  expect(onClose).toHaveBeenCalledOnce()
})

it('names the file it saved', async () => {
  vi.stubGlobal('URL', class extends URL { static createObjectURL = vi.fn(() => 'blob:x'); static revokeObjectURL = vi.fn() })
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => String(input).includes('/export')
    ? new Response('data', { headers: { 'Content-Type': 'text/csv', 'Content-Disposition': 'attachment; filename="lab.csv"' } })
    : Response.json({}, { status: 500 }))
  const { user } = open()
  await user.click(screen.getByRole('button', { name: 'Export as CSV' }))
  expect(await screen.findByText('File downloaded: lab.csv')).toBeVisible()
})

it('explains why filters are unavailable and counts the whole scope without them', async () => {
  const request = mockApi(26)
  open('', { scope: 'own_samples' })
  expect(screen.getByRole('radio', { name: /Records matching the current filters/ })).toBeDisabled()
  expect(screen.getByText('No filters are set. Apply filters on the Samples page to export a subset.')).toBeVisible()
  expect(screen.getByRole('radio', { name: /All records in my scope/ })).toBeChecked()
  expect(screen.getByText('Every sample recorded by you.')).toBeVisible()
  expect(screen.queryByRole('list', { name: 'Active filters' })).not.toBeInTheDocument()
  expect(await screen.findByText('26 records')).toBeVisible()
  expect(listCalls(request)).toEqual(['/api/v1/samples'])
})

it('disables the download and explains when the selection has no records', async () => {
  mockApi(0)
  open('province=Nowhere')
  expect(await screen.findByText('0 records')).toBeVisible()
  expect(screen.getByText('Nothing to export with this selection.')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Export as CSV' })).toBeDisabled()
})

it('keeps the download available when the count cannot be loaded', async () => {
  const request = mockApi('error')
  open('province=Bangkok')
  expect(await screen.findByText('Count unavailable')).toBeVisible()
  expect(screen.queryByText('Nothing to export with this selection.')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Export as CSV' })).toBeEnabled()
  expect(request).toHaveBeenCalledOnce()
})

it('keeps non-default sorting for the current selection even without filters', async () => {
  const request = mockApi(3)
  const { user } = open('sort=sample_id_asc&page=2')
  expect(screen.getByRole('radio', { name: /All records in the current sort order/ })).toBeChecked()
  expect(screen.queryByRole('list', { name: 'Active filters' })).not.toBeInTheDocument()
  expect(await screen.findByText('3 records')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Export as CSV' }))
  expect(request).toHaveBeenLastCalledWith('/api/v1/samples/export?sort=sample_id_asc&format=csv', expect.any(Object))
})

it('counts, lists and downloads every value of a repeated filter', async () => {
  const request = mockApi(2)
  const { user } = open('province=Bangkok&province=Chiang+Mai&page=2')
  const chips = within(screen.getByRole('list', { name: 'Active filters' }))
  expect(chips.getByText('Province · Bangkok')).toBeVisible()
  expect(chips.getByText('Province · Chiang Mai')).toBeVisible()
  expect(await screen.findByText('2 records')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Export as CSV' }))
  expect(request).toHaveBeenLastCalledWith('/api/v1/samples/export?province=Bangkok&province=Chiang+Mai&format=csv', expect.any(Object))
})

it('shows sample_type chips in words and sends sample_type codes to the count and export requests', async () => {
  const request = mockApi(2)
  const { user } = open('sample_type=field&sample_type=market&page=2')
  const chips = within(screen.getByRole('list', { name: 'Active filters' }))
  expect(chips.getByText('Sample type · Field')).toBeVisible()
  expect(chips.getByText('Sample type · Market')).toBeVisible()
  expect(await screen.findByText('2 records')).toBeVisible()
  expect(listCalls(request)).toEqual(['/api/v1/samples?sample_type=field&sample_type=market'])
  await user.click(screen.getByRole('button', { name: 'Export as CSV' }))
  await waitFor(() => expect(request).toHaveBeenLastCalledWith('/api/v1/samples/export?sample_type=field&sample_type=market&format=csv', expect.any(Object)))
})

it('exports only the given sample, offering the format alone and counting nothing', async () => {
  const id = 'ข้าว/A+B,2569'
  const request = mockApi(9)
  const { user } = open('province=Chiang+Mai', { sampleId: id })
  expect(screen.getByRole('dialog', { name: 'Export this sample' })).toHaveTextContent(id)
  expect(screen.queryByRole('group', { name: 'Records to export' })).not.toBeInTheDocument()
  expect(screen.getByRole('group', { name: 'File format' })).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Export as CSV' }))
  expect(await screen.findByRole('alert')).toBeVisible()
  expect(request).toHaveBeenCalledExactlyOnceWith('/api/v1/samples/export?' + new URLSearchParams({ sample_id: id, format: 'csv' }), expect.any(Object))
})

it('offers nothing to download for unusable filters', () => {
  const request = mockApi(1)
  open('', { criteria: null })
  expect(screen.getByRole('alert')).toHaveTextContent('The export filters are invalid.')
  expect(screen.queryByRole('button', { name: /Export as/ })).not.toBeInTheDocument()
  expect(request).not.toHaveBeenCalled()
})

it('only says so to an account that may not export', () => {
  const request = mockApi(1)
  open('province=Bangkok', { canExport: false })
  expect(screen.getByRole('alert')).toHaveTextContent('You do not have permission to export samples.')
  expect(screen.queryByRole('radio')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /Export as/ })).not.toBeInTheDocument()
  expect(request).not.toHaveBeenCalled()
})
