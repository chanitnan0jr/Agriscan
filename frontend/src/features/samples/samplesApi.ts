import { apiDownload, apiRequest, isCount, isNullableString, isRecord, isStringList } from '../../shared/api/client'
import { isSampleStatus, sampleFoodTypes, type sampleStatuses } from './sampleCriteria'

function isSummary(value: unknown): value is SampleSummary {
  if (!isRecord(value)) return false
  const owner = value['recorded_by_id']
  return typeof value['sample_id'] === 'string'
    && typeof value['sub_type'] === 'string'
    && typeof value['province'] === 'string'
    && typeof value['region'] === 'string'
    && typeof value['district'] === 'string'
    && (value['food_feed_type'] === null || sampleFoodTypes.some((type) => type === value['food_feed_type']))
    && isNullableString(value['collection_date'])
    && typeof value['received_at'] === 'string'
    && isSampleStatus(value['status'])
    && isCount(value['tested_toxin_count'])
    && isCount(value['positive_toxin_count'])
    && (owner === undefined || owner === null || isCount(owner))
    && (value['recorded_by_name'] === undefined || isNullableString(value['recorded_by_name']))
    && (value['process_state'] === undefined || isNullableString(value['process_state']))
}

type SampleStatus = (typeof sampleStatuses)[number]

export type SampleSummary = {
  sample_id: string
  sub_type: string
  province: string
  region: string
  district: string
  food_feed_type: (typeof sampleFoodTypes)[number] | null
  collection_date: string | null
  received_at: string
  status: SampleStatus
  tested_toxin_count: number
  positive_toxin_count: number
  recorded_by_id?: number | null
  recorded_by_name?: string | null
  /** Latest process step on list rows (null when none); detail and write answers omit it. */
  process_state?: string | null
}

function isToxin(value: unknown): value is ToxinResult {
  if (!isRecord(value)) return false
  return typeof value['toxin_code'] === 'string' && typeof value['label'] === 'string'
    && typeof value['value'] === 'string' && typeof value['is_below_lod'] === 'boolean'
    && typeof value['unit'] === 'string' && typeof value['updated_at'] === 'string'
}

type ToxinResult = {
  toxin_code: string
  label: string
  value: string
  is_below_lod: boolean
  unit: string
  updated_at: string
}

/**
 * One entry of the process timeline, oldest first. conducted_by is the account that recorded the step, null once it is deleted;
 * performed_by names who did the work when that was someone else, and is empty otherwise.
 */
export type ProcessLog = {
  state: string
  test_id: string
  notes: string
  conducted_by: string | null
  performed_by: string
  created_at: string
}

function isProcessLog(value: unknown): value is ProcessLog {
  if (!isRecord(value)) return false
  return typeof value['state'] === 'string' && typeof value['test_id'] === 'string' && typeof value['notes'] === 'string'
    && isNullableString(value['conducted_by']) && typeof value['performed_by'] === 'string' && typeof value['created_at'] === 'string'
}

export type SampleDetail = SampleSummary & {
  screening_result: string | null
  additional_info: string | null
  purpose: string | null
  sample_type: string | null
  processing_type: string | null
  collected_by: string | null
  recorded_by_id: number | null
  recorded_by_name: string | null
  /** Optimistic-concurrency token: send it back unchanged with PATCH. */
  updated_at: string
  mycotoxin_results: ToxinResult[]
  process_logs: ProcessLog[]
}

function isDetail(value: unknown): value is SampleDetail {
  if (!isRecord(value)) return false
  const results = value['mycotoxin_results']
  const logs = value['process_logs']
  const recordedBy = value['recorded_by_id']
  return isNullableString(value['screening_result']) && isNullableString(value['additional_info'])
    && isNullableString(value['purpose']) && isNullableString(value['sample_type']) && isNullableString(value['processing_type'])
    && isNullableString(value['collected_by']) && isNullableString(value['recorded_by_name'])
    && (recordedBy === null || typeof recordedBy === 'number')
    && typeof value['updated_at'] === 'string'
    && Array.isArray(results) && results.every(isToxin) && Array.isArray(logs) && logs.every(isProcessLog) && isSummary(value)
}

export type SampleStatusCounts = Record<SampleStatus, number>

function readStatusCounts(value: unknown): SampleStatusCounts | null {
  if (!isRecord(value)) return null
  const { pending, in_progress, completed, flagged } = value
  if (!isCount(pending) || !isCount(in_progress) || !isCount(completed) || !isCount(flagged)) return null
  return { pending, in_progress, completed, flagged }
}

export async function listSamples(criteria: string, token: string, signal: AbortSignal) {
  const path = criteria ? '/api/v1/samples?' + criteria : '/api/v1/samples'
  const payload = await apiRequest(path, { accessToken: token, signal })
  if (isRecord(payload)) {
    const { data, total, page, page_size } = payload
    const status_counts = readStatusCounts(payload['status_counts'])
    if (Array.isArray(data) && data.every(isSummary) && isCount(total) && isCount(page) && page > 0
      && isCount(page_size) && page_size > 0 && page_size <= 100 && status_counts) {
      return { data, total, page, page_size, status_counts }
    }
  }
  throw new Error('Invalid sample list response')
}

export type SampleLocation = { region: string; province: string }

function isSampleLocation(value: unknown): value is SampleLocation {
  return isRecord(value) && typeof value['region'] === 'string' && typeof value['province'] === 'string'
}

export const toxinFamilies = ['aflatoxin', 'trichothecene', 'fumonisin', 'ochratoxin', 'other'] as const
export type ToxinFamily = (typeof toxinFamilies)[number]

