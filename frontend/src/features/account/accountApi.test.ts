import { afterEach, expect, it, vi } from 'vitest'
import { changePassword, getAccount, updateAccountName } from './accountApi'

const account = {
  email: 'a@lab.example', name: 'Nida', role: 'researcher', has_password: true, must_change_password: false,
  google_email: null, created_at: '2026-01-02T03:04:05Z',
}
const session = {
  access_token: 'fresh', expires_in: 900, permissions: [],
  user: { id: 1, email: 'a@lab.example', name: 'Nida', role: 'researcher', must_change_password: false },
}

afterEach(() => vi.restoreAllMocks())

it('reads the own account with the token and the abort signal', async () => {
  const request = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ ...account, google_email: 'a@gmail.example', extra: 1 }))
  const { signal } = new AbortController()
  await expect(getAccount('token', signal)).resolves.toEqual({ ...account, google_email: 'a@gmail.example' })
  expect(request).toHaveBeenCalledWith('/api/v1/auth/account', expect.objectContaining({ method: 'GET', signal, headers: { Authorization: 'Bearer token' } }))
})

it('patches only the name', async () => {
  const request = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ ...account, name: 'New' }))
  await expect(updateAccountName('New', 'token')).resolves.toMatchObject({ name: 'New' })
  expect(request).toHaveBeenCalledWith('/api/v1/auth/account', expect.objectContaining({ method: 'PATCH', body: '{"name":"New"}' }))
})

it.each([
  ['old-password', { current_password: 'old-password', new_password: 'new-password-1' }],
  [null, { new_password: 'new-password-1' }],
])('posts a password change (current %s) and returns the fresh session', async (current, body) => {
  const request = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(session))
  await expect(changePassword(current, 'new-password-1', 'token')).resolves.toMatchObject({ accessToken: 'fresh' })
  expect(request).toHaveBeenCalledWith('/api/v1/auth/password', expect.objectContaining({ method: 'POST', body: JSON.stringify(body) }))
})

it('rejects a password answer that is not a session', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ access_token: 'x' }))
  await expect(changePassword(null, 'new-password-1', 'token')).rejects.toThrow('Invalid session response')
})

it.each([
  ['not an object', 'text'],
  ['no email', { ...account, email: 1 }],
  ['no name', { ...account, name: null }],
  ['no role', { ...account, role: undefined }],
  ['bad has_password', { ...account, has_password: 'yes' }],
  ['bad must_change_password', { ...account, must_change_password: 0 }],
  ['missing google_email', { ...account, google_email: undefined }],
  ['no created_at', { ...account, created_at: 5 }],
])('rejects an account payload with %s', async (_, payload) => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(payload))
  await expect(getAccount('token', new AbortController().signal)).rejects.toThrow('Invalid account response')
})
