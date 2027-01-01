import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Suspense, type ReactNode } from 'react'
import { createMemoryRouter, Link, MemoryRouter, Outlet, Route, RouterProvider, Routes, useLocation } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import { createQueryClient } from '../../shared/api/queryClient'
import { LocaleContext, type Locale } from '../../shared/i18n/locale'
import SampleDetailPage from './SampleDetailPage'
import { listSamples } from './samplesApi'

const detail = {
  sample_id: 'A+B', sub_type: 'Rice', province: 'Bangkok', region: 'Central', district: '', food_feed_type: 'food',
  collection_date: null, status: 'completed', tested_toxin_count: 3, positive_toxin_count: 1,
  received_at: '2026-05-01T00:00:00Z', additional_info: null, screening_result: 'positive',
  purpose: null, sample_type: null, processing_type: null, collected_by: null, recorded_by_id: 7, recorded_by_name: 'Researcher A',
  updated_at: '2026-05-02T00:00:00.123456Z',
  process_logs: [{ state: 'registered', test_id: '', notes: '', conducted_by: 'Dr A', performed_by: '', created_at: '2026-05-01T03:00:00Z' }],
}
const shared = { unit: 'ug_kg', updated_at: '2026-05-02T00:00:00Z' }

type Access = { canExport?: boolean; locale?: Locale; canDelete?: boolean; editScope?: string | null; userId?: number; canAdvanceProcess?: boolean; canReverseProcess?: boolean }

function open(path: string, { canExport = false, locale = 'en', canDelete = false, editScope = null, userId = 7, canAdvanceProcess = false, canReverseProcess = false }: Access = {}) {
  const client = createQueryClient({ defaultOptions: { queries: { retry: false } } })
  const view = render(
    <MemoryRouter initialEntries={[path]}>
      <LocaleContext value={{ locale, setLocale: () => undefined }}>
        <QueryClientProvider client={client}>
          <Routes>
            <Route element={<Outlet context={{ token: 'access', scope: 'own_samples', signInAgain: vi.fn(), canExport, canDelete, canAdvanceProcess, canReverseProcess, editScope, userId }} />}>
              <Route path="/samples/detail" element={<SampleDetailPage />} />
            </Route>
          </Routes>
        </QueryClientProvider>
      </LocaleContext>
    </MemoryRouter>,
  )
  return { ...view, client }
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
    'Commodity', 'Region', 'Province', 'District', 'Collection date', 'Received at',
    'Purpose', 'Sample type', 'Processing type', 'Collected by', 'Recorded by', 'Notes',
  ])
  expect(definitions().slice(4)).toEqual([
    'RiceFood', 'Central', 'Bangkok', 'Not specified', 'Not specified', '01/05/2026',
    'Not specified', 'Not specified', 'Not specified', 'Not specified', 'Researcher A', 'Not specified',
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
    'ชนิดสินค้า', 'ภูมิภาค', 'จังหวัด', 'อำเภอหรือเขต', 'วันที่เก็บตัวอย่าง', 'เวลารับตัวอย่าง',
    'วัตถุประสงค์', 'ประเภทตัวอย่าง', 'ประเภทการแปรรูป', 'ผู้เก็บตัวอย่าง', 'ผู้บันทึก', 'หมายเหตุ',
  ])
  expect(definitions().slice(4)).toEqual([
    'Riceอาหาร', 'Central', 'Bangkok', 'ไม่ระบุ', 'ไม่ระบุ', '01/05/2026',
    'ไม่ระบุ', 'ไม่ระบุ', 'ไม่ระบุ', 'ไม่ระบุ', 'Researcher A', 'ไม่ระบุ',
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
  const record = screen.queryByRole('link', { name: 'Record results' })
  if (!allowed) expect(record).not.toBeInTheDocument()
  else {
    if (!record) throw new Error('Expected the Record results link')
    expect(record).toHaveAttribute('href', '/samples/edit?sample_id=A%2BB&province=Bangkok#results')
    expect(record).not.toHaveClass('ws-primary')
    const sentence = screen.getByText('No test results have been recorded.')
    expect(sentence.compareDocumentPosition(record) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  }
})

it.each([
  ['en', 'Key information', ['Purpose', 'Sample type', 'Processing type', 'Collected by', 'Recorded by'], ['Customer', 'Market', 'Milled', 'Somchai', 'Dr Pranee']],
  ['th', 'ข้อมูลสำคัญ', ['วัตถุประสงค์', 'ประเภทตัวอย่าง', 'ประเภทการแปรรูป', 'ผู้เก็บตัวอย่าง', 'ผู้บันทึก'], ['ลูกค้า', 'ตลาด', 'สี/บด', 'Somchai', 'Dr Pranee']],
] as const)('shows purpose, sample type and processing type in form words and collector and recorder names in %s', async (locale, title, labels, values) => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({
    ...detail, purpose: 'customer', sample_type: 'market', processing_type: 'milled', collected_by: 'Somchai',
    recorded_by_name: 'Dr Pranee', mycotoxin_results: [],
  }))
  open('/samples/detail?sample_id=A%2BB', { locale })
  const keyInfo = await screen.findByRole('region', { name: title })
  const keyTerms = within(keyInfo).getAllByRole('term').map((term) => term.textContent)
  const keyValues = within(keyInfo).getAllByRole('definition').map((value) => value.textContent)
  expect(keyTerms.slice(6, 11)).toEqual(labels)
  expect(keyValues.slice(6, 11)).toEqual(values)
  for (const raw of ['customer', 'market', 'milled']) expect(keyValues).not.toContain(raw)
})