/** One writable toxin from the backend catalog (the add/edit form renders one input per entry). */
export type ToxinOption = { code: string; label: string; family: ToxinFamily }

function isToxinFamily(value: unknown): value is ToxinFamily {
  return toxinFamilies.some((family) => family === value)
}

function isToxinOptionFields(value: unknown): value is Record<string, unknown> & { code: string; label: string } {
  return isRecord(value) && typeof value['code'] === 'string' && typeof value['label'] === 'string'
}

/** One province of the backend's canonical catalog; `districts` are suggestions only and may be empty. */
export type ProvinceOption = { province: string; province_th: string; region: string; districts: string[] }

function isProvinceOption(value: unknown): value is ProvinceOption {
  return isRecord(value) && typeof value['province'] === 'string' && typeof value['province_th'] === 'string'
    && typeof value['region'] === 'string' && isStringList(value['districts'])
}

export type SampleFilterOptions = { locations: SampleLocation[]; sub_types: string[]; toxins: ToxinOption[]; provinces: ProvinceOption[] }

export async function listSampleFilterOptions(token: string, signal: AbortSignal): Promise<SampleFilterOptions> {
  const result = await apiRequest('/api/v1/sample-filter-options', { accessToken: token, signal })
  if (isRecord(result) && Array.isArray(result['locations']) && result['locations'].every(isSampleLocation)
    && isStringList(result['sub_types']) && Array.isArray(result['toxins']) && result['toxins'].every(isToxinOptionFields)
    && Array.isArray(result['provinces']) && result['provinces'].every(isProvinceOption)) {
    // Deployments can race the API adding family, and new families can arrive later: fall back to 'other' instead of rejecting.
    const toxins = result['toxins'].map((item) => ({
      code: item.code, label: item.label, family: isToxinFamily(item['family']) ? item['family'] : 'other',
    }))
    return { locations: result['locations'], sub_types: result['sub_types'], toxins, provinces: result['provinces'] }
  }
  throw new Error('Invalid sample filter options response')
}

const sampleFileContentTypes = {
  csv: 'text/csv',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
} as const

export type SampleFileFormat = keyof typeof sampleFileContentTypes

export async function readSampleDownload(response: Response, format: SampleFileFormat, fallback: string, source: 'samples export' | 'import template') {
  const contentType = response.headers.get('Content-Type')?.split(';', 1)[0]
  if (contentType !== sampleFileContentTypes[format]) throw new Error(`Invalid ${source} response`)
  const name = response.headers.get('Content-Disposition')?.match(/filename="([\w.-]+)"/i)?.[1]
  return { blob: await response.blob(), filename: name?.endsWith('.' + format) ? name : fallback }
}

export function saveSampleFile(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  try {
    anchor.click()
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}

export async function exportSamples(criteria: URLSearchParams, token: string, signal: AbortSignal, format: SampleFileFormat = 'csv') {
  const params = new URLSearchParams()
  for (const [field, value] of criteria) {
    if (field !== 'page' && field !== 'page_size') params.append(field, value)
  }
  params.set('format', format)
  const response = await apiDownload('/api/v1/samples/export?' + params.toString(), { accessToken: token, signal })
  return readSampleDownload(response, format, 'samples.' + format, 'samples export')
}

export async function getSample(id: string, token: string, signal: AbortSignal): Promise<SampleDetail> {
  const params = new URLSearchParams({ sample_id: id })
  const payload = await apiRequest('/api/v1/sample-details?' + params, { accessToken: token, signal })
  if (!isDetail(payload)) throw new Error('Invalid sample detail response')
  return payload
}

/** JSON body of POST/PATCH /samples. Toxin values stay strings exactly as typed. */
export type SampleWriteBody = Readonly<Record<string, unknown>>

function samplePath(id: string): string {
  return '/api/v1/samples/' + encodeURIComponent(id)
}

function readWrittenSample(payload: unknown): SampleDetail {
  if (!isDetail(payload)) throw new Error('Invalid sample response')
  return payload
}

export async function createSample(body: SampleWriteBody, token: string): Promise<SampleDetail> {
  return readWrittenSample(await apiRequest('/api/v1/samples', { method: 'POST', body, accessToken: token }))
}

export async function updateSample(id: string, body: SampleWriteBody, token: string): Promise<SampleDetail> {
  return readWrittenSample(await apiRequest(samplePath(id), { method: 'PATCH', body, accessToken: token }))
}

export async function deleteSample(id: string, token: string): Promise<void> {
  await apiRequest(samplePath(id), { method: 'DELETE', accessToken: token })
}

/** POST /sample-deletions: all listed IDs are deleted in one transaction, or none of them. */
export async function deleteSamples(ids: readonly string[], token: string): Promise<void> {
  await apiRequest('/api/v1/sample-deletions', { method: 'POST', body: { sample_ids: ids }, accessToken: token })
}

/** POST /samples/{id}/process-steps: state is the next step; updated_at is the version the page was loaded with. */
export async function advanceProcess(id: string, body: SampleWriteBody, token: string): Promise<SampleDetail> {
  return readWrittenSample(await apiRequest(samplePath(id) + '/process-steps', { method: 'POST', body, accessToken: token }))
}

/** POST /samples/{id}/process-step-reversals: state is the latest step the page showed; reason is required. */
export async function reverseProcess(id: string, body: SampleWriteBody, token: string): Promise<SampleDetail> {
  return readWrittenSample(await apiRequest(samplePath(id) + '/process-step-reversals', { method: 'POST', body, accessToken: token }))
}
