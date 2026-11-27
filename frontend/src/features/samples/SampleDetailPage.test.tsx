import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, MemoryRouter, Outlet, Route, Routes } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import SampleDetailPage from './SampleDetailPage'

const detail = {
  sample_id: 'A+B', sub_type: 'Rice', province: 'Bangkok', region: 'Central', district: '',
  collection_date: null, status: 'completed', tested_toxin_count: 3, positive_toxin_count: 1,
  received_at: '2026-05-01T00:00:00Z', additional_info: null, screening_result: 'positive',
}
const shared = { unit: 'ug_kg', updated_at: '2026-05-02T00:00:00Z' }

function open(path: string, canExport = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <MemoryRouter initialEntries={[path]}><LocaleProvider><QueryClientProvider client={client}>
      <Routes>
        <Route element={<Outlet context={{ token: 'access', scope: 'own_samples', signInAgain: vi.fn(), canExport }} />}>
          <Route path="/samples/detail" element={<SampleDetailPage />} />
        </Route>
      </Routes>
    </QueryClientProvider></LocaleProvider></MemoryRouter>,
  )
}

afterEach(() => vi.restoreAllMocks())

it('preserves decimal strings, distinguishes true zero from below LOD, and returns with criteria', async () => {
  const request = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({
    ...detail,
    mycotoxin_results: [
      { ...shared, label: 'Aflatoxin B1', toxin_code: 'AFB1', value: '0.00001', is_below_lod: false },
      { ...shared, label: 'Deoxynivalenol', toxin_code: 'DON', value: '0', is_below_lod: false },
      { ...shared, label: 'Ochratoxin A', toxin_code: 'OTA', value: '0', is_below_lod: true },
    ],
  }))
  open('/samples/detail?sample_id=%20A%2BB%20&province=Bangkok&page=2')
  expect(screen.getByText('Loading samples…')).toBeVisible()
  expect(await screen.findByText('0.00001')).toHaveAttribute('data-tone', 'positive')
  expect(screen.getByText('0')).toHaveAttribute('data-tone', 'zero')
  expect(screen.getByText('<LOD')).toHaveAttribute('data-tone', 'lod')
  expect(screen.getByText('Toxins tested: 3')).toBeVisible()
  expect(screen.getByText('Toxins detected: 1')).toHaveAttribute('data-tone', 'positive')
  const table = within(screen.getByRole('table', { name: 'Mycotoxin results' }))
  expect(table.getAllByRole('columnheader').map((head) => head.textContent)).toEqual(['Toxin', 'Concentration', 'Unit', 'Updated'])
  expect(table.getByRole('row', { name: /Aflatoxin B1/ })).toHaveAttribute('data-detected', 'true')
  expect(table.getByRole('row', { name: /Deoxynivalenol/ })).not.toHaveAttribute('data-detected')
  expect(table.getByRole('row', { name: /Ochratoxin A/ })).not.toHaveAttribute('data-detected')
  const originalFields = [
    ['Commodity', 'Rice'], ['Region', 'Central'], ['Province', 'Bangkok'], ['District', 'Not specified'],
    ['Collection date', 'Not specified'], ['Received at', '2026-05-01T00:00:00Z'],
    ['Status', 'Completed'], ['Screening result', 'Positive'], ['Notes', 'Not specified'],
  ] as const
  for (const [name, value] of originalFields) {
    expect(screen.getByText(name).nextElementSibling).toHaveTextContent(value)
  }
  expect(screen.getByText('Positive')).toHaveAttribute('data-tone', 'positive')
  expect(screen.getByText('Completed')).toHaveAttribute('data-tone', 'completed')
  expect(screen.getByRole('link', { name: 'Back to samples' })).toHaveAttribute('href', '/samples?province=Bangkok&page=2')
  expect(screen.queryByRole('link', { name: 'Export this sample' })).not.toBeInTheDocument()
  expect(request).toHaveBeenCalledWith('/api/v1/sample-details?sample_id=A%2BB', expect.any(Object))
})

it('offers a link for the loaded sample only after a successful response and with export permission', async () => {
  const id = 'ข้าว/A+B,2569'
  const request = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ ...detail, sample_id: id, mycotoxin_results: [] }))
  const params = new URLSearchParams({ sample_id: id, province: 'Bangkok', page: '2' })
  open('/samples/detail?' + params, true)
  expect(screen.queryByRole('link', { name: 'Export this sample' })).not.toBeInTheDocument()
  expect(await screen.findByRole('link', { name: 'Export this sample' })).toHaveAttribute('href', '/samples/export?' + params)
  expect(request.mock.calls.map(([path]) => path)).toEqual(['/api/v1/sample-details?' + new URLSearchParams({ sample_id: id })])
})

it('reports errors and allows retry to a record without test results', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({}, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ ...detail, screening_result: null, mycotoxin_results: [] }))
  open('/samples/detail?sample_id=A%2BB')
  await userEvent.click(await screen.findByRole('button', { name: 'Retry' }))
  expect(await screen.findByText('No test results have been recorded.')).toBeVisible()
})

it.each(['/samples/detail', '/samples/detail?sample_id=x&sample_id=y&status=invalid'])('rejects missing or ambiguous IDs at %s with an alert', (url) => {
  const request = vi.spyOn(globalThis, 'fetch')
  open(url)
  expect(screen.getByRole('alert')).toHaveTextContent('Enter one sample ID.')
  expect(screen.getByRole('link', { name: 'Back to samples' })).toHaveAttribute('href', '/samples')
  expect(request).not.toHaveBeenCalled()
})

it('renders a negative screening result and isolates cache entries when switching sample IDs', async () => {
  const request = vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json({ ...detail, screening_result: 'negative', mycotoxin_results: [] }))
    .mockResolvedValueOnce(Response.json({
      ...detail, sample_id: 'C-2', sub_type: 'Maize', screening_result: null,
      tested_toxin_count: 0, positive_toxin_count: 0, additional_info: 'Stored at 4C', mycotoxin_results: [],
    }))

  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } })
  render(
    <MemoryRouter initialEntries={['/samples/detail?sample_id=A%2BB']}>
      <LocaleProvider>
        <QueryClientProvider client={client}>
          <Link to="/samples/detail?sample_id=C-2">next-sample</Link>
          <Routes>
            <Route element={<Outlet context={{ token: 'access', scope: 'own_samples', signInAgain: vi.fn() }} />}>
              <Route path="/samples/detail" element={<SampleDetailPage />} />
            </Route>
          </Routes>
        </QueryClientProvider>
      </LocaleProvider>
    </MemoryRouter>,
  )

  expect(await screen.findByText('Negative')).toHaveAttribute('data-tone', 'negative')
  await userEvent.click(screen.getByRole('link', { name: 'next-sample' }))
  expect(await screen.findByText('Maize')).toBeVisible()
  expect(screen.getByText('Screening result').nextElementSibling?.firstElementChild).toHaveAttribute('data-tone', 'neutral')
  expect(screen.getByText('Toxins detected: 0')).toHaveAttribute('data-tone', 'neutral')
  expect(request.mock.calls.map(([path]) => path)).toEqual([
    '/api/v1/sample-details?sample_id=A%2BB',
    '/api/v1/sample-details?sample_id=C-2',
  ])
})
