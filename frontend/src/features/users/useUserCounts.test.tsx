import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { useUserCounts } from './useUserCounts'

const totals: Readonly<Record<string, number>> = {
  '/api/v1/users?status=active&page_size=1': 5,
  '/api/v1/users?status=inactive&page_size=1': 2,
  '/api/v1/users?role=administrator&page_size=1': 3,
}

function server(failing: () => boolean = () => false) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => (
    failing() && String(input).includes('inactive')
      ? Response.json({}, { status: 500 })
      : Response.json({ data: [], total: totals[String(input)], page: 1, page_size: 1 })))
}

function open() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
  return { client, ...renderHook(() => useUserCounts('token'), { wrapper }) }
}

afterEach(() => vi.restoreAllMocks())

it('counts the whole directory from three one-row lists', async () => {
  const request = server()
  const { result } = open()
  expect(result.current).toEqual({ counts: null, loading: true })
  await waitFor(() => expect(result.current).toEqual({ counts: { total: 7, active: 5, inactive: 2, administrators: 3 }, loading: false }))
  expect(request.mock.calls.map(([url]) => url)).toEqual(Object.keys(totals))
})

it('has no counts when one of them fails', async () => {
  server(() => true)
  const { result } = open()
  await waitFor(() => expect(result.current).toEqual({ counts: null, loading: false }))
})

it('drops the earlier counts when refreshing them fails', async () => {
  let fail = false
  server(() => fail)
  const { result, client } = open()
  await waitFor(() => expect(result.current.counts).not.toBeNull())
  fail = true
  await act(() => client.invalidateQueries({ queryKey: ['users'] }))
  await waitFor(() => expect(result.current.counts).toBeNull())
})
