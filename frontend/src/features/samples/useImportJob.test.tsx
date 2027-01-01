import { QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ApiError } from '../../shared/api/client'
import { createQueryClient } from '../../shared/api/queryClient'
import { getImportJob, type ImportJobDetail } from './importApi'
import { useImportJob } from './useImportJob'

vi.mock('./importApi', async (importOriginal) => ({
  ...await importOriginal<typeof import('./importApi')>(),
  getImportJob: vi.fn(),
}))

const done: ImportJobDetail = {
  id: 12, user_name: 'Ann', filename: 'batch.csv', mode: 'create', status: 'completed', error_code: null, total_rows: 40, processed_rows: 40,
  created_count: 1, overwritten_count: 0, updated_count: 0, skipped_count: 0, unmatched_count: 0, failed_count: 0,
  created_at: '2026-12-25T08:00:00Z', unmatched_sample_ids: [], failed_rows: [],
}
const running: ImportJobDetail = { ...done, status: 'processing', processed_rows: 10 }
const mockJob = vi.mocked(getImportJob)
const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })

function watch(watchers = 1) {
  const client = createQueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } })
  const invalidate = vi.spyOn(client, 'invalidateQueries')
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
  const views = Array.from({ length: watchers }, () => renderHook(() => useImportJob(12, 'token'), { wrapper }))
  const refreshed = () => invalidate.mock.calls.filter(([filters]) => filters?.queryKey?.[0] === 'sample-list').length
  return { client, invalidate, views, refreshed, wrapper }
}

beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }))
afterEach(() => {
  vi.useRealTimers()
  vi.resetAllMocks()
})

it('refreshes what is on screen and the history once when a watched job ends, however many watch it', async () => {
  mockJob.mockResolvedValue(running)
  const { invalidate, refreshed } = watch(2)
  await pass(600)
  expect(refreshed()).toBe(0)
  mockJob.mockResolvedValue(done)
  await pass(600)
  expect(refreshed()).toBe(1)
  expect(invalidate.mock.calls.map(([filters]) => filters)).toEqual([
    { queryKey: ['sample-list'], refetchType: 'active' },
    { queryKey: ['sample-detail'], refetchType: 'active' },
    { queryKey: ['sample-filter-options'], refetchType: 'active' },
    { queryKey: ['sample-export-count'], refetchType: 'active' },
    { queryKey: ['import-template-samples'], refetchType: 'active' },
    { queryKey: ['import-jobs', 'list'] },
  ])
  const calls = mockJob.mock.calls.length
  await pass(10_000)
  expect(mockJob).toHaveBeenCalledTimes(calls)
})

it('refreshes for a job that had ended when first asked, but not each time it is viewed again', async () => {
  mockJob.mockResolvedValue(done)
  const { refreshed, wrapper } = watch()
  await pass(0)
  expect(refreshed()).toBe(1)
  await pass(31_000)
  renderHook(() => useImportJob(12, 'token'), { wrapper })
  await pass(0)
  expect(mockJob).toHaveBeenCalledTimes(2)
  expect(refreshed()).toBe(1)
})

it.each([
  [401, 'INVALID_TOKEN'], [403, 'INSUFFICIENT_PERMISSION'], [404, 'NOT_FOUND'],
])('stops asking after HTTP %s', async (status, code) => {
  mockJob.mockResolvedValueOnce(running).mockRejectedValue(new ApiError(status, code, ''))
  watch()
  await pass(600)
  await pass(10_000)
  expect(mockJob).toHaveBeenCalledTimes(2)
})

it('keeps asking through a passing failure', async () => {
  mockJob.mockResolvedValueOnce(running).mockRejectedValue(new ApiError(503, 'SERVICE_UNAVAILABLE', ''))
  watch()
  await pass(5000)
  expect(mockJob.mock.calls.length).toBeGreaterThan(3)
})
