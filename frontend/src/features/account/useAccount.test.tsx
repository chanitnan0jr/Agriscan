import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useAccount } from './useAccount'

const account = {
  email: 'a@lab.example', name: 'Nida', role: 'researcher', has_password: true, must_change_password: false,
  google_email: null, created_at: '2026-01-02T03:04:05Z',
}

const open = () => renderHook(({ token }) => useAccount(token), { initialProps: { token: 'one' } })

afterEach(() => vi.restoreAllMocks())

it('loads, reloads for a new token without blanking, and patches the copy in place', async () => {
  const request = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json(account))
  const { result, rerender } = open()
  expect(result.current.state).toEqual({ status: 'loading' })
  await waitFor(() => expect(result.current.state).toEqual({ status: 'ready', account }))
  act(() => result.current.patchAccount({ name: 'Kit' }))
  expect(result.current.state).toEqual({ status: 'ready', account: { ...account, name: 'Kit' } })
  rerender({ token: 'two' })
  expect(result.current.state.status).toBe('ready')
  await waitFor(() => expect(result.current.state).toMatchObject({ account: { name: 'Nida' } }))
  expect(request).toHaveBeenLastCalledWith('/api/v1/auth/account', expect.objectContaining({ headers: { Authorization: 'Bearer two' } }))
})

it('keeps the copy on screen when a background reload fails', async () => {
  const request = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json(account)).mockRejectedValue(new TypeError('offline'))
  const { result, rerender } = open()
  await waitFor(() => expect(result.current.state.status).toBe('ready'))
  await act(async () => { rerender({ token: 'two' }) })
  expect(request).toHaveBeenCalledTimes(2)
  expect(result.current.state).toEqual({ status: 'ready', account })
})

it('reports a failed first load and tries again on demand', async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new TypeError('offline')).mockResolvedValue(Response.json(account))
  const { result } = open()
  await waitFor(() => expect(result.current.state).toMatchObject({ status: 'error', error: expect.any(TypeError) }))
  act(() => result.current.retry())
  expect(result.current.state).toEqual({ status: 'loading' })
  await waitFor(() => expect(result.current.state.status).toBe('ready'))
})

it('aborts on unmount and ignores the aborted request', async () => {
  let signal: AbortSignal | null | undefined
  let fail: (error: Error) => void = () => undefined
  vi.spyOn(globalThis, 'fetch').mockImplementation((_url, init) => new Promise((_resolve, reject) => { signal = init?.signal; fail = reject }))
  const { result, unmount } = open()
  // Nothing loaded yet, so there is nothing to patch.
  act(() => result.current.patchAccount({ name: 'Kit' }))
  expect(result.current.state).toEqual({ status: 'loading' })
  unmount()
  expect(signal?.aborted).toBe(true)
  await act(async () => { fail(new DOMException('aborted', 'AbortError')) })
  expect(result.current.state).toEqual({ status: 'loading' })
})
