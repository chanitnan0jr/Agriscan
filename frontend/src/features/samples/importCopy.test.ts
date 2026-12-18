import { expect, it } from 'vitest'
import { importCopy } from './importCopy'

it('keeps both languages populated and exposes the scientific meaning of blank results', () => {
  expect(Object.keys(importCopy.en).sort()).toEqual(Object.keys(importCopy.th).sort())
  expect(Object.values(importCopy.en).every(Boolean)).toBe(true)
  expect(Object.values(importCopy.th).every(Boolean)).toBe(true)
  expect(importCopy.en.updateHelp).toContain('<LOD')
  expect(importCopy.th.updateHelp).toContain('<LOD')
})
