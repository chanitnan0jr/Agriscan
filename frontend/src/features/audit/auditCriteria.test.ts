import { expect, it } from 'vitest'
import { auditUrl, parseAuditCriteria, toggleGroup, withDate, withFilters } from './auditCriteria'

const parse = (query: string) => parseAuditCriteria(new URLSearchParams(query))?.toString() ?? null

it('keeps the filters the log understands, groups in one order and once', () => {
  expect(parse('group=export&group=sign_in&group=export&user_id=7&date_from=2026-02-01&date_to=2026-02-28&page=3&before=9'))
    .toBe('group=sign_in&group=export&user_id=7&date_from=2026-02-01&date_to=2026-02-28')
  expect(parse('resource_type=sample&resource_id=%20A%2BB%20')).toBe('resource_type=sample&resource_id=A%2BB')
  expect(parse('resource_type=user&resource_id=4&user_id=')).toBe('resource_type=user&resource_id=4')
  expect(parse('')).toBe('')
})

it.each([
  'group=other', 'user_id=0', 'user_id=x', 'user_id=1&user_id=2', 'resource_type=export&resource_id=1', 'resource_type=sample',
  'resource_id=A', 'resource_type=user&resource_id=A', 'date_from=2026-02-30', 'date_from=01/02/2026', 'date_to=2026-13-01',
  'date_from=2026-02-02&date_to=2026-02-01',
])('rejects %s', (query) => {
  expect(parse(query)).toBeNull()
})

it('builds the page URL', () => {
  expect(auditUrl(new URLSearchParams())).toBe('/audit')
  expect(auditUrl(new URLSearchParams('user_id=2'))).toBe('/audit?user_id=2')
})

it('adds and removes a group, and sets or clears other filters', () => {
  const one = toggleGroup(new URLSearchParams('user_id=2'), 'import')
  expect(one.toString()).toBe('user_id=2&group=import')
  expect(toggleGroup(one, 'account').getAll('group')).toEqual(['account', 'import'])
  expect(toggleGroup(one, 'import').toString()).toBe('user_id=2')
  expect(withFilters(one, { user_id: '', date_to: ' 2026-01-02 ' }).toString()).toBe('group=import&date_to=2026-01-02')
})

it('takes the other end of the date range along when one end would cross it', () => {
  const range = new URLSearchParams('date_from=2026-02-05&date_to=2026-02-10')
  expect(withDate(range, 'date_from', '2026-02-07').toString()).toBe('date_from=2026-02-07&date_to=2026-02-10')
  expect(withDate(range, 'date_from', '2026-03-01').toString()).toBe('date_from=2026-03-01&date_to=2026-03-01')
  expect(withDate(range, 'date_to', '2026-01-01').toString()).toBe('date_from=2026-01-01&date_to=2026-01-01')
  expect(withDate(range, 'date_to', '').toString()).toBe('date_from=2026-02-05')
  expect(withDate(new URLSearchParams(), 'date_to', '2026-01-01').toString()).toBe('date_to=2026-01-01')
})
