import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, MemoryRouter, Outlet, Route, Routes } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import { LocaleContext, type Locale } from '../../shared/i18n/locale'
import SampleDetailPage from './SampleDetailPage'

const detail = {
  sample_id: 'A+B', sub_type: 'Rice', province: 'Bangkok', region: 'Central', district: '', food_feed_type: 'food',
  collection_date: null, status: 'completed', tested_toxin_count: 3, positive_toxin_count: 1,
  received_at: '2026-05-01T00:00:00Z', additional_info: null, screening_result: 'positive',
  purpose: null, sample_type: null, processing_type: null, collected_by: null, recorded_by_id: 7, updated_at: '2026-05-02T00:00:00.123456Z',
  process_logs: [{ state: 'registered', test_id: '', notes: '', conducted_by: 'Dr A', performed_by: '', created_at: '2026-05-01T03:00:00Z' }],
}
const shared = { unit: 'ug_kg', updated_at: '2026-05-02T00:00:00Z' }

type Access = { canExport?: boolean; locale?: Locale; canDelete?: boolean; editScope?: string | null; userId?: number; canAdvanceProcess?: boolean }

function open(path: string, { canExport = false, locale = 'en', canDelete = false, editScope = null, userId = 7, canAdvanceProcess = false }: Access = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <MemoryRouter initialEntries={[path]}>
      <LocaleContext value={{ locale, setLocale: () => undefined }}>
        <QueryClientProvider client={client}>
          <Routes>
            <Route element={<Outlet context={{ token: 'access', scope: 'own_samples', signInAgain: vi.fn(), canExport, canDelete, canAdvanceProcess, editScope, userId }} />}>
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

it('preserves decimal strings, distinguishes true zero from below LOD, filters results, and returns with criteria', async () => {
  const user = userEvent.setup()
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
  expect(screen.getByText('Completed')).toHaveAttribute('data-tone', 'completed')
  expect(screen.getByText('Positive')).toHaveAttribute('data-tone', 'positive')
  expect(screen.getByText('Rice · Bangkok, Central')).toBeVisible()
  expect(terms().slice(0, 4)).toEqual(['Toxins tested', 'Toxins detected', 'Zero (0.0)', 'Below LOD'])
  expect(definitions().slice(0, 4)).toEqual(['3', '1', '1', '1'])
  const table = within(screen.getByRole('table', { name: 'Mycotoxin results' }))
  expect(table.getAllByRole('columnheader').map((head) => head.textContent)).toEqual(['Toxin', 'Concentration', 'Unit', 'Updated'])
  const resultsTable = screen.getByRole('table', { name: 'Mycotoxin results' })
  const scrollFrame = resultsTable.parentElement
  if (!scrollFrame) throw new Error('Expected results scroll frame')
  expect(scrollFrame.tagName).toBe('DIV')
  expect(scrollFrame).toHaveClass('ws-table-scroll')
  expect(scrollFrame).toHaveAttribute('role', 'group')
  expect(scrollFrame).toHaveAttribute('aria-label', 'Mycotoxin results')
  expect(scrollFrame).toHaveAttribute('tabindex', '0')
  expect(screen.getAllByRole('region', { name: 'Mycotoxin results' })).toHaveLength(1)
  scrollFrame.focus()
  expect(scrollFrame).toHaveFocus()
  const aflatoxin = table.getByRole('row', { name: /Aflatoxin B1/ })
  expect(aflatoxin).toHaveTextContent('(AFB1)')
  expect(aflatoxin).toHaveTextContent('µg/kg')
  expect(within(aflatoxin).getByText('0.00001')).toHaveAttribute('data-tone', 'positive')
  expect(terms().slice(4)).toEqual([
    'Commodity', 'Region', 'Province', 'District', 'Collection date', 'Received at', 'Notes',
  ])
  expect(definitions().slice(4)).toEqual([
    'RiceFood', 'Central', 'Bangkok', 'Not specified', 'Not specified', '01/05/2026', 'Not specified',
  ])

  const pills = within(screen.getByRole('region', { name: 'Mycotoxin results' }))
  await user.click(pills.getByRole('button', { name: 'Detected (1)' }))
  expect(within(screen.getByRole('table', { name: 'Mycotoxin results' })).getAllByRole('row')).toHaveLength(2)
  await user.click(pills.getByRole('button', { name: 'Zero (1)' }))
  expect(screen.getByText('Deoxynivalenol')).toBeVisible()
  expect(screen.queryByText('Aflatoxin B1')).not.toBeInTheDocument()
  await user.click(pills.getByRole('button', { name: '<LOD (1)' }))
  expect(screen.getByText('Ochratoxin A')).toBeVisible()
  await user.click(pills.getByRole('button', { name: 'All (3)' }))
  expect(within(screen.getByRole('table', { name: 'Mycotoxin results' })).getAllByRole('row')).toHaveLength(4)

  expect(screen.getByRole('link', { name: 'Back to samples' })).toHaveAttribute('href', '/samples?province=Bangkok&page=2')
  expect(screen.queryByRole('button', { name: 'Export this sample' })).not.toBeInTheDocument()
  expect(request).toHaveBeenCalledWith('/api/v1/sample-details?sample_id=A%2BB', expect.any(Object))
})

it('shows an empty-filter notice when a result filter pill has zero matches', async () => {
  const user = userEvent.setup()
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({
    ...detail,
    food_feed_type: null,
    mycotoxin_results: [{ ...shared, label: 'Aflatoxin B1', toxin_code: 'AFB1', value: '0.00001', is_below_lod: false }],
  }))
  open('/samples/detail?sample_id=A%2BB')
  await screen.findByText('0.00001')
  expect(definitions()[4]).toBe('Rice')
  const pills = within(screen.getByRole('region', { name: 'Mycotoxin results' }))
  await user.click(pills.getByRole('button', { name: '<LOD (0)' }))
  expect(screen.getByText('No mycotoxin results match this filter.')).toBeVisible()
})

