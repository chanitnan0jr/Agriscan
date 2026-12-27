import { expect, it } from 'vitest'
import { formatDate, formatDateTime, isIsoDate } from './date'

it('rearranges date-only values without a timezone shift', () => {
  expect(formatDate('2026-05-02')).toBe('02/05/2026')
  expect(formatDate('2026-12-31')).toBe('31/12/2026')
})

it('formats timestamps in Asia/Bangkok, crossing midnight UTC', () => {
  expect(formatDate('2026-08-30T23:30:00Z')).toBe('31/08/2026')
  expect(formatDate('2026-08-30T16:59:00Z')).toBe('30/08/2026')
  expect(formatDateTime('2026-08-30T23:30:00Z')).toBe('31/08/2026 06:30')
  expect(formatDateTime('2026-05-02T17:00:00Z')).toBe('03/05/2026 00:00')
})

it('returns unparseable input unchanged', () => {
  expect(formatDate('not a date')).toBe('not a date')
  expect(formatDateTime('')).toBe('')
})

it('accepts only real YYYY-MM-DD calendar dates', () => {
  expect(['2024-02-29', '2026-05-02', '2025-02-29', '2026-13-01', '01/02/2026', '2026-05-02T00:00:00Z', ''].map(isIsoDate))
    .toEqual([true, true, false, false, false, false, false])
})

it('accepts year 1 and rejects year 0', () => {
  expect(isIsoDate('0001-01-01')).toBe(true)
  expect(isIsoDate('0000-01-01')).toBe(false)
})