it('shows unknown choice values as sent and empty or missing ones as unspecified', async () => {
  vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json({
      ...detail, purpose: 'legacy_survey', sample_type: '', processing_type: 'freeze_dried',
      collected_by: '', recorded_by_name: null, mycotoxin_results: [],
    }))
    .mockResolvedValueOnce(Response.json({
      ...detail, sample_id: 'TH-9', purpose: 'research', sample_type: 'export', processing_type: 'fermented',
      collected_by: 'ผู้เก็บ', recorded_by_name: null, mycotoxin_results: [],
    }))
  const first = open('/samples/detail?sample_id=A%2BB')
  const firstInfo = await screen.findByRole('region', { name: 'Key information' })
  expect(within(firstInfo).getAllByRole('definition').map((value) => value.textContent).slice(6, 11)).toEqual([
    'legacy_survey', 'Not specified', 'freeze_dried', 'Not specified', 'Not specified',
  ])
  first.unmount()
  open('/samples/detail?sample_id=TH-9', { locale: 'th' })
  const secondInfo = await screen.findByRole('region', { name: 'ข้อมูลสำคัญ' })
  expect(within(secondInfo).getAllByRole('definition').map((value) => value.textContent).slice(6, 11)).toEqual([
    'งานวิจัย', 'ส่งออก', 'หมัก', 'ผู้เก็บ', 'ไม่ระบุ',
  ])
})

it('offers Record results in Thai when results are empty and editable, and never when results exist', async () => {
  vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json({ ...detail, sample_id: 'TH-EMPTY', mycotoxin_results: [] }))
    .mockResolvedValueOnce(Response.json({
      ...detail,
      mycotoxin_results: [{ ...shared, label: 'Aflatoxin B1', toxin_code: 'AFB1', value: '0.00001', is_below_lod: false }],
    }))
  const first = open('/samples/detail?sample_id=TH-EMPTY&province=Bangkok', { locale: 'th', editScope: 'own_samples', userId: 7 })
  expect(await screen.findByRole('link', { name: 'บันทึกผลตรวจ' })).toHaveAttribute('href', '/samples/edit?sample_id=TH-EMPTY&province=Bangkok#results')
  expect(screen.queryByRole('link', { name: 'Record results' })).not.toBeInTheDocument()
  first.unmount()

  open('/samples/detail?sample_id=A%2BB', { editScope: 'lab_all_samples', userId: 1 })
  await screen.findByText('0.00001')
  expect(screen.getByRole('link', { name: 'Edit' })).toBeVisible()
  expect(screen.queryByRole('link', { name: 'Record results' })).not.toBeInTheDocument()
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
  expect(screen.queryByRole('button', { name: /Take back/ })).not.toBeInTheDocument()
})