it('opens the export pop-up for this sample over its detail page', async () => {
  const id = 'ข้าว/A+B,2569'
  const request = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ ...detail, sample_id: id, mycotoxin_results: [] }))
  const params = new URLSearchParams({ sample_id: id, province: 'Bangkok', page: '2' })
  open('/samples/detail?' + params, { canExport: true })
  expect(await screen.findByText('No test results have been recorded.')).toBeVisible()
  expect(request.mock.calls.map(([path]) => path)).toEqual(['/api/v1/sample-details?' + new URLSearchParams({ sample_id: id })])
  const opener = screen.getByRole('button', { name: 'Export this sample' })
  await userEvent.click(opener)
  expect(screen.getByRole('dialog', { name: 'Export this sample' })).toHaveTextContent(id)
  expect(screen.getByRole('button', { name: 'Export as CSV' })).toBeVisible()
  await userEvent.click(screen.getByRole('button', { name: 'Close' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(opener).toHaveFocus()
  expect(request).toHaveBeenCalledOnce()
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
  expect(screen.queryByRole('button', { name: 'Export this sample' })).not.toBeInTheDocument()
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
  expect(await screen.findByText('Maize · Bangkok, Central')).toBeVisible()
  expect(screen.getByText('Not specified', { selector: '.ws-badge' })).toBeVisible()
  expect(definitions().slice(0, 4)).toEqual(['0', '0', '0', '0'])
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
  expect(screen.getByRole('button', { name: 'ส่งออกตัวอย่างนี้' })).toBeVisible()
  expect(terms().slice(0, 4)).toEqual(['สารที่ตรวจ', 'สารที่ตรวจพบ', 'ค่าศูนย์ (0.0)', 'ต่ำกว่า LOD'])
  expect(definitions().slice(0, 4)).toEqual(['3', '1', '0', '0'])
  expect(terms().slice(4)).toEqual([
    'ชนิดสินค้า', 'ภูมิภาค', 'จังหวัด', 'อำเภอหรือเขต', 'วันที่เก็บตัวอย่าง', 'เวลารับตัวอย่าง', 'หมายเหตุ',
  ])
  expect(definitions().slice(4)).toEqual([
    'Riceอาหาร', 'Central', 'Bangkok', 'ไม่ระบุ', 'ไม่ระบุ', '01/05/2026', 'ไม่ระบุ',
  ])
  const table = within(screen.getByRole('table', { name: 'ผลตรวจสารพิษจากเชื้อรา' }))
  expect(table.getAllByRole('columnheader').map((head) => head.textContent)).toEqual(['สารพิษ', 'ความเข้มข้น', 'หน่วย', 'อัปเดตเมื่อ'])
  expect(screen.getAllByRole('region', { name: 'ผลตรวจสารพิษจากเชื้อรา' })).toHaveLength(1)
  expect(screen.getByRole('table', { name: 'ผลตรวจสารพิษจากเชื้อรา' }).parentElement).toHaveAttribute('role', 'group')
  expect(screen.getByRole('table', { name: 'ผลตรวจสารพิษจากเชื้อรา' }).parentElement).toHaveAttribute('aria-label', 'ผลตรวจสารพิษจากเชื้อรา')
  expect(table.getByRole('row', { name: /Aflatoxin B1/ })).toHaveTextContent('0.00001')
})

it.each([
  ['an administrator', 'lab_all_samples', 1, true], ['the recording researcher', 'own_samples', 7, true],
  ['another researcher', 'own_samples', 2, false], ['an account without edit permission', null, 7, false],
] as const)('offers Edit to %s only when allowed', async (_who, editScope, userId, allowed) => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ ...detail, mycotoxin_results: [] }))
  open('/samples/detail?sample_id=A%2BB&province=Bangkok', { editScope, userId })
  expect(await screen.findByText('Key information')).toBeVisible()
  const edit = screen.queryByRole('link', { name: 'Edit' })
  if (allowed) expect(edit).toHaveAttribute('href', '/samples/edit?sample_id=A%2BB&province=Bangkok')
  else expect(edit).not.toBeInTheDocument()
})

