import { apiRequest, isRecord } from '../../shared/api/client'
import { isSampleStatus, type sampleStatuses } from './sampleCriteria'

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function isNullableText(value: unknown): value is string | null {
  return value === null || typeof value === 'string'
}

function isSummary(value: unknown): value is SampleSummary {
  if (!isRecord(value)) return false
  return typeof value['sample_id'] === 'string'
    && typeof value['sub_type'] === 'string'
    && typeof value['province'] === 'string'
    && typeof value['region'] === 'string'
    && isNullableText(value['collection_date'])
    && isSampleStatus(value['status'])
    && isCount(value['tested_toxin_count'])
    && isCount(value['positive_toxin_count'])
}

type SampleStatus = (typeof sampleStatuses)[number]

export type SampleSummary = {
  sample_id: string
  sub_type: string
  province: string
  region: string
  collection_date: string | null
  status: SampleStatus
  tested_toxin_count: number
  positive_toxin_count: number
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

export type SampleDetail = SampleSummary & {
  district: string
  received_at: string
  screening_result: string | null
  additional_info: string | null
  mycotoxin_results: ToxinResult[]
}

function isDetail(value: unknown): value is SampleDetail {
  if (!isRecord(value)) return false
  const results = value['mycotoxin_results']
  return typeof value['district'] === 'string' && typeof value['received_at'] === 'string'
    && isNullableText(value['screening_result']) && isNullableText(value['additional_info'])
    && Array.isArray(results) && results.every(isToxin) && isSummary(value)
}

export async function listSamples(criteria: string, token: string, signal: AbortSignal) {
  const path = criteria ? '/api/v1/samples?' + criteria : '/api/v1/samples'
  const payload = await apiRequest(path, { accessToken: token, signal })
  if (isRecord(payload)) {
    const { data, total, page, page_size } = payload
    if (Array.isArray(data) && data.every(isSummary) && isCount(total) && isCount(page) && page > 0
      && isCount(page_size) && page_size > 0 && page_size <= 100) {
      return { data, total, page, page_size }
    }
  }
  throw new Error('Invalid sample list response')
}

export async function getSample(id: string, token: string, signal: AbortSignal): Promise<SampleDetail> {
  const params = new URLSearchParams({ sample_id: id })
  const payload = await apiRequest('/api/v1/sample-details?' + params, { accessToken: token, signal })
  if (!isDetail(payload)) throw new Error('Invalid sample detail response')
  return payload
}
