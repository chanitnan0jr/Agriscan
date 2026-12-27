import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { AuthContext, type AuthSession } from '../auth/auth'
import type { ManagedUser } from './usersApi'
import { useUserActions } from './useUserActions'

const bee: ManagedUser = {
  id: 2, email: 'bee@lab.example', name: 'Bee', role: 'researcher', is_active: true, must_change_password: false,
  google_linked: false, has_password: true, sample_count: 0, deletable: true, created_at: 'then', updated_at: 'stamp',
}
const session: AuthSession = { accessToken: 'token', expiresIn: 900, permissions: [], user: { id: 1, email: 'me@lab.example', name: 'Admin', role: 'administrator', must_change_password: false } }

function open() {
  const client = new QueryClient()
  const spies = { onSignIn: vi.fn(), renameUser: vi.fn(), invalidate: vi.spyOn(client, 'invalidateQueries') }
  const wrapper = ({ children }: { children: ReactNode }) => (
    <AuthContext value={{ session, initializing: false, restoreFailed: false, restoreSession: vi.fn(), login: vi.fn(), logout: vi.fn(), can: () => true, forgetSession: vi.fn(), replaceSession: vi.fn(), renameUser: spies.renameUser }}>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    </AuthContext>
  )
  const { result } = renderHook(() => useUserActions(session, spies.onSignIn), { wrapper })
  return { result, ...spies }
}

afterEach(() => vi.restoreAllMocks())

it('opens the form for edit and a confirmation for everything else', () => {
  const { result } = open()
  act(() => result.current.choose('edit', bee))
  expect(result.current.form.form).toEqual({ user: bee, nonce: 1 })
  expect(result.current.confirm.target).toBeNull()
  act(() => result.current.form.close())
  act(() => result.current.choose('delete', bee))
  expect(result.current.confirm.target).toEqual({ kind: 'delete', user: bee })
  act(() => result.current.confirm.cancel())
  expect(result.current.confirm.target).toBeNull()
})

it('restarts the form from one user read by id', async () => {
  const fresh = { ...bee, name: 'Beatrice' }
  const request = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ user: fresh }))
  const { result, invalidate } = open()
  act(() => result.current.form.open(bee))
  await act(() => result.current.form.reloadLatest(bee))
  expect(result.current.form.form).toEqual({ user: fresh, nonce: 2 })
  expect(request).toHaveBeenCalledWith('/api/v1/users/2', expect.objectContaining({ method: 'GET' }))
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ['users'] })
})

it('closes the form with a notice when that user is gone, and throws any other failure', async () => {
  vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json({}, { status: 500 }))
    .mockResolvedValueOnce(Response.json({ code: 'USER_NOT_FOUND' }, { status: 404 }))
  const { result } = open()
  act(() => result.current.form.open(bee))
  await act(async () => { await expect(result.current.form.reloadLatest(bee)).rejects.toMatchObject({ status: 500 }) })
  expect(result.current.form.form).not.toBeNull()
  await act(() => result.current.form.reloadLatest(bee))
  expect(result.current.form.form).toBeNull()
  expect(result.current.notice).toEqual({ key: 'missing', name: 'Bee' })
})

it('holds a new temporary password only until it is dropped, and renames only your own session', () => {
  const { result, renameUser } = open()
  act(() => result.current.form.saved({ kind: 'created', result: { user: bee, temporary_password: 'secret-1', temporary_password_expires_at: 'later' } }))
  expect(result.current.secret).toEqual({ kind: 'created', name: 'Bee', password: 'secret-1', expiresAt: 'later' })
  act(() => result.current.dropSecret())
  expect(result.current.secret).toBeNull()
  act(() => result.current.form.saved({ kind: 'updated', user: bee }))
  expect(renameUser).not.toHaveBeenCalled()
  act(() => result.current.form.saved({ kind: 'updated', user: { ...bee, id: 1, name: 'Admin K' } }))
  expect(renameUser).toHaveBeenCalledExactlyOnceWith(1, 'Admin K')
})

it('asks to sign in when the form finds the session ended', () => {
  const { result, onSignIn } = open()
  act(() => result.current.form.open(null))
  act(() => result.current.form.signIn())
  expect(result.current.form.form).toBeNull()
  expect(onSignIn).toHaveBeenCalledOnce()
})
