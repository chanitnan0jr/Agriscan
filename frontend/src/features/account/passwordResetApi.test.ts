import { afterEach, expect, it, vi } from 'vitest'
import { ApiError } from '../../shared/api/client'
import { canResetByEmail, confirmPasswordReset, isInvalidLink, requestPasswordReset } from './passwordResetApi'

afterEach(() => vi.restoreAllMocks())

it.each([
  [{ enabled: true }, true],
  [{ enabled: false }, false],
  [{}, true],
  [null, true],
])('reads %j as %s: only a clear no turns the form off', async (body, expected) => {
  const request = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(body))
  const { signal } = new AbortController()
  expect(await canResetByEmail(signal)).toBe(expected)
  expect(request).toHaveBeenCalledWith('/api/v1/auth/password-reset', expect.objectContaining({ method: 'GET', signal }))
})

it('sends the address, and the token with the new password', async () => {
  const request = vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(new Response(null, { status: 202 }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
  await requestPasswordReset('a@lab.example')
  await confirmPasswordReset('TOKEN', 'a-long-new-secret')
  expect(request).toHaveBeenNthCalledWith(1, '/api/v1/auth/password-reset', expect.objectContaining({ method: 'POST', body: '{"email":"a@lab.example"}' }))
  expect(request).toHaveBeenNthCalledWith(2, '/api/v1/auth/password-reset/confirm', expect.objectContaining({
    method: 'POST', body: '{"token":"TOKEN","new_password":"a-long-new-secret"}',
  }))
})

it('knows a link that cannot be used from every other failure', () => {
  expect(isInvalidLink(new ApiError(400, 'RESET_LINK_INVALID', ''))).toBe(true)
  expect(isInvalidLink(new ApiError(400, 'VALIDATION_ERROR', ''))).toBe(false)
  expect(isInvalidLink(new Error('RESET_LINK_INVALID'))).toBe(false)
})
