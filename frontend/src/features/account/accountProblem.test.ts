import { expect, it } from 'vitest'
import { accountCopy } from './accountCopy'
import { fieldMessages } from './accountProblem'

const error = (field: string, code: string) => ({ field, code, message: `server ${code}` })

it('has no field messages without field errors', () => {
  expect(fieldMessages(null, accountCopy.en)).toEqual({})
  expect(fieldMessages({ kind: 'failed' }, accountCopy.en)).toEqual({})
})

it('localizes one message per field, the first winning, and keeps the server text for unknown codes', () => {
  const failure = { kind: 'invalid' as const, errors: [error('a', 'PASSWORD_TOO_SHORT'), error('a', 'PASSWORD_TOO_SIMILAR'), error('b', 'NEW_RULE')] }
  expect(fieldMessages(failure, accountCopy.th)).toEqual({ a: accountCopy.th.errShort, b: 'server NEW_RULE' })
  expect(fieldMessages(failure, accountCopy.en)['a']).toBe('Use at least 12 characters.')
})
