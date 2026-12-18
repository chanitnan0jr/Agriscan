import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, MemoryRouter, Outlet, Route, Routes } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import { LocaleContext, type Locale } from '../../shared/i18n/locale'
import SampleDetailPage from './SampleDetailPage'

const detail = {
  sample_id: 'A+B', sub_type: 'Rice', province: 'Bangkok', region: 'Central', district: '', food_feed_type: 'food',
  collection_date: null, status: 'completed', tested_toxin_count: 3, positive_toxin_count: 1,
  received_at: '2026-05-01T00:00:00Z', additional_info: null, screening_result: 'positive',
}
const shared = { unit: 'ug_kg', updated_at: '2026-05-02T00:00:00Z' }

function open(path: string, { canExport = false, locale = 'en' }: { canExport?: boolean; locale?: Locale } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <MemoryRouter initialEntries={[path]}>
      <LocaleContext value={{ locale, setLocale: () => undefined }}>
        <QueryClientProvider client={client}>
          <Routes>
            <Route element={<Outlet context={{ token: 'access', scope: 'own_samples', signInAgain: vi.fn(), canExport }} />}>
              <Route path="/samples/detail" element={<SampleDetailPage />} />
            </Route>
          </Routes>
        </QueryClientProvider>
      </LocaleContext>
    </MemoryRouter>,
  )
}

function terms() {
  return screen.getAllByRole('term').map((term) => term.textContent)
}

function definitions() {
  return screen.getAllByRole('definition').map((value) => value.textContent)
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
  expect(screen.getByRole('heading', { level: 1, name: 'A+B' })).toBeVisible()
  expect(await screen.findByText('0.00001')).toBeVisible()
  expect(screen.getByText('0')).toHaveAttribute('data-tone', 'zero')
  expect(screen.getByText('<LOD')).toHaveAttribute('data-tone', 'lod')
  expect(terms().slice(0, 4)).toEqual(['Toxins tested', 'Toxins detected', 'Status', 'Screening result'])
  expect(definitions().slice(0, 4)).toEqual(['3', '1', 'Completed', 'Positive'])
  expect(screen.getByText('Completed')).toHaveAttribute('data-tone', 'completed')
  expect(screen.getByText('Positive')).toHaveAttribute('data-tone', 'positive')
  const table = within(screen.getByRole('table', { name: 'Mycotoxin results' }))
  expect(table.getAllByRole('columnheader').map((head) => head.textContent)).toEqual(['Toxin', 'Concentration', 'Unit', 'Updated'])
  const aflatoxin = table.getByRole('row', { name: /Aflatoxin B1/ })
  expect(aflatoxin).toHaveTextContent('(AFB1)')
  expect(aflatoxin).toHaveTextContent('ug_kg')
  expect(within(aflatoxin).getByText('0.00001')).toHaveAttribute('data-tone', 'positive')
  expect(terms().slice(4)).toEqual([
    'Commodity', 'Region', 'Province', 'District', 'Collection date', 'Received at', 'Notes',
  ])
  expect(definitions().slice(4)).toEqual([
    'Rice', 'Central', 'Bangkok', 'Not specified', 'Not specified', '2026-05-01T00:00:00Z', 'Not specified',
  ])
  expect(screen.getByRole('link', { name: 'Back to samples' })).toHaveAttribute('href', '/samples?province=Bangkok&page=2')
  expect(screen.queryByRole('link', { name: 'Export this sample' })).not.toBeInTheDocument()
  expect(request).toHaveBeenCalledWith('/api/v1/sample-details?sample_id=A%2BB', expect.any(Object))
})

it('offers an export link only to users with export permission', async () => {
  const id = 'ข้าว/A+B,2569'
  const request = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ ...detail, sample_id: id, mycotoxin_results: [] }))
  const params = new URLSearchParams({ sample_id: id, province: 'Bangkok', page: '2' })
  open('/samples/detail?' + params, { canExport: true })
  expect(screen.getByRole('link', { name: 'Export this sample' })).toHaveAttribute('href', '/samples/export?' + params)
  expect(await screen.findByText('No test results have been recorded.')).toBeVisible()
  expect(request.mock.calls.map(([path]) => path)).toEqual(['/api/v1/sample-details?' + new URLSearchParams({ sample_id: id })])
})

