import { expect, it } from 'vitest'
import type { RequestFailure } from '../../shared/api/client'
import { accountCopy } from './accountCopy'
import { fieldMessages, passwordMaxLength, passwordMinLength } from './accountProblem'

const error = (field: string, code: string) => ({ field, code, message: `server ${code}` })

it('has no field messages without field errors', () => {
  expect(fieldMessages(null, accountCopy.en)).toEqual({})
  expect(fieldMessages({ kind: 'failed' }, accountCopy.en)).toEqual({})
})

it('localizes one message per field, the first winning, and keeps the server text for unknown codes', () => {
  const failure: RequestFailure = { kind: 'invalid', errors: [error('a', 'PASSWORD_TOO_SHORT'), error('a', 'PASSWORD_TOO_SIMILAR'), error('b', 'NEW_RULE')] }
  expect(fieldMessages(failure, accountCopy.th)).toEqual({ a: accountCopy.th.errShort, b: 'server NEW_RULE' })
  expect(fieldMessages(failure, accountCopy.en)['a']).toBe('Use at least 12 characters.')
})

it('knows the password length the server accepts', () => {
  expect([passwordMinLength, passwordMaxLength]).toEqual([12, 128])
  expect(accountCopy.en.passwordRule).toContain(`${passwordMinLength}–${passwordMaxLength}`)
})
