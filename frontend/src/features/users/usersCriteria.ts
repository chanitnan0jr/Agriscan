import { isPositiveInt } from '../../shared/api/client'
import { userRoles, userStatuses } from './usersApi'

export const userPageSizes = ['10', '25', '50', '100'] as const
export const userFilterFields = ['search', 'role', 'status'] as const
const allFields = [...userFilterFields, 'page'] as const

/** Normalizes the URL's filters, or returns null when any value is not one the list understands (the page then says so). */
export function parseUserCriteria(input: URLSearchParams): URLSearchParams | null {
  const result = new URLSearchParams()
  for (const field of allFields) {
    const values = input.getAll(field)
    if (values.length > 1) return null
    const value = values[0]?.trim()
    if (value) result.set(field, value)
  }
  const role = result.get('role')
  if (role && !userRoles.some((choice) => choice === role)) return null
  const status = result.get('status')
  if (status && !userStatuses.some((choice) => choice === status)) return null
  const page = result.get('page')
  if (page && !isPositiveInt(page)) return null
  if (page && Number(page) === 1) result.delete('page')
  const sizes = input.getAll('page_size')
  const [size] = sizes
  if (sizes.length === 1 && (size === '10' || size === '50' || size === '100')) result.set('page_size', size)
  return result
}

export function usersUrl(params: URLSearchParams): string {
  const query = params.toString()
  return query ? '/users?' + query : '/users'
}

export function clearedUserFilters(criteria: URLSearchParams): URLSearchParams {
  const reset = new URLSearchParams(criteria)
  for (const field of userFilterFields) reset.delete(field)
  reset.delete('page')
  return reset
}

export function userPageUrl(criteria: URLSearchParams, page: number): string {
  const next = new URLSearchParams(criteria)
  if (page === 1) next.delete('page')
  else next.set('page', String(page))
  return usersUrl(next)
}

export type UserKpiKey = 'total' | 'active' | 'inactive' | 'researchers'

/** Link target for a clickable KPI card: clears search/role/status/page and preserves page_size. */
export function userKpiUrl(criteria: URLSearchParams, metric: UserKpiKey): string {
  const next = clearedUserFilters(criteria)
  if (metric === 'active' || metric === 'inactive') next.set('status', metric)
  if (metric === 'researchers') next.set('role', 'researcher')
  return usersUrl(next)
}
