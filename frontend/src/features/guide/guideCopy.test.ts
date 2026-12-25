import { expect, it } from 'vitest'
import { guideCopy } from './guideCopy'

it('has Thai for every English string', () => {
  expect(Object.keys(guideCopy.th)).toEqual(Object.keys(guideCopy.en))
  for (const [key, value] of Object.entries(guideCopy.th)) expect(value).not.toBe(guideCopy.en[key as keyof typeof guideCopy.en])
})
