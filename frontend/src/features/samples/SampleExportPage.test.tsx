import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import { AuthContext, type AuthContextValue } from '../auth/auth'
import SampleExportPage from './SampleExportPage'
import { EXPORT_SAMPLES_ACTION, SamplesBoundary, VIEW_SAMPLES_ACTION } from './SamplesBoundary'

function open(query = '', canView = true) {
  const auth: AuthContextValue = {
    session: {
      accessToken: 'export-token', expiresIn: 100,
      user: { id: 10, email: 'a@example.invalid', name: 'Researcher A', role: 'researcher', must_change_password: false },
      permissions: canView
        ? [{ action: EXPORT_SAMPLES_ACTION, data_scope: 'lab_all_samples' }, { action: VIEW_SAMPLES_ACTION, data_scope: 'lab_all_samples' }]
        : [{ action: EXPORT_SAMPLES_ACTION, data_scope: 'own_samples' }],
    },
    initializing: false, login: vi.fn(), logout: vi.fn(), forgetSession: vi.fn(), replaceSession: () => undefined, renameUser: () => undefined,
    can: (action) => action === EXPORT_SAMPLES_ACTION || (canView && action === VIEW_SAMPLES_ACTION),
  }
  return render(
    <MemoryRouter initialEntries={['/samples/export' + query]}>
      <LocaleProvider>
        <AuthContext value={auth}>
          <Routes>
            <Route element={<SamplesBoundary action={EXPORT_SAMPLES_ACTION} onOpenSignIn={vi.fn()} />}>
              <Route path="/samples/export" element={<SampleExportPage />} />
            </Route>
          </Routes>
        </AuthContext>
      </LocaleProvider>
    </MemoryRouter>,
  )
}

afterEach(() => vi.restoreAllMocks())

function mockApi(total: number | 'error') {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input)
    if (url.includes('/samples/export')) return Response.json({}, { status: 404 })
    if (total === 'error') return Response.json({}, { status: 500 })
    return Response.json({ data: [], total, page: 1, page_size: 25, status_counts: { pending: 0, in_progress: 0, completed: 0, flagged: 0 } })
  })
}

const listCalls = (request: ReturnType<typeof mockApi>) => request.mock.calls.map(([url]) => String(url)).filter((url) => !url.includes('/export'))

