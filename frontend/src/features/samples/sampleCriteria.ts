import { isPositiveInt } from '../../shared/api/client'
import { isIsoDate } from '../../shared/i18n/date'

export const sampleStatuses = ['pending', 'in_progress', 'completed', 'flagged'] as const
export const sampleFilterStatuses = [...sampleStatuses, 'in_analysis'] as const
export const samplePageSizes = ['25', '50', '100'] as const
export const sampleFoodTypes = ['food', 'feed'] as const
export const sampleTypes = ['field', 'market', 'storage', 'export'] as const
export const sampleSortColumns = {
  id: ['sample_id_asc', 'sample_id_desc'],
  region: ['region_asc', 'region_desc'],
  province: ['province_asc', 'province_desc'],
  district: ['district_asc', 'district_desc'],
  foodFeed: ['food_feed_type_asc', 'food_feed_type_desc'],
  collected: ['collection_date_asc', 'collection_date_desc'],
  received: ['received_at_asc', 'received_at_desc'],
  status: ['status_asc', 'status_desc'],
} as const
export type SampleSortColumn = keyof typeof sampleSortColumns
export type SampleSort = (typeof sampleSortColumns)[SampleSortColumn][number]
export const defaultSampleSort = sampleSortColumns.received[1]

export const sampleFilterFields = ['search', 'region', 'province', 'sub_type', 'sample_type', 'food_feed_type', 'status', 'from', 'to', 'recorded_by'] as const
const allCriteriaFields = [...sampleFilterFields, 'sort', 'page'] as const
const sampleSorts = Object.values(sampleSortColumns).flat()
/** These repeat in the URL and the API call: OR within a field, AND across fields. */
const multiFields: readonly string[] = ['region', 'province', 'sub_type', 'sample_type']
const maxValuesPerField = 20

export function isSampleStatus(value: unknown): value is (typeof sampleStatuses)[number] {
  return sampleStatuses.some((status) => status === value)
}

export function parseSampleCriteria(input: URLSearchParams): URLSearchParams | null {
  const result = new URLSearchParams()
  for (const field of allCriteriaFields) {
    const values = input.getAll(field)
    if (multiFields.includes(field)) {
      const chosen = [...new Set(values.map((value) => value.trim()).filter(Boolean))].sort()
      if (chosen.length > maxValuesPerField) return null
      for (const value of chosen) result.append(field, value)
      continue
    }
    if (values.length > 1) return null
    const value = values[0]?.trim()
    if (value) result.set(field, value)
  }

  const from = result.get('from')
  const to = result.get('to')
  if (from && !isIsoDate(from)) return null
  if (to && !isIsoDate(to)) return null
  if (from && to && from > to) return null

  const food = result.get('food_feed_type')
  if (food && !sampleFoodTypes.some((type) => type === food)) return null
  if (result.getAll('sample_type').some((type) => !sampleTypes.some((choice) => choice === type))) return null
  const status = result.get('status')
  if (status && !sampleFilterStatuses.some((value) => value === status)) return null
  const recordedBy = result.get('recorded_by')
  if (recordedBy && recordedBy !== 'me') return null
  const sort = result.get('sort')
  if (sort) {
    if (!sampleSorts.some((choice) => choice === sort)) return null
    if (sort === defaultSampleSort) result.delete('sort')
  }

  const page = result.get('page')
  if (page && !isPositiveInt(page)) return null
  if (page && Number(page) === 1) result.delete('page')
  const sizes = input.getAll('page_size')
  const [size] = sizes
  if (sizes.length === 1 && (size === '50' || size === '100')) result.set('page_size', size)
  return result
}

export function samplesUrl(params: URLSearchParams): string {
  const query = params.toString()
  return query ? '/samples?' + query : '/samples'
}

export function sampleStatusUrl(criteria: URLSearchParams, status: string): string {
  const next = new URLSearchParams(criteria)
  next.delete('page')
  if (status) next.set('status', status)
  else next.delete('status')
  return samplesUrl(next)
}

export function clearedSampleFilters(criteria: URLSearchParams): URLSearchParams {
  const reset = new URLSearchParams(criteria)
  for (const field of sampleFilterFields) reset.delete(field)
  reset.delete('page')
  return reset
}

export function sampleDetailUrl(id: string, criteria: URLSearchParams): string {
  return sampleRecordUrl('/samples/detail', id, criteria)
}

export function sampleEditUrl(id: string, criteria: URLSearchParams): string {
  return sampleRecordUrl('/samples/edit', id, criteria)
}

export function sampleExportUrl(id: string, criteria: URLSearchParams): string {
  return sampleRecordUrl('/samples/export', id, criteria)
}

function sampleRecordUrl(path: string, id: string, criteria: URLSearchParams): string {
  const params = new URLSearchParams({ sample_id: id })
  for (const [key, value] of criteria) {
    if (key !== 'sample_id') params.append(key, value)
  }
  return path + '?' + params
}

export function readSampleID(params: URLSearchParams): string | null {
  const ids = params.getAll('sample_id')
  const id = ids[0]?.trim()
  return ids.length === 1 && id ? id : null
}
