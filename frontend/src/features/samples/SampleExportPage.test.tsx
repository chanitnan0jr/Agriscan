import { render, screen, within } from '@testing-library/react'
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
      user: { id: 10, email: 'a@example.invalid', name: 'Researcher A', role: 'researcher' },
      permissions: [{ action: EXPORT_SAMPLES_ACTION, data_scope: canView ? 'lab_all_samples' : 'own_samples' }],
    },
    initializing: false, login: vi.fn(), logout: vi.fn(), forgetSession: vi.fn(),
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

it('defaults to the current filters, lets the user switch to bulk, and leaves pagination on the return link only', async () => {
  const request = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({}, { status: 404 }))
  const user = userEvent.setup()
  open('?province=Bangkok&status=in_analysis&page=2&page_size=50&sort=sample_id_asc')
  expect(screen.getByText('All lab samples')).toBeVisible()
  const back = screen.getByRole('link', { name: 'Back to samples' })
  expect(back).toHaveAttribute('href', '/samples?province=Bangkok&status=in_analysis&sort=sample_id_asc&page=2&page_size=50')
  const fields = within(screen.getByRole('group', { name: 'Records to export' }))
  const filtered = fields.getByRole('radio', { name: 'Records matching the current filters' })
  const all = fields.getByRole('radio', { name: 'All records in my scope' })
  expect(filtered).toBeChecked()
  expect(all).not.toBeChecked()
  const chips = within(screen.getByRole('list', { name: 'Active filters' }))
  expect(chips.getByText('Province · Bangkok')).toBeVisible()
  expect(chips.getByText('Status · In analysis')).toBeVisible()
  const csv = screen.getByRole('radio', { name: 'CSV' })
  const excel = screen.getByRole('radio', { name: 'Excel (XLSX)' })
  expect(csv).toBeChecked()
  expect(excel).not.toBeChecked()
  await user.click(excel)
  expect(excel).toBeChecked()
  await user.click(screen.getByRole('button', { name: 'Export as Excel (XLSX)' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('No samples match these filters.')
  expect(request).toHaveBeenLastCalledWith('/api/v1/samples/export?province=Bangkok&status=in_analysis&sort=sample_id_asc&format=xlsx', expect.any(Object))
  await user.click(all)
  expect(filtered).not.toBeChecked()
  expect(screen.queryByRole('list', { name: 'Active filters' })).not.toBeInTheDocument()
  await user.click(csv)
  await user.click(screen.getByRole('button', { name: 'Export as CSV' }))
  expect(await screen.findByRole('alert')).toBeVisible()
  expect(request).toHaveBeenLastCalledWith('/api/v1/samples/export?format=csv', expect.any(Object))
  await user.click(filtered)
  expect(filtered).toBeChecked()
})

it('supports an export-only user and waits for an explicit action on the unfiltered route', async () => {
  const request = vi.spyOn(globalThis, 'fetch')
  open('', false)
  expect(screen.getByRole('heading', { name: 'Export samples' })).toBeVisible()
  expect(screen.getByText('My samples')).toBeVisible()
  expect(screen.queryByRole('link', { name: 'Back to samples' })).not.toBeInTheDocument()
  expect(screen.getByRole('radio', { name: 'Records matching the current filters' })).toBeDisabled()
  expect(screen.getByRole('radio', { name: 'All records in my scope' })).toBeChecked()
  expect(request).not.toHaveBeenCalled()
})

it('blocks downloads with invalid filters instead of broadening their scope', () => {
  const request = vi.spyOn(globalThis, 'fetch')
  open('?province=Bangkok&province=Chiang+Mai')
  expect(screen.getByRole('alert')).toHaveTextContent('The export filters are invalid.')
  expect(screen.getByRole('link', { name: 'Back to samples' })).toHaveAttribute('href', '/samples')
  expect(screen.queryByRole('button', { name: /Export as/ })).not.toBeInTheDocument()
  expect(request).not.toHaveBeenCalled()
})

it.each(['sample_id=', 'sample_id=A&sample_id=B', 'sample_ids=A,B'])('blocks unsafe selection %s', (query) => {
  const request = vi.spyOn(globalThis, 'fetch')
  open('?' + query)
  expect(screen.getByRole('alert')).toHaveTextContent('Enter one sample ID.')
  expect(screen.queryByRole('button', { name: /Export as/ })).not.toBeInTheDocument()
  expect(request).not.toHaveBeenCalled()
})

it('exports only the selected ID and links back to its detail, even if list filters would exclude it', async () => {
  const id = 'ข้าว/A+B,2569'
  const input = new URLSearchParams({ sample_id: id, province: 'Chiang Mai', page: '2' })
  const request = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({}, { status: 404 }))
  open('?' + input)
  expect(screen.getByText('· ' + id, { exact: true })).toBeVisible()
  expect(screen.queryByRole('group', { name: 'Records to export' })).not.toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Sample details' })).toHaveAttribute('href', '/samples/detail?' + input)
  await userEvent.click(screen.getByRole('button', { name: 'Export as CSV' }))
  expect(await screen.findByRole('alert')).toBeVisible()
  expect(request).toHaveBeenCalledExactlyOnceWith('/api/v1/samples/export?' + new URLSearchParams({ sample_id: id, format: 'csv' }), expect.any(Object))
})

it('keeps non-default sorting for the current selection even without filters', async () => {
  const request = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({}, { status: 404 }))
  open('?sort=sample_id_asc&page=2')
  expect(screen.getByRole('radio', { name: 'All records in the current sort order' })).toBeChecked()
  expect(screen.queryByRole('list', { name: 'Active filters' })).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Export as CSV' }))
  expect(await screen.findByRole('alert')).toBeVisible()
  expect(request).toHaveBeenCalledExactlyOnceWith('/api/v1/samples/export?sort=sample_id_asc&format=csv', expect.any(Object))
})