it('hides Edit while the sample is loading or failed to load', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ code: 'RESOURCE_NOT_FOUND' }, { status: 404 }))
  open('/samples/detail?sample_id=A%2BB', { editScope: 'lab_all_samples', canDelete: true })
  expect(screen.queryByRole('link', { name: 'Edit' })).not.toBeInTheDocument()
  expect(await screen.findByRole('alert')).toHaveTextContent('Sample not found.')
  expect(screen.queryByRole('link', { name: 'Edit' })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Delete' })).toBeVisible()
})

it('shows Delete only to accounts allowed to delete', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ ...detail, mycotoxin_results: [] }))
  open('/samples/detail?sample_id=A%2BB', { canDelete: true })
  expect(await screen.findByText('Key information')).toBeVisible()
  await userEvent.click(screen.getByRole('button', { name: 'Delete' }))
  expect(screen.getByRole('dialog', { name: 'Delete this sample?' })).toHaveAccessibleDescription(/Sample A\+B/)
})

it('hides Delete without the permission', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ ...detail, mycotoxin_results: [] }))
  open('/samples/detail?sample_id=A%2BB')
  expect(await screen.findByText('Key information')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument()
})

const twoSteps = [
  { state: 'registered', test_id: '', notes: '', conducted_by: 'Dr A', performed_by: '', created_at: '2026-05-01T03:00:00Z' },
  { state: 'preparing', test_id: 'T-1', notes: 'milled', conducted_by: null, performed_by: '', created_at: '2026-05-02T03:00:00Z' },
]

it('shows the process timeline to everyone who can see the sample, but no approval card', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ ...detail, mycotoxin_results: [], process_logs: twoSteps }))
  open('/samples/detail?sample_id=A%2BB')
  expect(await screen.findByRole('heading', { name: 'Process timeline' })).toBeVisible()
  const steps = within(screen.getByRole('list', { name: 'Process steps' })).getAllByRole('listitem')
  expect(steps.map((step) => step.querySelector('.process-step-title span')?.textContent)).toEqual(['Registered', 'Preparing'])
  expect(steps[1]).toHaveTextContent('T-1')
  expect(steps[1]).toHaveTextContent('by a removed account')
  expect(screen.queryByRole('heading', { name: 'Approve next step' })).not.toBeInTheDocument()
})

it('says once that a flagged sample stays flagged while its steps advance, also next to the approval card', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ ...detail, status: 'flagged', mycotoxin_results: [], process_logs: twoSteps }))
  open('/samples/detail?sample_id=A%2BB', { canAdvanceProcess: true })
  expect(await screen.findByText(/keeps the Flagged status while its process steps advance/)).toBeVisible()
  expect(screen.getByText('Flagged')).toHaveAttribute('data-tone', 'flagged')
})

it('lets an administrator approve the next step and refreshes the timeline without another request for the detail', async () => {
  const user = userEvent.setup()
  const after = { ...detail, status: 'in_progress', mycotoxin_results: [], updated_at: '2026-05-03T00:00:00Z', process_logs: [
    ...twoSteps, { state: 'prepared', test_id: '', notes: '', conducted_by: 'Admin', performed_by: '', created_at: '2026-05-03T00:00:00Z' },
  ] }
  const request = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => (
    String(url).endsWith('/process-steps') ? Response.json(after) : Response.json({ ...detail, status: 'in_progress', mycotoxin_results: [], process_logs: twoSteps })
  ))
  open('/samples/detail?sample_id=A%2BB', { canAdvanceProcess: true })
  expect(await screen.findByRole('heading', { name: 'Approve next step' })).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Approve step' }))
  await user.click(within(screen.getByRole('dialog', { name: 'Approve this step?' })).getByRole('button', { name: 'Approve' }))
  await waitFor(() => expect(within(screen.getByRole('list', { name: 'Process steps' })).getAllByRole('listitem')).toHaveLength(3))
  expect(screen.getByText('Step approved: Prepared.')).toBeVisible()
  expect(screen.getByText(/Next:/)).toHaveTextContent('Next: Analyzing')
  expect(request.mock.calls.map(([url]) => String(url))).toEqual(['/api/v1/sample-details?sample_id=A%2BB', '/api/v1/samples/A%2BB/process-steps'])
})

it('reloads the detail from the approval card after a conflict', async () => {
  const user = userEvent.setup()
  let detailLoads = 0
  const request = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
    if (String(url).endsWith('/process-steps')) return Response.json({ code: 'VERSION_CONFLICT' }, { status: 409 })
    detailLoads += 1
    return Response.json({ ...detail, mycotoxin_results: [], process_logs: detailLoads === 1 ? twoSteps : [...twoSteps, { ...twoSteps[0], state: 'prepared' }] })
  })
  open('/samples/detail?sample_id=A%2BB', { canAdvanceProcess: true, locale: 'th' })
  await user.click(await screen.findByRole('button', { name: 'อนุมัติขั้นตอน' }))
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'อนุมัติ' }))
  await user.click(await screen.findByRole('button', { name: 'โหลดเวอร์ชันล่าสุด' }))
  await waitFor(() => expect(within(screen.getByRole('list')).getAllByRole('listitem')).toHaveLength(3))
  expect(request).toHaveBeenCalledTimes(3)
})