it('lets an administrator take back the latest step and refreshes the timeline without another detail request', async () => {
  const user = userEvent.setup()
  const after = { ...detail, status: 'pending', mycotoxin_results: [], updated_at: '2026-05-03T00:00:00Z', process_logs: [twoSteps[0]] }
  const request = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => (
    String(url).endsWith('/process-step-reversals') ? Response.json(after) : Response.json({ ...detail, status: 'in_progress', mycotoxin_results: [], process_logs: twoSteps })
  ))
  open('/samples/detail?sample_id=A%2BB', { canAdvanceProcess: true, canReverseProcess: true })
  await user.click(await screen.findByRole('button', { name: 'Take back "Preparing"' }))
  await user.type(within(screen.getByRole('dialog', { name: 'Take back this step?' })).getByLabelText(/^Reason/), 'wrong step')
  await user.click(within(screen.getByRole('dialog', { name: 'Take back this step?' })).getByRole('button', { name: 'Take back' }))
  await waitFor(() => expect(within(screen.getByRole('list', { name: 'Process steps' })).getAllByRole('listitem')).toHaveLength(1))
  expect(request.mock.calls.map(([url]) => String(url))).toEqual(['/api/v1/sample-details?sample_id=A%2BB', '/api/v1/samples/A%2BB/process-step-reversals'])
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

it('marks a previously loaded sample list stale after an approval so it is fetched again', async () => {
  const user = userEvent.setup()
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  let listLoads = 0
  const after = { ...detail, status: 'in_progress', mycotoxin_results: [], updated_at: '2026-05-03T00:00:00Z', process_logs: [
    ...twoSteps, { state: 'prepared', test_id: '', notes: '', conducted_by: 'Admin', performed_by: '', created_at: '2026-05-03T00:00:00Z' },
  ] }
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input)
    if (url === '/api/v1/samples') {
      listLoads += 1
      return Response.json({
        data: [{ ...detail, process_state: listLoads === 1 ? 'preparing' : 'prepared' }],
        total: 1, page: 1, page_size: 25,
        status_counts: { pending: 0, in_progress: 1, completed: 0, flagged: 0 },
      })
    }
    if (url.endsWith('/process-steps')) return Response.json(after)
    return Response.json({ ...detail, status: 'in_progress', mycotoxin_results: [], process_logs: twoSteps })
  })

  function SampleList() {
    const list = useQuery({ queryKey: ['sample-list', 'own_samples'], queryFn: ({ signal }) => listSamples('', 'access', signal) })
    return <p>{`List step: ${list.data?.data[0]?.process_state ?? 'loading'}`}</p>
  }

  render(
    <MemoryRouter initialEntries={['/samples']}>
      <LocaleContext value={{ locale: 'en', setLocale: () => undefined }}>
        <QueryClientProvider client={client}>
          <Routes>
            <Route element={<Outlet context={{
              token: 'access', scope: 'own_samples', signInAgain: vi.fn(), canExport: false, canDelete: false,
              canAdvanceProcess: true, editScope: 'own_samples', userId: 7,
            }} />}>
              <Route path="/samples" element={<><SampleList /><Link to="/samples/detail?sample_id=A%2BB">Open detail</Link></>} />
              <Route path="/samples/detail" element={<><SampleDetailPage /><Link to="/samples">Back to list</Link></>} />
            </Route>
          </Routes>
        </QueryClientProvider>
      </LocaleContext>
    </MemoryRouter>,
  )

  expect(await screen.findByText('List step: preparing')).toBeVisible()
  expect(listLoads).toBe(1)
  await user.click(screen.getByRole('link', { name: 'Open detail' }))
  await user.click(await screen.findByRole('button', { name: 'Approve step' }))
  await user.click(within(screen.getByRole('dialog', { name: 'Approve this step?' })).getByRole('button', { name: 'Approve' }))
  expect(await screen.findByText('Step approved: Prepared.')).toBeVisible()

  expect(listLoads).toBe(1)
  expect(client.getQueryState(['sample-list', 'own_samples'])?.isInvalidated).toBe(true)
  await user.click(screen.getByRole('link', { name: 'Back to list' }))
  expect(await screen.findByText('List step: prepared')).toBeVisible()
  expect(listLoads).toBe(2)
})

