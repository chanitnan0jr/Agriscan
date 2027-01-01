import { QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ApiError } from '../../shared/api/client'
import { createQueryClient } from '../../shared/api/queryClient'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import { getImportJob, type ImportJobDetail } from './importApi'
import { ImportJob } from './ImportJob'

vi.mock('./importApi', async (importOriginal) => ({
  ...await importOriginal<typeof import('./importApi')>(),
  getImportJob: vi.fn(),
}))

const done: ImportJobDetail = {
  id: 12, user_name: 'Ann', filename: 'batch.csv', mode: 'create', status: 'completed', error_code: null, total_rows: 40, processed_rows: 40,
  created_count: 1, overwritten_count: 0, updated_count: 0, skipped_count: 0, unmatched_count: 0, failed_count: 0,
  created_at: '2026-12-25T08:00:00Z', unmatched_sample_ids: [], failed_rows: [],
}
const failure = { row_number: 3, sample_id: 'OTHER-2', code: 'DUPLICATE_REQUIRES_CONFIRMATION', import_error: 'Existing ID', raw_row: {} }
const badDate = { ...failure, row_number: 9, sample_id: 'X-9', code: 'INVALID_DATE', import_error: 'Date not valid' }
const mockJob = vi.mocked(getImportJob)
const signInAgain = vi.fn()

function renderJob() {
  const client = createQueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } })
  const invalidate = vi.spyOn(client, 'invalidateQueries')
  const view = render(
    <QueryClientProvider client={client}><LocaleProvider><ImportJob id={12} token="test-token" signInAgain={signInAgain} /></LocaleProvider></QueryClientProvider>,
  )
  return { ...view, invalidate, user: userEvent.setup({ advanceTimers: vi.advanceTimersByTime }) }
}

const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })

function statValue(label: string) {
  const value = screen.getByText(label, { selector: 'dt' }).nextElementSibling
  if (!value) throw new Error(`No value next to ${label}`)
  return value
}

beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }))
afterEach(() => {
  vi.useRealTimers()
  vi.resetAllMocks()
})

it('follows a running job to its result: often at first, then every two seconds, and not after the end', async () => {
  mockJob.mockResolvedValue({ ...done, status: 'processing', processed_rows: 10 })
  mockJob.mockResolvedValueOnce({ ...done, status: 'queued', processed_rows: 0 })
  const { invalidate } = renderJob()
  expect(screen.getByText('Loading import…')).toBeVisible()
  await pass(0)
  expect(screen.getByRole('heading', { name: 'Import results' })).toHaveFocus()
  expect(mockJob).toHaveBeenCalledExactlyOnceWith(12, 'test-token', expect.any(AbortSignal))
  expect(screen.getByText('batch.csv · Import no. 12')).toBeVisible()
  expect(screen.getByText('Waiting to start')).toBeVisible()
  expect(screen.getByRole('progressbar', { name: 'Rows handled' })).toHaveAttribute('value', '0')

  await pass(600)
  expect(screen.getByText('10 of 40 rows handled')).toBeVisible()
  expect(screen.getByRole('progressbar', { name: 'Rows handled' })).toHaveAttribute('value', '10')
  expect(screen.getByRole('progressbar', { name: 'Rows handled' })).toHaveAttribute('max', '40')
  expect(screen.getByText(/You can close this window/)).toBeVisible()
  expect(screen.queryByText('No samples were saved.')).toBeNull()
  await pass(1700)
  expect(mockJob).toHaveBeenCalledTimes(5)
  await pass(1000)
  expect(mockJob).toHaveBeenCalledTimes(5)
  expect(invalidate).not.toHaveBeenCalled()

  mockJob.mockResolvedValue(done)
  await pass(1200)
  expect(mockJob).toHaveBeenCalledTimes(6)
  expect(statValue('Created')).toHaveTextContent('1')
  expect(screen.queryByRole('progressbar')).toBeNull()
  expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey)).toEqual(expect.arrayContaining([['import-jobs', 'list'], ['sample-list']]))
  await pass(10_000)
  expect(mockJob).toHaveBeenCalledTimes(6)
})