it('defaults to the current filters, shows their count, and lets the user switch scope and format', async () => {
  const request = mockApi(7)
  const user = userEvent.setup()
  open('?province=Bangkok&status=in_analysis&page=2&page_size=50&sort=sample_id_asc')
  expect(screen.getByText('All lab samples')).toBeVisible()
  expect(screen.getByRole('link', { name: 'Back to samples' }))
    .toHaveAttribute('href', '/samples?province=Bangkok&status=in_analysis&sort=sample_id_asc&page=2&page_size=50')
  const filtered = screen.getByRole('radio', { name: /Records matching the current filters/ })
  const all = screen.getByRole('radio', { name: /All records in my scope/ })
  expect(filtered).toBeChecked()
  expect(all).not.toBeChecked()
  const summary = within(screen.getByRole('complementary', { name: 'Summary' }))
  expect(await summary.findByText('7 records')).toBeVisible()
  expect(listCalls(request)).toEqual(['/api/v1/samples?province=Bangkok&status=in_analysis'])
  const chips = within(screen.getByRole('list', { name: 'Active filters' }))
  expect(chips.getByText('Province · Bangkok')).toBeVisible()
  expect(chips.getByText('Status · In analysis')).toBeVisible()
  expect(summary.getByText('CSV')).toBeVisible()
  await user.click(screen.getByRole('radio', { name: /Excel \(\.xlsx\)/ }))
  expect(summary.getByText('Excel (.xlsx)')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Export as Excel (XLSX)' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('No samples match these filters.')
  expect(request).toHaveBeenLastCalledWith('/api/v1/samples/export?province=Bangkok&status=in_analysis&sort=sample_id_asc&format=xlsx', expect.any(Object))
  await user.click(all)
  expect(filtered).not.toBeChecked()
  expect(screen.queryByRole('list', { name: 'Active filters' })).not.toBeInTheDocument()
  expect(summary.getByText('All records in my scope')).toBeVisible()
  await user.click(screen.getByRole('radio', { name: /CSV/ }))
  await user.click(screen.getByRole('button', { name: 'Export as CSV' }))
  await waitFor(() => expect(request).toHaveBeenLastCalledWith('/api/v1/samples/export?format=csv', expect.any(Object)))
  expect(listCalls(request)).toContain('/api/v1/samples')
  await user.click(filtered)
  expect(filtered).toBeChecked()
})

it('supports an export-only user: no count request, no back link, and explains why filters are unavailable', () => {
  const request = mockApi(7)
  open('', false)
  expect(screen.getByRole('heading', { name: 'Export samples' })).toBeVisible()
  expect(screen.getByText('My samples')).toBeVisible()
  expect(screen.queryByRole('link', { name: 'Back to samples' })).not.toBeInTheDocument()
  const filtered = screen.getByRole('radio', { name: /Records matching the current filters/ })
  expect(filtered).toBeDisabled()
  expect(screen.getByText('No filters are set. Apply filters on the Samples page to export a subset.')).toBeVisible()
  expect(screen.getByRole('radio', { name: /All records in my scope/ })).toBeChecked()
  expect(screen.getByText('Every sample recorded by you.')).toBeVisible()
  expect(screen.queryByText('Records to export', { selector: 'dt' })).not.toBeInTheDocument()
  expect(request).not.toHaveBeenCalled()
})

it('shows the unfiltered count with the filter option disabled when the viewer can list samples', async () => {
  const request = mockApi(26)
  open('')
  expect(await screen.findByText('26 records')).toBeVisible()
  expect(screen.getByRole('radio', { name: /Records matching the current filters/ })).toBeDisabled()
  expect(screen.queryByRole('list', { name: 'Active filters' })).not.toBeInTheDocument()
  expect(listCalls(request)).toEqual(['/api/v1/samples'])
})

it('disables the download and explains when the selection has no records', async () => {
  mockApi(0)
  open('?province=Nowhere')
  expect(await screen.findByText('0 records')).toBeVisible()
  expect(screen.getByRole('status')).toHaveTextContent('Nothing to export with this selection.')
  expect(screen.getByRole('button', { name: 'Export as CSV' })).toBeDisabled()
})

it('keeps the download available when the count cannot be loaded', async () => {
  const request = mockApi('error')
  open('?province=Bangkok')
  expect(await screen.findByText('Count unavailable')).toBeVisible()
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Export as CSV' })).toBeEnabled()
  expect(request).toHaveBeenCalledOnce()
})

it('blocks downloads with invalid filters instead of broadening their scope', () => {
  const request = mockApi(1)
  open('?status=completed&status=flagged')
  expect(screen.getByRole('alert')).toHaveTextContent('The export filters are invalid.')
  expect(screen.getByRole('link', { name: 'Back to samples' })).toHaveAttribute('href', '/samples')
  expect(screen.queryByRole('button', { name: /Export as/ })).not.toBeInTheDocument()
  expect(request).not.toHaveBeenCalled()
})

it.each(['sample_id=', 'sample_id=A&sample_id=B', 'sample_ids=A,B'])('blocks unsafe selection %s', (query) => {
  const request = mockApi(1)
  open('?' + query)
  expect(screen.getByRole('alert')).toHaveTextContent('Enter one sample ID.')
  expect(screen.queryByRole('button', { name: /Export as/ })).not.toBeInTheDocument()
  expect(request).not.toHaveBeenCalled()
})

it('exports only the selected ID without counting or scope options, and links back to its detail', async () => {
  const id = 'ข้าว/A+B,2569'
  const input = new URLSearchParams({ sample_id: id, province: 'Chiang Mai', page: '2' })
  const request = mockApi(9)
  open('?' + input)
  expect(screen.getByRole('heading', { name: 'Export this sample' })).toBeVisible()
  expect(screen.getAllByText(id, { exact: true })).toHaveLength(2)
  expect(screen.queryByRole('group', { name: 'Records to export' })).not.toBeInTheDocument()
  expect(screen.queryByText('Records to export', { selector: 'dt' })).not.toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Sample details' })).toHaveAttribute('href', '/samples/detail?' + input)
  await userEvent.click(screen.getByRole('button', { name: 'Export as CSV' }))
  expect(await screen.findByRole('alert')).toBeVisible()
  expect(request).toHaveBeenCalledExactlyOnceWith('/api/v1/samples/export?' + new URLSearchParams({ sample_id: id, format: 'csv' }), expect.any(Object))
})

it('keeps non-default sorting for the current selection even without filters', async () => {
  const request = mockApi(3)
  open('?sort=sample_id_asc&page=2')
  const sorted = screen.getByRole('radio', { name: /All records in the current sort order/ })
  expect(sorted).toBeChecked()
  expect(screen.queryByRole('list', { name: 'Active filters' })).not.toBeInTheDocument()
  expect(await screen.findByText('3 records')).toBeVisible()
  await userEvent.click(screen.getByRole('button', { name: 'Export as CSV' }))
  expect(await screen.findByRole('alert')).toBeVisible()
  expect(request).toHaveBeenLastCalledWith('/api/v1/samples/export?sort=sample_id_asc&format=csv', expect.any(Object))
})

it('counts, lists and downloads every value of a repeated filter', async () => {
  const request = mockApi(2)
  open('?province=Chiang+Mai&province=Bangkok&page=2')
  const chips = within(screen.getByRole('list', { name: 'Active filters' }))
  expect(chips.getByText('Province · Bangkok')).toBeVisible()
  expect(chips.getByText('Province · Chiang Mai')).toBeVisible()
  expect(screen.getByRole('link', { name: 'Back to samples' })).toHaveAttribute('href', '/samples?province=Bangkok&province=Chiang+Mai&page=2')
  expect(await screen.findByText('2 records')).toBeVisible()
  await userEvent.click(screen.getByRole('button', { name: 'Export as CSV' }))
  expect(request).toHaveBeenLastCalledWith('/api/v1/samples/export?province=Bangkok&province=Chiang+Mai&format=csv', expect.any(Object))
})
