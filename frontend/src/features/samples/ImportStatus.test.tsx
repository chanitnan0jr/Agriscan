import { QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ApiError } from '../../shared/api/client'
import { createQueryClient } from '../../shared/api/queryClient'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import { getImportJob, type ImportJobDetail } from './importApi'
import { ImportStatus } from './ImportStatus'

vi.mock('./importApi', async (importOriginal) => ({
  ...await importOriginal<typeof import('./importApi')>(),
  getImportJob: vi.fn(),
}))

const running: ImportJobDetail = {
  id: 12, user_name: 'Ann', filename: 'batch.csv', mode: 'create', status: 'processing', error_code: null, total_rows: 40, processed_rows: 10,
  created_count: 1, overwritten_count: 2, updated_count: 4, skipped_count: 8, unmatched_count: 0, failed_count: 0,
  created_at: '2026-12-25T08:00:00Z', unmatched_sample_ids: [], failed_rows: [],
}
const mockJob = vi.mocked(getImportJob)
const signInAgain = vi.fn()
const onDismiss = vi.fn()
const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })

function renderStatus() {
  const client = createQueryClient({ defaultOptions: { queries: { retry: false } } })
  const view = render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <LocaleProvider><ImportStatus id={12} token="token" signInAgain={signInAgain} search="?province=Bangkok" onDismiss={onDismiss} /></LocaleProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  )
  return { ...view, user: userEvent.setup({ advanceTimers: vi.advanceTimersByTime }) }
}

beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }))
afterEach(() => {
  vi.useRealTimers()
  vi.resetAllMocks()
})

it('follows the running job in a polite line that leads back to it, then says what was saved', async () => {
  mockJob.mockResolvedValueOnce({ ...running, status: 'queued' }).mockResolvedValueOnce(running)
    .mockResolvedValue({ ...running, status: 'completed' })
  const { user, container } = renderStatus()
  expect(screen.getByText('Loading import…')).toBeVisible()
  await pass(0)
  expect(screen.getByText('Importing batch.csv · Waiting to start')).toBeVisible()
  expect(container.querySelector('[aria-live="polite"]')).toHaveTextContent('Importing batch.csv · Waiting to start')
  expect(screen.getByRole('link', { name: 'View import' })).toHaveAttribute('href', '/samples/import?province=Bangkok')
  await pass(600)
  expect(screen.getByText('10 of 40 rows handled')).toHaveAttribute('aria-live', 'off')
  await pass(600)
  expect(screen.getByText('Import finished: batch.csv · Samples saved: 7')).toBeVisible()
  expect(container.firstElementChild).toHaveAttribute('data-tone', 'completed')
  await user.click(screen.getByRole('button', { name: 'Dismiss' }))
  expect(onDismiss).toHaveBeenCalledOnce()
})

it('says when the job stopped', async () => {
  mockJob.mockResolvedValue({ ...running, status: 'failed', created_count: 0, overwritten_count: 0, updated_count: 0 })
  renderStatus()
  await pass(0)
  expect(screen.getByText('Import stopped: batch.csv · Samples saved: 0')).toBeVisible()
})

it('hides on dismissal while the job runs but goes on watching it', async () => {
  mockJob.mockResolvedValue(running)
  const { user, container } = renderStatus()
  await pass(0)
  await user.click(screen.getByRole('button', { name: 'Dismiss' }))
  expect(container).toBeEmptyDOMElement()
  expect(onDismiss).not.toHaveBeenCalled()
  const calls = mockJob.mock.calls.length
  await pass(3000)
  expect(mockJob.mock.calls.length).toBeGreaterThan(calls)
})

it('stays hidden when a later check of the running job fails', async () => {
  mockJob.mockResolvedValueOnce(running).mockRejectedValue(new ApiError(503, 'SERVICE_UNAVAILABLE', ''))
  const { user, container } = renderStatus()
  await pass(0)
  await user.click(screen.getByRole('button', { name: 'Dismiss' }))
  const calls = mockJob.mock.calls.length
  await pass(600)
  expect(mockJob.mock.calls.length).toBeGreaterThan(calls)
  expect(container).toBeEmptyDOMElement()
})

