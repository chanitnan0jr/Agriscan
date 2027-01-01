import { QueryObserver } from '@tanstack/react-query'
import { expect, it, vi } from 'vitest'
import { ApiError } from './client'
import { createQueryClient } from './queryClient'

it('runs queries and mutations while the browser is offline and keeps the caller defaults', () => {
  const bare = createQueryClient()
  expect(bare.getDefaultOptions().queries?.networkMode).toBe('always')
  expect(bare.getDefaultOptions().queries?.refetchOnReconnect).toBe(true)
  expect(bare.getDefaultOptions().mutations?.networkMode).toBe('always')

  const custom = createQueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: 30_000, networkMode: 'online', refetchOnReconnect: false },
      mutations: { retry: false, networkMode: 'online' },
    },
  })
  expect(custom.getDefaultOptions().queries).toMatchObject({
    retry: false, staleTime: 30_000, networkMode: 'always', refetchOnReconnect: false,
  })
  expect(custom.getDefaultOptions().mutations).toMatchObject({ retry: false, networkMode: 'always' })
})

it('empties a query when the access is gone, and a later failure leaves it empty', async () => {
  const client = createQueryClient({ defaultOptions: { queries: { retry: false } } })
  const queryFn = vi.fn()
    .mockResolvedValueOnce({ rows: 1 })
    .mockRejectedValueOnce(new ApiError(403, 'DENIED', ''))
    .mockRejectedValueOnce(new ApiError(503, 'UNAVAILABLE', ''))
  await expect(client.fetchQuery({ queryKey: ['rows'], queryFn })).resolves.toEqual({ rows: 1 })
  expect(client.getQueryState(['rows'])?.dataUpdatedAt).toBeGreaterThan(0)

  await expect(client.fetchQuery({ queryKey: ['rows'], queryFn })).rejects.toMatchObject({ status: 403 })
  expect(queryFn).toHaveBeenCalledTimes(2)
  expect(client.getQueryData(['rows'])).toBeUndefined()
  expect(client.getQueryState(['rows'])?.dataUpdatedAt).toBe(0)

  await expect(client.fetchQuery({ queryKey: ['rows'], queryFn })).rejects.toMatchObject({ status: 503 })
  expect(queryFn).toHaveBeenCalledTimes(3)
  expect(client.getQueryData(['rows'])).toBeUndefined()
})

it.each([401, 403])('forgets what is held for other addresses at a %i, but not what is on screen', async (status) => {
  const client = createQueryClient({ defaultOptions: { queries: { retry: false } } })
  await Promise.all(['earlier', 'shown'].map((key) => client.fetchQuery({ queryKey: [key], queryFn: () => ({ rows: 1 }) })))
  const leave = new QueryObserver(client, { queryKey: ['shown'], queryFn: () => ({ rows: 1 }), staleTime: Infinity }).subscribe(() => undefined)
  await expect(client.fetchQuery({ queryKey: ['now'], queryFn: () => Promise.reject(new ApiError(status, 'DENIED', '')) })).rejects.toMatchObject({ status })
  expect(client.getQueryState(['earlier'])).toMatchObject({ data: undefined, status: 'pending', dataUpdatedAt: 0 })
  expect(client.getQueryData(['shown'])).toEqual({ rows: 1 })
  leave()
})

it('forgets only the thing itself when it is gone', async () => {
  const client = createQueryClient({ defaultOptions: { queries: { retry: false } } })
  const queryFn = vi.fn().mockResolvedValueOnce({ id: 'A' }).mockRejectedValueOnce(new ApiError(404, 'NOT_FOUND', ''))
  await client.fetchQuery({ queryKey: ['other'], queryFn: () => ({ id: 'B' }) })
  await client.fetchQuery({ queryKey: ['one'], queryFn })
  await expect(client.fetchQuery({ queryKey: ['one'], queryFn })).rejects.toMatchObject({ status: 404 })
  expect(client.getQueryData(['one'])).toBeUndefined()
  expect(client.getQueryData(['other'])).toEqual({ id: 'B' })
})

it('keeps the loaded data when loading it again fails without losing access', async () => {
  const client = createQueryClient({ defaultOptions: { queries: { retry: false } } })
  const queryFn = vi.fn()
    .mockResolvedValueOnce({ rows: 1 })
    .mockRejectedValueOnce(new ApiError(503, 'UNAVAILABLE', ''))
  await expect(client.fetchQuery({ queryKey: ['rows'], queryFn })).resolves.toEqual({ rows: 1 })
  const updated = client.getQueryState(['rows'])?.dataUpdatedAt
  expect(updated).toBeGreaterThan(0)

  await expect(client.fetchQuery({ queryKey: ['rows'], queryFn })).rejects.toMatchObject({ status: 503 })
  expect(queryFn).toHaveBeenCalledTimes(2)
  expect(client.getQueryData(['rows'])).toEqual({ rows: 1 })
  expect(client.getQueryState(['rows'])?.dataUpdatedAt).toBe(updated)
})