it('starts afresh on history jumps between cached samples, forgetting typed text, filters and pop-ups, also after suspense', async () => {
  const user = userEvent.setup()
  const toxins = [
    { ...shared, label: 'Aflatoxin B1', toxin_code: 'AFB1', value: '0.00001', is_below_lod: false },
    { ...shared, label: 'Ochratoxin A', toxin_code: 'OTA', value: '0', is_below_lod: true },
  ]
  const one = { ...detail, sample_id: 'ONE', mycotoxin_results: toxins }
  const two = { ...detail, sample_id: 'TWO', sub_type: 'Maize', mycotoxin_results: toxins }
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input)
    if (url.startsWith('/api/v1/sample-details?sample_id=ONE')) return Response.json(one)
    if (url.startsWith('/api/v1/sample-details?sample_id=TWO')) return Response.json(two)
    return Response.json({ data: [], total: 0, page: 1, page_size: 25, status_counts: { pending: 0, in_progress: 0, completed: 0, flagged: 0 } })
  })

  let slow = false
  let slowGate: Promise<void> = Promise.resolve()
  let releaseSlow: (() => void) | undefined
  function SlowPage({ children }: { children: ReactNode }) {
    useLocation()
    if (slow) throw slowGate
    return children
  }
  function LocationSearch() {
    return <code>{useLocation().search}</code>
  }

  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } })
  const router = createMemoryRouter([
    {
      element: (
        <>
          <LocationSearch />
          <Outlet context={{
            token: 'access', scope: 'lab_all_samples', signInAgain: vi.fn(), canExport: true, canDelete: false,
            canAdvanceProcess: true, editScope: 'lab_all_samples', userId: 1,
          }} />
        </>
      ),
      children: [{
        path: '/samples/detail',
        element: (
          <Suspense fallback={<p>Suspended detail</p>}>
            <SlowPage><SampleDetailPage /></SlowPage>
          </Suspense>
        ),
      }],
    },
  ], { initialEntries: ['/samples/detail?sample_id=ONE&province=Bangkok'] })

  render(
    <LocaleContext value={{ locale: 'en', setLocale: () => undefined }}>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </LocaleContext>,
  )

  // Load both samples once so both details sit in the query cache before history jumps between them.
  expect(await screen.findByText('0.00001')).toBeVisible()
  await act(async () => { await router.navigate('/samples/detail?sample_id=TWO&province=Bangkok') })
  expect(await screen.findByText('Maize · Bangkok, Central')).toBeVisible()
  expect(await screen.findByText('0.00001')).toBeVisible()
  await act(async () => { await router.navigate('/samples/detail?sample_id=ONE&province=Bangkok') })
  expect(await screen.findByText('0.00001')).toBeVisible()

  // On cached TWO: type approval text, choose <LOD filter, open the export pop-up, then jump Back to cached ONE.
  await act(async () => { await router.navigate('/samples/detail?sample_id=TWO&province=Bangkok') })
  await screen.findByText('Maize · Bangkok, Central')
  await user.type(screen.getByLabelText('Test ID (optional)'), 'draft for two')
  await user.click(within(screen.getByRole('region', { name: 'Mycotoxin results' })).getByRole('button', { name: '<LOD (1)' }))
  expect(screen.queryByText('0.00001')).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Export this sample' }))
  expect(screen.getByRole('dialog', { name: 'Export this sample' })).toBeVisible()

  await act(async () => { await router.navigate(-1) })
  expect(await screen.findByRole('heading', { level: 1, name: 'ONE' })).toBeVisible()
  await screen.findByText('0.00001')
  expect(screen.getByLabelText('Test ID (optional)')).toHaveValue('')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  const onePills = within(screen.getByRole('region', { name: 'Mycotoxin results' }))
  expect(onePills.getByRole('button', { name: 'All (2)' })).toHaveAttribute('aria-pressed', 'true')
  expect(onePills.getByRole('button', { name: '<LOD (1)' })).toHaveAttribute('aria-pressed', 'false')

  // Type new text on ONE and jump Forward to cached TWO while the destination suspends: navigation lands a moment later.
  await user.type(screen.getByLabelText('Test ID (optional)'), 'draft for one again')
  await user.click(onePills.getByRole('button', { name: '<LOD (1)' }))
  slowGate = new Promise<void>((resolve) => { releaseSlow = resolve })
  slow = true
  act(() => { void router.navigate(1) })
  expect(screen.getByText('?sample_id=ONE&province=Bangkok')).toBeInTheDocument()
  expect(screen.queryByText('?sample_id=TWO&province=Bangkok')).not.toBeInTheDocument()
  expect(screen.queryByRole('heading', { level: 1, name: 'TWO' })).not.toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 1, name: 'ONE' })).toBeVisible()

  slow = false
  await act(async () => { releaseSlow?.() })
  await waitFor(() => expect(screen.getByText('?sample_id=TWO&province=Bangkok')).toBeInTheDocument())
  expect(await screen.findByRole('heading', { level: 1, name: 'TWO' })).toBeVisible()
  await screen.findByText('0.00001')
  expect(screen.getByLabelText('Test ID (optional)')).toHaveValue('')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  const twoPills = within(screen.getByRole('region', { name: 'Mycotoxin results' }))
  expect(twoPills.getByRole('button', { name: 'All (2)' })).toHaveAttribute('aria-pressed', 'true')
})