it('offers sign-in when the session ended, and stops asking', async () => {
  mockJob.mockResolvedValueOnce(running).mockRejectedValue(new ApiError(401, 'INVALID_TOKEN', ''))
  const { user } = renderStatus()
  await pass(600)
  expect(screen.getByText(/session has expired/)).toBeVisible()
  expect(screen.queryByText('Could not check the import.')).not.toBeInTheDocument()
  await pass(10_000)
  expect(mockJob).toHaveBeenCalledTimes(2)
  await user.click(screen.getByRole('button', { name: 'Sign in' }))
  expect(signInAgain).toHaveBeenCalledOnce()
})

it('keeps the last progress when a check fails', async () => {
  mockJob.mockResolvedValueOnce(running).mockRejectedValue(new ApiError(503, 'SERVICE_UNAVAILABLE', ''))
  renderStatus()
  await pass(600)
  expect(screen.getByText('10 of 40 rows handled')).toBeVisible()
  expect(screen.getByText('Could not check the import.')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Sign in' })).not.toBeInTheDocument()
})

it('says when the job cannot be read at all, and can be dismissed for good', async () => {
  mockJob.mockRejectedValue(new ApiError(404, 'NOT_FOUND', ''))
  const { user } = renderStatus()
  await pass(0)
  expect(screen.getAllByText('Could not check the import.')).toHaveLength(1)
  await user.click(screen.getByRole('button', { name: 'Dismiss' }))
  expect(onDismiss).toHaveBeenCalledOnce()
})

it('shows a dismissed load again when the first answer fails, then lets Dismiss end it', async () => {
  let rejectFirst: (reason: unknown) => void = () => undefined
  mockJob.mockImplementationOnce(() => new Promise<ImportJobDetail>((_resolve, reject) => { rejectFirst = reject }))
  const { user, container } = renderStatus()
  expect(screen.getByText('Loading import…')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Dismiss' }))
  expect(container).toBeEmptyDOMElement()
  expect(onDismiss).not.toHaveBeenCalled()
  await act(async () => { rejectFirst(new ApiError(503, 'SERVICE_UNAVAILABLE', '')) })
  expect(await screen.findByText('Could not check the import.')).toBeVisible()
  expect(onDismiss).not.toHaveBeenCalled()
  const calls = mockJob.mock.calls.length
  await pass(10_000)
  expect(mockJob).toHaveBeenCalledTimes(calls)
  await user.click(screen.getByRole('button', { name: 'Dismiss' }))
  expect(onDismiss).toHaveBeenCalledOnce()
})

it('keeps watching when dismissed before the first answer, without aborting, and refreshes the list once', async () => {
  let release: (job: ImportJobDetail) => void = () => undefined
  mockJob.mockImplementation((_id, _token, signal) => new Promise<ImportJobDetail>((resolve, reject) => {
    release = resolve
    signal.addEventListener('abort', () => { reject(signal.reason) })
  }))
  function Host() {
    const [jobId, setJobId] = useState<number | null>(12)
    if (jobId === null) return null
    return <ImportStatus id={jobId} token="token" signInAgain={signInAgain} search="?province=Bangkok" onDismiss={() => { onDismiss(); setJobId(null) }} />
  }
  const client = createQueryClient({ defaultOptions: { queries: { retry: false } } })
  const invalidate = vi.spyOn(client, 'invalidateQueries')
  const view = render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <LocaleProvider><Host /></LocaleProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  )
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  expect(screen.getByText('Loading import…')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Dismiss' }))
  expect(view.container).toBeEmptyDOMElement()
  expect(onDismiss).not.toHaveBeenCalled()
  const signal = mockJob.mock.calls[0]?.[2]
  expect(signal?.aborted).toBe(false)
  mockJob.mockResolvedValue({ ...running, status: 'completed', processed_rows: 40, created_count: 3 })
  await act(async () => { release(running) })
  await pass(600)
  expect(signal?.aborted).toBe(false)
  expect(invalidate.mock.calls.filter(([filters]) => filters?.queryKey?.[0] === 'sample-list')).toHaveLength(1)
  expect(onDismiss).not.toHaveBeenCalled()
})
