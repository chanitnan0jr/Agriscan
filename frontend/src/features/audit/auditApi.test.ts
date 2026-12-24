import { afterEach, expect, it, vi } from 'vitest'
import { getPersonName, listAudit } from './auditApi'

const person = { id: 1, name: 'Admin', email: 'a@lab.example' }
const entry = {
  id: 5, created_at: '2026-01-02T03:04:05Z', action: 'auth.sign_in', group: 'sign_in', resource_type: 'user', resource_id: '1', resource_exists: true,
  actor: person, target: null, metadata: { method: 'password' },
}
const signal = new AbortController().signal

afterEach(() => vi.restoreAllMocks())

it('asks for the filtered page below an id and returns it', async () => {
  const request = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ data: [entry], next_before: 5 }))
  await expect(listAudit('group=sign_in', 40, 'token', signal)).resolves.toEqual({ data: [entry], next_before: 5 })
  expect(request).toHaveBeenLastCalledWith('/api/v1/audit-logs?group=sign_in&before=40', expect.objectContaining({ headers: { Authorization: 'Bearer token' }, signal }))
  await listAudit('', null, 'token', signal)
  expect(request).toHaveBeenLastCalledWith('/api/v1/audit-logs', expect.anything())
})

it.each([
  ['no body', null],
  ['no list', { next_before: null }],
  ['a text cursor', { data: [], next_before: '4' }],
  ['a row that is not an object', { data: [null], next_before: null }],
  ['a number id as text', { data: [{ ...entry, id: '5' }], next_before: null }],
  ['a missing resource id', { data: [{ ...entry, resource_id: undefined }], next_before: null }],
  ['no existence flag', { data: [{ ...entry, resource_exists: undefined }], next_before: null }],
  ['a half actor', { data: [{ ...entry, actor: { id: 1 } }], next_before: null }],
  ['a missing target', { data: [{ ...entry, target: undefined }], next_before: null }],
  ['no metadata', { data: [{ ...entry, metadata: null }], next_before: null }],
  ['a list as metadata', { data: [{ ...entry, metadata: [] }], next_before: null }],
])('rejects an answer with %s', async (_, body) => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(body))
  await expect(listAudit('', null, 'token', signal)).rejects.toThrow('Invalid audit log response')
})

it('reads the name of one person', async () => {
  const request = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({ user: person })).mockResolvedValueOnce(Response.json({}))
  await expect(getPersonName('1', 'token', signal)).resolves.toBe('Admin')
  expect(request).toHaveBeenCalledWith('/api/v1/users/1', expect.anything())
  await expect(getPersonName('1', 'token', signal)).rejects.toThrow('Invalid user response')
})
