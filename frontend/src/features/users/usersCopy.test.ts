import { expect, it } from 'vitest'
import { fillCopy, userErrorKeys, userRuleKeys, usersCopy } from './usersCopy'

it('has the same non-empty keys in English and Thai, with the same placeholders', () => {
  expect(Object.keys(usersCopy.th)).toEqual(Object.keys(usersCopy.en))
  const th = new Map<string, unknown>(Object.entries(usersCopy.th))
  for (const [key, value] of Object.entries(usersCopy.en)) {
    const thai = th.get(key)
    if (typeof value !== 'string') {
      const shape = (group: object): object => Object.fromEntries(Object.entries(group).map(
        ([name, entry]: [string, unknown]) => [name, typeof entry === 'object' && entry !== null ? shape(entry) : expect.any(String)]))
      expect(thai).toEqual(shape(value))
      continue
    }
    if (typeof thai !== 'string') throw new Error(`${key} is not text in Thai`)
    expect(thai.trim()).not.toBe('')
    expect((thai.match(/\{\w+\}/g) ?? []).toSorted()).toEqual((value.match(/\{\w+\}/g) ?? []).toSorted())
  }
})

it('localizes every user error code of the API contract', () => {
  expect(Object.keys(userErrorKeys)).toEqual(['MISSING_REQUIRED_FIELD', 'INVALID_EMAIL', 'DUPLICATE_EMAIL', 'INVALID_ENUM', 'VALIDATION_ERROR', 'NO_UPDATABLE_FIELDS'])
  expect(Object.keys(userRuleKeys)).toEqual(['USER_HAS_ACTIVITY', 'SELF_CHANGE_FORBIDDEN'])
})

it('fills known placeholders and leaves unknown ones', () => {
  expect(fillCopy('{name} <{email}> {other}', { name: 'Bee', email: 'b@lab.example' })).toBe('Bee <b@lab.example> {other}')
})
