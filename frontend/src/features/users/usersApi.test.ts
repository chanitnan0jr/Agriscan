import { afterEach, expect, it, vi } from 'vitest'
import { createUser, deleteUser, listUsers, resetUserPassword, updateUser, getUser } from './usersApi'

const user = {
  id: 2, email: 'b@lab.example', name: 'Bee', role: 'researcher', is_active: true, must_change_password: false,
  google_linked: false, has_password: true, sample_count: 0, deletable: true, created_at: '2026-01-02T03:04:05Z', updated_at: '2026-01-02T03:04:05Z',
}
const issued = { user, temporary_password: 'secret-temporary', temporary_password_expires_at: '2026-01-05T03:04:05Z' }
const page = { data: [user], total: 1, page: 1, page_size: 25 }
const signal = new AbortController().signal

const answer = (payload: unknown) => vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json(payload))

afterEach(() => vi.restoreAllMocks())

it.each([['', '/api/v1/users'], ['role=researcher&page=2', '/api/v1/users?role=researcher&page=2']])('lists users for query "%s"', async (query, path) => {
  const request = answer(page)
  await expect(listUsers(query, 'token', signal)).resolves.toEqual(page)
  expect(request).toHaveBeenCalledWith(path, expect.objectContaining({ method: 'GET', signal, headers: { Authorization: 'Bearer token' } }))
})

it('creates, resets, updates and deletes through the contract paths', async () => {
  const request = answer(issued)
  await expect(createUser({ email: 'b@lab.example', name: 'Bee', role: 'researcher' }, 'token')).resolves.toEqual(issued)
  await expect(resetUserPassword(2, 'token')).resolves.toEqual(issued)
  await expect(updateUser(2, { updated_at: 'then', name: 'B' }, 'token')).resolves.toEqual(user)
  request.mockResolvedValue(new Response(null, { status: 204 }))
  await expect(deleteUser(2, 'token')).resolves.toBeUndefined()
  expect(request.mock.calls.map(([path, init]) => [init?.method, path, init?.body])).toEqual([
    ['POST', '/api/v1/users', '{"email":"b@lab.example","name":"Bee","role":"researcher"}'],
    ['POST', '/api/v1/users/2/reset-password', undefined],
    ['PATCH', '/api/v1/users/2', '{"updated_at":"then","name":"B"}'],
    ['DELETE', '/api/v1/users/2', undefined],
  ])
})

it.each([
  ['not an object', 'no'],
  ['no data', { ...page, data: null }],
  ['a bad row', { ...page, data: [user, null] }],
  ['a bad total', { ...page, total: -1 }],
  ['a bad page', { ...page, page: 0 }],
  ['a fractional page size', { ...page, page_size: 2.5 }],
  ['a zero page size', { ...page, page_size: 0 }],
])('rejects a list with %s', async (_, payload) => {
  answer(payload)
  await expect(listUsers('', 'token', signal)).rejects.toThrow('Invalid user list response')
})

it.each(['id', 'email', 'name', 'role', 'is_active', 'must_change_password', 'google_linked', 'has_password', 'sample_count', 'deletable', 'created_at', 'updated_at'])(
  'rejects a user without %s', async (field) => {
    answer({ user: { ...user, [field]: undefined } })
    await expect(updateUser(2, { updated_at: 'then' }, 'token')).rejects.toThrow('Invalid user response')
  })

it('rejects an update answer that is not an object', async () => {
  answer(null)
  await expect(updateUser(2, { updated_at: 'then' }, 'token')).rejects.toThrow('Invalid user response')
})

it.each([
  ['not an object', 7],
  ['no user', { ...issued, user: undefined }],
  ['no password', { ...issued, temporary_password: undefined }],
  ['an empty password', { ...issued, temporary_password: '' }],
  ['no expiry', { ...issued, temporary_password_expires_at: undefined }],
])('rejects a temporary password answer with %s', async (_, payload) => {
  answer(payload)
  await expect(resetUserPassword(2, 'token')).rejects.toThrow('Invalid temporary password response')
})

it('reads one user by id and rejects a malformed answer', async () => {
  const request = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({ user })).mockResolvedValueOnce(Response.json({ user: {} }))
  await expect(getUser(7, 'token')).resolves.toEqual(user)
  expect(request).toHaveBeenCalledWith('/api/v1/users/7', expect.objectContaining({ method: 'GET', headers: { Authorization: 'Bearer token' } }))
  await expect(getUser(7, 'token')).rejects.toThrow('Invalid user response')
})
