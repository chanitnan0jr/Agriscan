import { expect, it } from 'vitest'
import { clearedUserFilters, parseUserCriteria, userKpiUrl, userPageUrl, usersUrl } from './usersCriteria'

const parse = (query: string) => parseUserCriteria(new URLSearchParams(query))?.toString()

it('keeps known filters, trimmed, and drops blanks, page 1 and unknown keys', () => {
  expect(parse('search=+Bee+&role=researcher&status=inactive&page=3&x=1')).toBe('search=Bee&role=researcher&status=inactive&page=3')
  expect(parse('search=&role=administrator&status=active&page=1')).toBe('role=administrator&status=active')
  expect(parse('')).toBe('')
})

it.each([['page_size=10', 'page_size=10'], ['page_size=50', 'page_size=50'], ['page_size=100', 'page_size=100'], ['page_size=25', ''], ['page_size=7', ''], ['page_size=50&page_size=100', '']])(
  'reads %s', (query, expected) => expect(parse(query)).toBe(expected))

it.each(['role=guest', 'status=gone', 'page=0', 'page=-1', 'page=1.5', 'page=abc', 'page=99999999999999999999', 'role=researcher&role=administrator'])(
  'refuses %s', (query) => expect(parseUserCriteria(new URLSearchParams(query))).toBeNull())

it('builds list URLs', () => {
  const criteria = new URLSearchParams('search=a&role=researcher&status=active&page=2&page_size=50')
  expect(usersUrl(new URLSearchParams())).toBe('/users')
  expect(clearedUserFilters(criteria).toString()).toBe('page_size=50')
  expect(criteria.get('search')).toBe('a')
  expect(userPageUrl(criteria, 1)).toBe('/users?search=a&role=researcher&status=active&page_size=50')
  expect(userPageUrl(criteria, 3)).toBe('/users?search=a&role=researcher&status=active&page=3&page_size=50')
  expect(userKpiUrl(criteria, 'total')).toBe('/users?page_size=50')
  expect(userKpiUrl(criteria, 'active')).toBe('/users?page_size=50&status=active')
  expect(userKpiUrl(criteria, 'inactive')).toBe('/users?page_size=50&status=inactive')
  expect(userKpiUrl(criteria, 'researchers')).toBe('/users?page_size=50&role=researcher')
  expect(userKpiUrl(new URLSearchParams(), 'total')).toBe('/users')
})
