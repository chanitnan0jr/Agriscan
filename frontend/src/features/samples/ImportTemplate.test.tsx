import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { ApiError } from '../../shared/api/client'
import type { Locale } from '../../shared/i18n/locale'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import { downloadPrefilledTemplate, downloadTemplate, listTemplateColumns } from './importApi'
import { ImportTemplate } from './ImportTemplate'
import { listSamples, saveSampleFile } from './samplesApi'

vi.mock('./importApi', () => ({ downloadPrefilledTemplate: vi.fn(), downloadTemplate: vi.fn(), listTemplateColumns: vi.fn() }))
vi.mock('./samplesApi', () => ({ listSamples: vi.fn(), saveSampleFile: vi.fn() }))

const status_counts = { pending: 1, in_progress: 0, completed: 0, flagged: 0 }
const token = 'token'
const listQuery = 'province=Bangkok&page=2'
const signInAgain = vi.fn()
const csv = { blob: new Blob(['sample_id']), filename: 'template.csv' }
const workbook = { blob: new Blob(['PK']), filename: 'template.xlsx' }

function setup(mode: 'create' | 'update' = 'update', query = listQuery, updateScope: 'own_samples' | 'lab_all_samples' = 'lab_all_samples', locale: Locale = 'en') {
  localStorage.setItem('agriscan-locale', locale)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const ui = render(<LocaleProvider><QueryClientProvider client={client}>
    <ImportTemplate mode={mode} token={token} listQuery={query} updateScope={updateScope} userId={7} signInAgain={signInAgain} />
  </QueryClientProvider></LocaleProvider>)
  return { ...ui, user: userEvent.setup() }
}

afterEach(() => vi.resetAllMocks())

it('offers standard CSV and Excel downloads, with no prefill for the create mode', async () => {
  vi.mocked(downloadTemplate).mockResolvedValueOnce(csv).mockResolvedValueOnce(workbook)
  const { user } = setup('create')
  expect(screen.getByRole('region', { name: 'Download a template' })).toHaveTextContent('Columns for sample details')
  expect(screen.queryByRole('button', { name: /use sample ids/i })).toBeNull()
  await user.click(screen.getByRole('button', { name: 'CSV' }))
  await user.click(screen.getByRole('button', { name: 'Excel (.xlsx)' }))
  expect(downloadTemplate).toHaveBeenNthCalledWith(1, 'create', 'csv', token, expect.any(AbortSignal))
  expect(downloadTemplate).toHaveBeenNthCalledWith(2, 'create', 'xlsx', token, expect.any(AbortSignal))
  expect(saveSampleFile).toHaveBeenCalledWith(csv.blob, csv.filename)
  expect(saveSampleFile).toHaveBeenCalledWith(workbook.blob, workbook.filename)
})

it('loads the previous server-filtered page on demand and exports only chosen result columns', async () => {
  const data = [{ sample_id: '0001', sub_type: 'Rice', province: 'Bangkok', region: 'Central', district: 'Mueang', food_feed_type: null, collection_date: null,
    received_at: '2026-06-26', status: 'pending' as const, tested_toxin_count: 0, positive_toxin_count: 0 }]
  vi.mocked(listSamples).mockResolvedValue({ data, total: 26, page: 2, page_size: 25, status_counts })
  vi.mocked(listTemplateColumns).mockResolvedValue(['screening_result', 'AFB1', 'DON'])
  vi.mocked(downloadPrefilledTemplate).mockResolvedValue(workbook)
  const { user } = setup()
  expect(listSamples).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: /use sample ids/i }))
  const afb1 = await screen.findByRole('checkbox', { name: 'AFB1' })
  expect(listSamples).toHaveBeenCalledWith(listQuery, token, expect.any(AbortSignal))
  expect(screen.getByText('Sample IDs on the list page · 1')).toBeVisible()
  const download = screen.getByRole('button', { name: 'Download Excel with IDs' })
  expect(download).toBeDisabled()
  await user.click(afb1)
  await user.click(screen.getByRole('checkbox', { name: 'Screening result' }))
  await user.click(screen.getByRole('checkbox', { name: 'Screening result' }))
  await user.click(download)
  expect(downloadPrefilledTemplate).toHaveBeenCalledWith(['0001'], ['AFB1'], token, expect.any(AbortSignal))
  expect(saveSampleFile).toHaveBeenCalledWith(workbook.blob, workbook.filename)
})

it('says which columns the update template holds', () => {
  setup()
  expect(screen.getByRole('region', { name: 'Download a template' })).toHaveTextContent('Sample ID, screening result and toxin columns')
  expect(screen.queryByText('Columns for sample details')).toBeNull()
})

