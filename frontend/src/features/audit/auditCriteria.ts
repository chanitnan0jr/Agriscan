export const auditGroups = ['sign_in', 'account', 'user', 'sample', 'import', 'export'] as const
export type AuditGroup = (typeof auditGroups)[number]
const resourceTypes = ['sample', 'user'] as const

const DATE = /^\d{4}-\d{2}-\d{2}$/

function isDate(value: string): boolean {
  const time = Date.parse(`${value}T00:00:00Z`)
  return DATE.test(value) && !Number.isNaN(time) && new Date(time).toISOString().startsWith(value)
}

function isId(value: string): boolean {
  return /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value))
}

const checks: Readonly<Record<string, (value: string) => boolean>> = {
  user_id: isId,
  resource_type: (value) => resourceTypes.some((type) => type === value),
  resource_id: () => true,
  date_from: isDate,
  date_to: isDate,
}

/** Normalizes the URL's filters, or returns null when any value is not one the log understands (the page then says so). */
export function parseAuditCriteria(input: URLSearchParams): URLSearchParams | null {
  const result = new URLSearchParams()
  const groups = input.getAll('group')
  if (groups.some((group) => !auditGroups.some((choice) => choice === group))) return null
  for (const group of auditGroups) {
    if (groups.includes(group)) result.append('group', group)
  }
  for (const [field, valid] of Object.entries(checks)) {
    const values = input.getAll(field)
    const value = values[0]?.trim()
    if (values.length > 1 || (value && !valid(value))) return null
    if (value) result.set(field, value)
  }
  return isConsistent(result) ? result : null
}

/** What the API also refuses: half an item, an account that is not a number, and a date range that ends before it starts. */
function isConsistent(criteria: URLSearchParams): boolean {
  const type = criteria.get('resource_type')
  const id = criteria.get('resource_id')
  if ((type === null) !== (id === null)) return false
  if (type === 'user' && !isId(String(id))) return false
  const from = criteria.get('date_from')
  const to = criteria.get('date_to')
  return from === null || to === null || from <= to
}

export function auditUrl(criteria: URLSearchParams): string {
  const query = criteria.toString()
  return query ? '/audit?' + query : '/audit'
}

export function toggleGroup(criteria: URLSearchParams, group: AuditGroup): URLSearchParams {
  const next = new URLSearchParams(criteria)
  const chosen = new Set(next.getAll('group'))
  if (!chosen.delete(group)) chosen.add(group)
  next.delete('group')
  for (const choice of auditGroups) {
    if (chosen.has(choice)) next.append('group', choice)
  }
  return next
}

/** Sets or (with an empty value) removes filters. */
export function withFilters(criteria: URLSearchParams, change: Readonly<Record<string, string>>): URLSearchParams {
  const next = new URLSearchParams(criteria)
  for (const [field, raw] of Object.entries(change)) {
    const value = raw.trim()
    if (value) next.set(field, value)
    else next.delete(field)
  }
  return next
}

/** Sets one end of the range; an end that would cross the other one takes it along, so the range stays possible. */
export function withDate(criteria: URLSearchParams, field: 'date_from' | 'date_to', value: string): URLSearchParams {
  const other = field === 'date_from' ? 'date_to' : 'date_from'
  const kept = criteria.get(other)
  const crossed = kept !== null && value !== '' && (field === 'date_from' ? value > kept : value < kept)
  return withFilters(criteria, crossed ? { [field]: value, [other]: value } : { [field]: value })
}
