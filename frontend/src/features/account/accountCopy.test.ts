import { expect, it } from 'vitest'
import { accountCopy, accountErrorKeys, fillEmail } from './accountCopy'

it('has the same non-empty keys in English and Thai', () => {
  expect(Object.keys(accountCopy.th)).toEqual(Object.keys(accountCopy.en))
  for (const copy of [accountCopy.en, accountCopy.th]) {
    for (const value of Object.values(copy)) {
      expect(value.trim()).not.toBe('')
    }
  }
})

it('localizes every field code the API contract lists for passwords and the name', () => {
  const codes = ['MISSING_REQUIRED_FIELD', 'INCORRECT_PASSWORD', 'PASSWORD_TOO_SHORT', 'PASSWORD_TOO_LONG', 'PASSWORD_TOO_SIMILAR', 'VALIDATION_ERROR']
  expect(Object.keys(accountErrorKeys)).toEqual(expect.arrayContaining(codes))
})

it('puts the address into the Google status line', () => {
  expect(fillEmail(accountCopy.en.googleConnected, 'a@gmail.example')).toBe('Connected as a@gmail.example.')
})