it('reports errors and allows retry to a record without test results', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({}, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ ...detail, screening_result: null, mycotoxin_results: [] }))
  open('/samples/detail?sample_id=A%2BB')
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the samples.')
  await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
  expect(await screen.findByText('No test results have been recorded.')).toBeVisible()
})

it.each(['/samples/detail', '/samples/detail?sample_id=x&sample_id=y&status=invalid'])('rejects missing or ambiguous IDs at %s with an alert', (url) => {
  const request = vi.spyOn(globalThis, 'fetch')
  open(url, { canExport: true })
  expect(screen.getByRole('alert')).toHaveTextContent('Enter one sample ID.')
  expect(screen.getByRole('heading', { level: 1, name: 'Sample details' })).toBeVisible()
  expect(screen.getByRole('link', { name: 'Back to samples' })).toHaveAttribute('href', '/samples')
  expect(screen.queryByRole('link', { name: 'Export this sample' })).not.toBeInTheDocument()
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
      <LocaleContext value={{ locale: 'en', setLocale: () => undefined }}>
        <QueryClientProvider client={client}>
          <Link to="/samples/detail?sample_id=C-2">next-sample</Link>
          <Routes>
            <Route element={<Outlet context={{ token: 'access', scope: 'own_samples', signInAgain: vi.fn() }} />}>
              <Route path="/samples/detail" element={<SampleDetailPage />} />
            </Route>
          </Routes>
        </QueryClientProvider>
      </LocaleContext>
    </MemoryRouter>,
  )

  expect(await screen.findByText('Negative')).toHaveAttribute('data-tone', 'negative')
  await userEvent.click(screen.getByRole('link', { name: 'next-sample' }))
  expect(await screen.findByText('Maize')).toBeVisible()
  expect(definitions().slice(0, 4)).toEqual(['0', '0', 'Completed', 'Not specified'])
  expect(screen.getByText('Stored at 4C')).toBeVisible()
  expect(request.mock.calls.map(([path]) => path)).toEqual([
    '/api/v1/sample-details?sample_id=A%2BB',
    '/api/v1/sample-details?sample_id=C-2',
  ])
})

it('renders the detail in Thai', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({
    ...detail, sample_id: 'TH-1', mycotoxin_results: [{ ...shared, label: 'Aflatoxin B1', toxin_code: 'AFB1', value: '0.00001', is_below_lod: false }],
  }))
  open('/samples/detail?sample_id=TH-1', { canExport: true, locale: 'th' })
  expect(await screen.findByText('เสร็จแล้ว')).toBeVisible()
  expect(screen.getByRole('heading', { level: 1, name: 'TH-1' })).toBeVisible()
  expect(screen.getByRole('link', { name: 'กลับรายการตัวอย่าง' })).toBeVisible()
  expect(screen.getByRole('link', { name: 'ส่งออกตัวอย่างนี้' })).toBeVisible()
  expect(terms().slice(0, 4)).toEqual(['สารที่ตรวจ', 'สารที่ตรวจพบ', 'สถานะ', 'ผลคัดกรอง'])
  expect(definitions().slice(0, 4)).toEqual(['3', '1', 'เสร็จแล้ว', 'ผลบวก'])
  expect(terms().slice(4)).toEqual([
    'ชนิดสินค้า', 'ภูมิภาค', 'จังหวัด', 'อำเภอหรือเขต', 'วันที่เก็บตัวอย่าง', 'เวลารับตัวอย่าง', 'หมายเหตุ',
  ])
  expect(definitions().slice(4)).toEqual([
    'Rice', 'Central', 'Bangkok', 'ไม่ระบุ', 'ไม่ระบุ', '2026-05-01T00:00:00Z', 'ไม่ระบุ',
  ])
  const table = within(screen.getByRole('table', { name: 'ผลตรวจสารพิษจากเชื้อรา' }))
  expect(table.getAllByRole('columnheader').map((head) => head.textContent)).toEqual(['สารพิษ', 'ความเข้มข้น', 'หน่วย', 'อัปเดตเมื่อ'])
  expect(table.getByRole('row', { name: /Aflatoxin B1/ })).toHaveTextContent('0.00001')
})
