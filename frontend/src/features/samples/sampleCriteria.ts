export const sampleStatuses = ['pending', 'in_progress', 'completed', 'flagged'] as const
export const sampleFoodTypes = ['food', 'feed'] as const
export const sampleSorts = [
  'received_at_desc', 'received_at_asc', 'collection_date_desc',
  'collection_date_asc', 'sample_id_asc', 'sample_id_desc',
] as const

export const criteriaFields = ['search', 'region', 'province', 'sub_type', 'food_feed_type', 'status', 'from', 'to', 'sort'] as const
export const formCriteriaFields = [...criteriaFields, 'page_size'] as const
const allCriteriaFields = [...criteriaFields, 'page', 'page_size'] as const

const DEFAULT_SORT = 'received_at_desc'
const DEFAULT_PAGE_SIZE = 25

function isDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const day = Date.parse(value)
  return Number.isFinite(day) && new Date(day).toISOString().slice(0, 10) === value
}

function isPositiveInteger(value: string): boolean {
  return /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) && Number(value) > 0
}

export function isSampleStatus(value: unknown): value is (typeof sampleStatuses)[number] {
  return sampleStatuses.some((status) => status === value)
}

export function parseSampleCriteria(input: URLSearchParams): URLSearchParams | null {
  const result = new URLSearchParams()
  for (const field of allCriteriaFields) {
    const values = input.getAll(field)
    if (values.length > 1) return null
    const value = values[0]?.trim()
    if (value) result.set(field, value)
  }

  const from = result.get('from')
  const to = result.get('to')
  if (from && !isDate(from)) return null
  if (to && !isDate(to)) return null
  if (from && to && from > to) return null

  const food = result.get('food_feed_type')
  if (food && !sampleFoodTypes.some((type) => type === food)) return null
  const status = result.get('status')
  if (status && !isSampleStatus(status)) return null
  const sort = result.get('sort')
  if (sort) {
    if (!sampleSorts.some((choice) => choice === sort)) return null
    if (sort === DEFAULT_SORT) result.delete('sort')
  }

  const page = result.get('page')
  if (page && !isPositiveInteger(page)) return null
  if (page && Number(page) === 1) result.delete('page')
  const size = result.get('page_size')
  if (size) {
    if (!isPositiveInteger(size)) return null
    const clamped = Math.min(Number(size), 100)
    if (clamped === DEFAULT_PAGE_SIZE) result.delete('page_size')
    else result.set('page_size', String(clamped))
  }
  return result
}

export function samplesUrl(params: URLSearchParams): string {
  const query = params.toString()
  return query ? '/samples?' + query : '/samples'
}

export function sampleDetailUrl(id: string, criteria: URLSearchParams): string {
  const params = new URLSearchParams({ sample_id: id })
  criteria.forEach((value, key) => params.set(key, value))
  return '/samples/detail?' + params.toString()
}
