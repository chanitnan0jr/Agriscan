import { expect, it } from 'vitest'
import { fill, formatCount, formatDateTime, formatDecimal, formatPercent, publicCopy } from './publicCopy'

it('keeps TH and EN copy aligned', () => {
  expect(Object.keys(publicCopy.th)).toEqual(Object.keys(publicCopy.en))
})

it('fills known placeholders and leaves unknown ones intact', () => {
  expect(fill('a {x} b {y}', { x: '1' })).toBe('a 1 b {y}')
})

it('formats numbers per locale and keeps null as null (never zero)', () => {
  expect(formatCount('en', 1234)).toBe('1,234')
  expect(formatCount('en', 0)).toBe('0')
  expect(formatCount('th', null)).toBeNull()
  expect(formatPercent('en', 42.94)).toBe('42.9%')
  expect(formatPercent('en', null)).toBeNull()
  expect(formatDecimal('en', 29.55)).toBe('29.6')
  expect(formatDecimal('en', null)).toBeNull()
})

it('formats timestamps in Bangkok time', () => {
  expect(formatDateTime('en', '2026-11-24T18:30:00Z')).toBe('Nov 25, 2026, 1:30 AM')
})