const loadedDetail = { ...detail, mycotoxin_results: [{ ...shared, label: 'Aflatoxin B1', toxin_code: 'AFB1', value: '0.00001', is_below_lod: false }] }
const unavailable = () => Response.json({ code: 'SERVICE_UNAVAILABLE' }, { status: 503 })

async function openLoaded() {
  const request = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(loadedDetail))
  const { client } = open('/samples/detail?sample_id=A%2BB', { canAdvanceProcess: true, editScope: 'own_samples' })
  await screen.findByText('0.00001')
  const reload = () => act(async () => { await client.refetchQueries({ queryKey: ['sample-detail'] }) })
  return { request, reload }
}

it('keeps the sample and what was typed when loading it again fails, and retries', async () => {
  const user = userEvent.setup()
  const { request, reload } = await openLoaded()
  const notes = screen.getByRole('textbox', { name: 'Notes (optional)' })
  await user.type(notes, 'checked twice')
  request.mockResolvedValueOnce(unavailable())
  await reload()
  const alert = await screen.findByRole('alert')
  expect(alert.compareDocumentPosition(screen.getByText('0.00001'))).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  expect(screen.getByRole('textbox', { name: 'Notes (optional)' })).toBe(notes)
  expect(notes).toHaveValue('checked twice')
  expect(screen.getByText('Rice · Bangkok, Central')).toBeVisible()
  expect(screen.getByRole('link', { name: 'Edit' })).toBeVisible()
  request.mockResolvedValueOnce(Response.json(loadedDetail))
  await user.click(screen.getByRole('button', { name: 'Retry' }))
  await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
  expect(notes).toHaveValue('checked twice')
})

it.each([401, 403, 404])('takes the sample away when loading it again answers %i', async (status) => {
  const { request, reload } = await openLoaded()
  request.mockResolvedValueOnce(Response.json({ code: 'X' }, { status }))
  await reload()
  expect(await screen.findByRole('alert')).toBeVisible()
  expect(screen.queryByText('0.00001')).not.toBeInTheDocument()
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
  expect(screen.queryByText('Rice · Bangkok, Central')).not.toBeInTheDocument()
  expect(screen.queryByRole('textbox', { name: 'Notes (optional)' })).not.toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Edit' })).not.toBeInTheDocument()
  request.mockResolvedValueOnce(unavailable())
  await reload()
  expect(await screen.findByText('Could not load the samples.')).toBeVisible()
  expect(screen.queryByText('0.00001')).not.toBeInTheDocument()
})