it('keeps the progress and keeps asking when one request fails, but stops when the session ended', async () => {
  const running: ImportJobDetail = { ...done, status: 'processing', processed_rows: 10 }
  mockJob.mockResolvedValueOnce(running).mockRejectedValueOnce(new ApiError(503, 'SERVICE_UNAVAILABLE', '', 'req-1'))
    .mockResolvedValueOnce({ ...running, processed_rows: 20 }).mockRejectedValue(new ApiError(401, 'INVALID_TOKEN', ''))
  const { user } = renderJob()
  await pass(600)
  expect(screen.getByRole('alert')).toHaveTextContent('req-1')
  expect(screen.getByText('10 of 40 rows handled')).toBeVisible()
  await pass(600)
  expect(screen.queryByRole('alert')).toBeNull()
  expect(screen.getByText('20 of 40 rows handled')).toBeVisible()
  await pass(600)
  expect(mockJob).toHaveBeenCalledTimes(4)
  await pass(10_000)
  expect(mockJob).toHaveBeenCalledTimes(4)
  await user.click(screen.getByRole('button', { name: 'Sign in' }))
  expect(signInAgain).toHaveBeenCalledOnce()
})

it('offers another try when the job cannot be read at all', async () => {
  mockJob.mockRejectedValueOnce(new ApiError(503, 'SERVICE_UNAVAILABLE', '')).mockResolvedValue(done)
  const { user } = renderJob()
  await pass(5000)
  expect(mockJob).toHaveBeenCalledOnce()
  await user.click(screen.getByRole('button', { name: 'Try again' }))
  await pass(0)
  expect(statValue('Created')).toHaveTextContent('1')
})

it('reports every count, the rows with errors and the IDs that were not found', async () => {
  mockJob.mockResolvedValue({
    ...done, created_count: 1, overwritten_count: 2, updated_count: 3, skipped_count: 4, failed_rows: [failure, badDate], unmatched_sample_ids: ['MISSING'],
  })
  renderJob()
  await pass(0)
  expect(['Created', 'Overwritten', 'Updated', 'Skipped'].map(label => statValue(label).textContent)).toEqual(['1', '2', '3', '4'])
  expect(screen.getByText('Existing ID')).toBeVisible()
  expect(screen.getByText('MISSING')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Download error report (CSV)' })).toBeVisible()
  expect(screen.getByText(/Some rows need attention/)).toBeVisible()
  expect(screen.getByText(/Some Sample IDs changed/)).toBeVisible()
  expect(screen.queryByRole('alert')).toBeNull()
})

it.each([
  ['only new samples', { created_count: 1 }, false, false],
  ['only overwritten, with an error', { created_count: 0, overwritten_count: 3, failed_rows: [badDate] }, true, false],
  ['only updated, with an ID not found', { created_count: 0, updated_count: 3, unmatched_sample_ids: ['MISSING'] }, true, false],
  ['nothing saved', { created_count: 0, failed_rows: [badDate] }, false, true],
] as const)('says what the counts mean: %s', async (_name, counts, partial, none) => {
  mockJob.mockResolvedValue({ ...done, ...counts, failed_rows: 'failed_rows' in counts ? [...counts.failed_rows] : [], unmatched_sample_ids: 'unmatched_sample_ids' in counts ? [...counts.unmatched_sample_ids] : [] })
  renderJob()
  await pass(0)
  expect(screen.queryAllByText(/Some rows need attention/)).toHaveLength(partial ? 1 : 0)
  expect(screen.queryAllByText('No samples were saved.')).toHaveLength(none ? 1 : 0)
  expect(screen.queryByText(/Some Sample IDs changed/)).toBeNull()
})

it.each([
  ['INSUFFICIENT_PERMISSION', /account is closed or may no longer import/],
  ['INVALID_FILE_FORMAT', /file could not be read/],
  ['INTERNAL_ERROR', /problem in the system/],
  [null, /problem in the system/],
] as const)('explains why a job stopped (%s) and that saved rows stay', async (error_code, text) => {
  mockJob.mockResolvedValue({ ...done, status: 'failed', error_code, processed_rows: 7, created_count: 5 })
  renderJob()
  await pass(0)
  const alert = screen.getByRole('alert')
  expect(alert).toHaveTextContent(text)
  expect(alert).toHaveTextContent('7 of 40 rows handled')
  expect(statValue('Created')).toHaveTextContent('5')
})
