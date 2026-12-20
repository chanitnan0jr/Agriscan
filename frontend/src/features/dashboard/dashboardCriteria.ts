export const multiFields = ['region', 'province', 'sub_type'] as const
export const dateFields = ['from', 'to'] as const
export type DashboardCriteria = Record<(typeof multiFields)[number], string[]> & Record<(typeof dateFields)[number], string>

type CriteriaResult = {
  criteria: DashboardCriteria
  query: string
  valid: boolean
}

function dateIsValid(value: string): boolean {
  if (value === '') return true
  if (value.length !== 10) return false
  const date = new Date(value)
  return Number.isFinite(date.getTime()) && date.toISOString().split('T', 1)[0] === value
}

export function hasCriteria({ region, province, sub_type, from, to }: DashboardCriteria): boolean {
  return region.length + province.length + sub_type.length > 0 || from !== '' || to !== ''
}

/** Repeated `region`/`province`/`sub_type` params (OR within a field, AND across fields), then the dates. */
export function criteriaParams(criteria: DashboardCriteria): URLSearchParams {
  const params = new URLSearchParams()
  for (const field of multiFields) for (const value of criteria[field]) params.append(field, value)
  for (const field of dateFields) if (criteria[field]) params.set(field, criteria[field])
  return params
}

export function parseDashboardCriteria(input: URLSearchParams): CriteriaResult {
  const criteria: DashboardCriteria = { region: [], province: [], sub_type: [], from: '', to: '' }
  let valid = true
  for (const field of multiFields) {
    criteria[field] = [...new Set(input.getAll(field).map((value) => value.trim()).filter(Boolean))].sort()
  }
  for (const field of dateFields) {
    const values = input.getAll(field)
    if (values.length > 1) valid = false
    criteria[field] = values[0]?.trim() ?? ''
  }
  const { from, to } = criteria
  valid = valid && dateIsValid(from) && dateIsValid(to) && (!from || !to || from <= to)
  return { criteria, query: criteriaParams(criteria).toString(), valid }
}

/** Toggles one province in the list and keeps every other filter, Region included. */
export function dashboardProvinceQuery(query: string, province: string): string {
  const { criteria } = parseDashboardCriteria(new URLSearchParams(query))
  const selected = criteria.province.includes(province)
    ? criteria.province.filter((item) => item !== province)
    : [...criteria.province, province].sort()
  return '?' + criteriaParams({ ...criteria, province: selected }).toString()
}
