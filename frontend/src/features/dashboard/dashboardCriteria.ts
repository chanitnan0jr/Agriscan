export const dashboardFields = ['region', 'province', 'sub_type', 'from', 'to'] as const
export type DashboardCriteria = Record<(typeof dashboardFields)[number], string>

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

export function parseDashboardCriteria(input: URLSearchParams): CriteriaResult {
  const criteria: DashboardCriteria = { region: '', province: '', sub_type: '', from: '', to: '' }
  const params = new URLSearchParams()
  let valid = true
  for (const field of dashboardFields) {
    const values = input.getAll(field)
    if (values.length > 1) valid = false
    const value = values[0]?.trim() ?? ''
    if (value) {
      criteria[field] = value
      params.set(field, value)
    }
  }
  const { from, to } = criteria
  valid = valid && dateIsValid(from) && dateIsValid(to) && (!from || !to || from <= to)
  return { criteria, query: params.toString(), valid }
}

export function dashboardProvinceQuery(query: string, province: string): string {
  const next = new URLSearchParams(query)
  if (next.get('province') === province) next.delete('province')
  else next.set('province', province)
  next.delete('region')
  return '?' + next.toString()
}