it('shows an empty state for a page without samples', async () => {
  vi.mocked(listSamples).mockResolvedValue({ data: [], total: 0, page: 2, page_size: 25, status_counts })
  vi.mocked(listTemplateColumns).mockResolvedValue(['AFB1'])
  const { user } = setup()
  await user.click(screen.getByRole('button', { name: /use sample ids/i }))
  expect(await screen.findByText('There are no eligible samples on that page.')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Download Excel with IDs' })).toBeNull()
})

it('shows failure if the selected page cannot be loaded', async () => {
  vi.mocked(listSamples).mockRejectedValue(new Error('offline'))
  vi.mocked(listTemplateColumns).mockResolvedValue(['AFB1'])
  const { user } = setup()
  await user.click(screen.getByRole('button', { name: /use sample ids/i }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not download the template')
})

it('shows a sign-in action when a template download finds the session ended', async () => {
  vi.mocked(downloadTemplate).mockRejectedValue(new ApiError(401, 'MISSING_TOKEN', ''))
  const { user } = setup()
  await user.click(screen.getByRole('button', { name: 'CSV' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Your session has expired')
  await user.click(screen.getByRole('button', { name: 'Sign in' }))
  expect(signInAgain).toHaveBeenCalledOnce()
})

it('disables downloads while one is pending and aborts on unmount', async () => {
  let rejectDownload: (error: Error) => void = () => { throw new Error('Download was not started') }
  vi.mocked(downloadTemplate).mockImplementation(() => new Promise((_, reject) => { rejectDownload = reject }))
  const { user, unmount } = setup()
  await user.click(screen.getByRole('button', { name: 'CSV' }))
  expect(screen.getByRole('button', { name: 'Excel (.xlsx)' })).toBeDisabled()
  expect(screen.getByText('Downloading…')).toBeVisible()
  unmount()
  rejectDownload(new Error('cancelled'))
  await waitFor(() => expect(vi.mocked(downloadTemplate).mock.calls[0]?.[3].aborted).toBe(true))
  expect(saveSampleFile).not.toHaveBeenCalled()
})

it('reports an expired session from the column catalog even when the sample list loads', async () => {
  vi.mocked(listSamples).mockResolvedValue({ data: [], total: 0, page: 2, page_size: 25, status_counts })
  vi.mocked(listTemplateColumns).mockRejectedValue(new ApiError(401, 'MISSING_TOKEN', ''))
  const { user } = setup()
  await user.click(screen.getByRole('button', { name: /use sample ids/i }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Your session has expired')
})

it('admits only one of two download events dispatched before a rerender', () => {
  vi.mocked(downloadTemplate).mockImplementation(() => new Promise(() => {}))
  setup()
  const csvButton = screen.getByRole('button', { name: 'CSV' })
  const excelButton = screen.getByRole('button', { name: 'Excel (.xlsx)' })
  act(() => {
    csvButton.click()
    excelButton.click()
  })
  expect(downloadTemplate).toHaveBeenCalledOnce()
  expect(downloadTemplate).toHaveBeenCalledWith('update', 'csv', token, expect.any(AbortSignal))
})

it('treats a forbidden template request as a plain failure, not a session expiry', async () => {
  vi.mocked(downloadTemplate).mockRejectedValue(new ApiError(403, 'INSUFFICIENT_PERMISSION', ''))
  const { user } = setup()
  await user.click(screen.getByRole('button', { name: 'CSV' }))
  const alert = await screen.findByRole('alert')
  expect(alert).toHaveTextContent('Could not download the template')
  expect(alert).not.toHaveTextContent('Your session has expired')
  expect(screen.queryByRole('button', { name: 'Sign in' })).toBeNull()
})

it('keeps the loading state until every prefill source is ready', async () => {
  vi.mocked(listSamples).mockResolvedValue({ data: [], total: 0, page: 2, page_size: 25, status_counts })
  vi.mocked(listTemplateColumns).mockImplementation(() => new Promise(() => {}))
  const { user } = setup()
  await user.click(screen.getByRole('button', { name: /use sample ids/i }))
  expect(await screen.findByText('Loading…')).toBeVisible()
})

it('refetches the prefill list when the list page filter changes', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const row = { sample_id: '0001', sub_type: 'Rice', province: 'Bangkok', region: 'Central', district: 'Mueang', food_feed_type: null, collection_date: null,
    received_at: '2026-06-26', status: 'pending' as const, tested_toxin_count: 0, positive_toxin_count: 0 }
  const originalPage = { data: [row], total: 26, page: 2, page_size: 25, status_counts }
  vi.mocked(listSamples).mockResolvedValueOnce(originalPage).mockResolvedValueOnce({
    ...originalPage, data: [{ ...row, sample_id: '0002', province: 'ChiangMai' }],
  })
  vi.mocked(downloadPrefilledTemplate).mockResolvedValue(workbook)
  vi.mocked(listTemplateColumns).mockResolvedValue(['AFB1'])
  const ui = render(<LocaleProvider><QueryClientProvider client={client}>
    <ImportTemplate mode="update" token={token} listQuery="province=Bangkok" updateScope="lab_all_samples" userId={7} signInAgain={signInAgain} />
  </QueryClientProvider></LocaleProvider>)
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: /use sample ids/i }))
  await screen.findByRole('checkbox', { name: 'AFB1' })
  expect(listSamples).toHaveBeenCalledWith('province=Bangkok', token, expect.any(AbortSignal))
  expect(client.getQueryData(['import-template-samples', 'province=Bangkok'])).toEqual(originalPage)
  expect(client.getQueryData(['import-template-columns'])).toEqual(['AFB1'])
  ui.rerender(<LocaleProvider><QueryClientProvider client={client}>
    <ImportTemplate mode="update" token={token} listQuery="province=ChiangMai" updateScope="lab_all_samples" userId={7} signInAgain={signInAgain} />
  </QueryClientProvider></LocaleProvider>)
  await waitFor(() => expect(listSamples).toHaveBeenCalledWith('province=ChiangMai', token, expect.any(AbortSignal)))
  await user.click(await screen.findByRole('checkbox', { name: 'AFB1' }))
  await user.click(screen.getByRole('button', { name: 'Download Excel with IDs' }))
  expect(downloadPrefilledTemplate).toHaveBeenCalledExactlyOnceWith(['0002'], ['AFB1'], token, expect.any(AbortSignal))
})

it('does not save a template that resolved after the request was aborted', async () => {
  let resolveDownload: (d: typeof csv) => void = () => { throw new Error('Download was not started') }
  vi.mocked(downloadTemplate).mockImplementation(() => new Promise(resolve => { resolveDownload = resolve }))
  const { user, unmount } = setup()
  await user.click(screen.getByRole('button', { name: 'CSV' }))
  unmount()
  await act(async () => resolveDownload(csv))
  expect(saveSampleFile).not.toHaveBeenCalled()
})

const owned = { sample_id: 'OWN', recorded_by_id: 7, sub_type: 'Rice', province: 'Bangkok', region: 'Central', district: '',
  food_feed_type: null, collection_date: null, received_at: '2026-06-26', status: 'pending' as const, tested_toxin_count: 0, positive_toxin_count: 0 }
const other = { ...owned, sample_id: 'OTHER', recorded_by_id: 8 }
const unassigned = { ...owned, sample_id: 'UNASSIGNED', recorded_by_id: null }

const messages = [
  {
    locale: 'en',
    open: 'Use Sample IDs from the list page',
    download: 'Download Excel with IDs',
    partial: '1 of 3 samples on this page can be used. You can record results only for samples you recorded.',
    reason: 'You can record results only for samples you recorded.',
    all: 'Sample IDs on the list page · 1',
  },
  {
    locale: 'th',
    open: 'ใช้รหัสตัวอย่างจากหน้ารายการ',
    download: 'ดาวน์โหลด Excel พร้อมรหัส',
    partial: 'ใช้ตัวอย่างในหน้านี้ได้ 1 จาก 3 รายการ คุณบันทึกผลตรวจได้เฉพาะตัวอย่างที่คุณบันทึกเอง',
    reason: 'คุณบันทึกผลตรวจได้เฉพาะตัวอย่างที่คุณบันทึกเอง',
    all: 'รหัสตัวอย่างในหน้ารายการ · 1',
  },
] as const

it.each(messages)('explains a partially eligible page and downloads only its own IDs ($locale)', async (copy) => {
  vi.mocked(listSamples).mockResolvedValue({ data: [owned, other, unassigned], total: 28, page: 2, page_size: 25, status_counts })
  vi.mocked(listTemplateColumns).mockResolvedValue(['AFB1'])
  vi.mocked(downloadPrefilledTemplate).mockResolvedValue(workbook)
  const { user } = setup('update', listQuery, 'own_samples', copy.locale)
  const prefill = screen.getByRole('button', { name: copy.open })
  expect(prefill).toHaveAttribute('aria-expanded', 'false')
  await user.click(prefill)
  expect(await screen.findByText(copy.partial)).toBeVisible()
  await user.click(screen.getByRole('checkbox', { name: 'AFB1' }))
  await user.click(screen.getByRole('button', { name: copy.download }))
  expect(downloadPrefilledTemplate).toHaveBeenCalledExactlyOnceWith(['OWN'], ['AFB1'], token, expect.any(AbortSignal))
})

it.each(messages)('explains why no IDs on a nonempty page can be used ($locale)', async (copy) => {
  vi.mocked(listSamples).mockResolvedValue({ data: [other, unassigned], total: 27, page: 2, page_size: 25, status_counts })
  vi.mocked(listTemplateColumns).mockResolvedValue(['AFB1'])
  const { user } = setup('update', listQuery, 'own_samples', copy.locale)
  await user.click(screen.getByRole('button', { name: copy.open }))
  expect(await screen.findByText(copy.reason)).toBeVisible()
  expect(screen.queryByRole('button', { name: copy.download })).not.toBeInTheDocument()
  expect(downloadPrefilledTemplate).not.toHaveBeenCalled()
})

it.each(messages)('keeps the page count when all IDs can be used ($locale)', async (copy) => {
  vi.mocked(listSamples).mockResolvedValue({ data: [owned], total: 26, page: 2, page_size: 25, status_counts })
  vi.mocked(listTemplateColumns).mockResolvedValue(['AFB1'])
  const { user } = setup('update', listQuery, 'own_samples', copy.locale)
  await user.click(screen.getByRole('button', { name: copy.open }))
  expect(await screen.findByText(copy.all)).toBeVisible()
  expect(screen.queryByText(copy.reason)).not.toBeInTheDocument()
})
