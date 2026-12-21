import type { QueryClient } from '@tanstack/react-query'
import { ApiError, isRecord, type FieldError } from '../../shared/api/client'
import type { SampleDetail, SampleFilterOptions, SampleLocation, SampleWriteBody, ToxinOption } from './samplesApi'

/** Every non-toxin input of the add/edit form, in the order the form shows them. */
export const sampleFormTextFields = [
  'sample_id', 'sub_type', 'food_feed_type', 'region', 'province', 'district', 'collection_date',
  'purpose', 'sample_type', 'processing_type', 'collected_by', 'additional_info', 'screening_result',
] as const
export type SampleFormTextField = (typeof sampleFormTextFields)[number]
export type SampleFormMode = 'create' | 'edit'

/** All values are raw text: toxin concentrations never become numbers. An empty string means "not set". */
export type SampleFormValues = { readonly [K in SampleFormTextField]: string } & {
  readonly toxins: Readonly<Record<string, string>>
  /** The "Flag for review" checkbox; PATCH sends `flagged` only when it changed. */
  readonly flagged: boolean
}

export const emptySampleValues: SampleFormValues = {
  sample_id: '', sub_type: '', food_feed_type: '', region: '', province: '', district: '', collection_date: '',
  purpose: '', sample_type: '', processing_type: '', collected_by: '', additional_info: '', screening_result: '',
  toxins: {}, flagged: false,
}

export const toxinFieldPrefix = 'mycotoxin_results.'
const requiredFields = ['sub_type', 'region', 'province'] as const
/** Fields PATCH may clear with null; the rest (location) are sent as text. */
const nullableFields = new Set<SampleFormTextField>([
  'food_feed_type', 'collection_date', 'purpose', 'sample_type', 'processing_type', 'collected_by', 'additional_info', 'screening_result',
])
const optionalOnCreate = sampleFormTextFields.filter((field) => !requiredFields.some((name) => name === field))
const patchableFields = sampleFormTextFields.filter((field) => field !== 'sample_id')

export function valuesFromDetail(detail: SampleDetail): SampleFormValues {
  const toxins: Record<string, string> = {}
  for (const result of detail.mycotoxin_results) toxins[result.toxin_code] = result.is_below_lod ? '<LOD' : result.value
  return {
    sample_id: detail.sample_id, sub_type: detail.sub_type, food_feed_type: detail.food_feed_type ?? '',
    region: detail.region, province: detail.province, district: detail.district, collection_date: detail.collection_date ?? '',
    purpose: detail.purpose ?? '', sample_type: detail.sample_type ?? '', processing_type: detail.processing_type ?? '',
    collected_by: detail.collected_by ?? '', additional_info: detail.additional_info ?? '',
    screening_result: detail.screening_result ?? '', toxins, flagged: detail.status === 'flagged',
  }
}

/** A stored toxin result as shown read-only: rendered value ("<LOD" or the exact decimal text) plus its label. */
export type StoredResult = { readonly code: string; readonly label: string; readonly value: string }

export function storedResults(detail: SampleDetail): StoredResult[] {
  return detail.mycotoxin_results.map((result) => ({ code: result.toxin_code, label: result.label, value: result.is_below_lod ? '<LOD' : result.value }))
}

/** District is required on create, and on edit whenever the stored sample already has one (it can be changed, not blanked). */
export function isDistrictRequired(mode: SampleFormMode, initial: SampleFormValues): boolean {
  return mode === 'create' || initial.district.trim() !== ''
}

/** Stored toxin inputs the user emptied: saving cannot remove a result, so the form says so instead of ignoring it silently. */
export function clearedToxinCodes(initial: Readonly<Record<string, string>>, values: Readonly<Record<string, string>>): ReadonlySet<string> {
  return new Set(Object.keys(initial).filter((code) => initial[code] !== '' && (values[code] ?? '').trim() === ''))
}

/** Client-side checks that mirror the server's required fields; everything else is validated by the API (422). */
export function validateSampleValues(values: SampleFormValues, mode: SampleFormMode, initial: SampleFormValues): FieldError[] {
  const required: readonly SampleFormTextField[] = isDistrictRequired(mode, initial) ? [...requiredFields, 'district'] : requiredFields
  const errors = sampleFormTextFields
    .filter((field) => required.includes(field) && values[field].trim() === '')
    .map((field) => ({ field, code: 'MISSING_REQUIRED_FIELD', message: 'required' }))
  if (values.sample_id.trim().toUpperCase().startsWith('TEST-')) {
    errors.push({ field: 'sample_id', code: 'RESERVED_SAMPLE_ID', message: 'reserved' })
  }
  return errors
}

function typedToxins(toxins: Readonly<Record<string, string>>, initial: Readonly<Record<string, string>>): Record<string, string> {
  const sent: Record<string, string> = {}
  for (const [code, text] of Object.entries(toxins)) {
    const value = text.trim()
    if (value !== '' && value !== initial[code]) sent[code] = value
  }
  return sent
}

/** POST body: required fields always, optional ones only when filled, toxins exactly as typed (blank = not tested). */
export function createBody(values: SampleFormValues): SampleWriteBody {
  const body: Record<string, unknown> = {}
  for (const field of requiredFields) body[field] = values[field].trim()
  for (const field of optionalOnCreate) {
    const value = values[field].trim()
    if (value !== '') body[field] = value
  }
  const toxins = typedToxins(values.toxins, {})
  if (Object.keys(toxins).length > 0) body['mycotoxin_results'] = toxins
  return body
}

/** PATCH body with only the changed fields plus updated_at, or null when nothing changed. */
export function patchBody(initial: SampleFormValues, values: SampleFormValues, updatedAt: string): SampleWriteBody | null {
  const body: Record<string, unknown> = {}
  for (const field of patchableFields) {
    const next = values[field].trim()
    if (next === initial[field].trim()) continue
    body[field] = next === '' && nullableFields.has(field) ? null : next
  }
  const toxins = typedToxins(values.toxins, initial.toxins)
  if (Object.keys(toxins).length > 0) body['mycotoxin_results'] = toxins
  if (values.flagged !== initial.flagged) body['flagged'] = values.flagged
  return Object.keys(body).length === 0 ? null : { updated_at: updatedAt, ...body }
}

export type WriteFailure =
  | { readonly kind: 'invalid'; readonly errors: readonly FieldError[] }
  | { readonly kind: 'conflict' }
  | { readonly kind: 'expired' }
  | { readonly kind: 'denied' }
  | { readonly kind: 'missing' }
  | { readonly kind: 'failed' }

/** Maps an API problem onto what the form should show. */
export function classifyWriteError(error: unknown): WriteFailure {
  if (!(error instanceof ApiError)) return { kind: 'failed' }
  if (error.status === 422 && error.fieldErrors.length > 0) return { kind: 'invalid', errors: error.fieldErrors }
  if (error.code === 'VERSION_CONFLICT') return { kind: 'conflict' }
  if (error.code === 'DUPLICATE_SAMPLE_ID') {
    return { kind: 'invalid', errors: [{ field: 'sample_id', code: error.code, message: error.detail }] }
  }
  switch (error.status) {
    case 401: return { kind: 'expired' }
    case 403: return { kind: 'denied' }
    case 404: return { kind: 'missing' }
    default: return { kind: 'failed' }
  }
}

const textFieldNames: ReadonlySet<string> = new Set(sampleFormTextFields)

/** Field errors keyed by input name (toxins as `mycotoxin_results.<code>`); anything else is shown as a general message. */
export function splitFieldErrors(errors: readonly FieldError[], toxinCodes: ReadonlySet<string>) {
  const byField: Record<string, FieldError> = {}
  const general: FieldError[] = []
  for (const error of errors) {
    const known = textFieldNames.has(error.field)
      || error.field.startsWith(toxinFieldPrefix) && toxinCodes.has(error.field.slice(toxinFieldPrefix.length))
    if (known) byField[error.field] = error
    else general.push(error)
  }
  return { byField, general }
}

export type SampleNotice = { readonly kind: 'created' | 'saved' | 'deleted'; readonly id: string }

/** Router state handed to the next page so it can confirm what just happened. */
export function noticeState(kind: SampleNotice['kind'], id: string) {
  return { notice: { kind, id } }
}

export function readSampleNotice(state: unknown): SampleNotice | null {
  if (!isRecord(state)) return null
  const notice = state['notice']
  if (!isRecord(notice) || typeof notice['id'] !== 'string') return null
  const kind = notice['kind']
  return kind === 'created' || kind === 'saved' || kind === 'deleted' ? { kind, id: notice['id'] } : null
}

const sampleQueryKeys = ['sample-list', 'sample-detail', 'sample-filter-options', 'sample-export-count'] as const

/** Marks every cached sample query stale; pages that show them refetch the next time they mount. */
export function invalidateSampleQueries(client: QueryClient) {
  for (const key of sampleQueryKeys) void client.invalidateQueries({ queryKey: [key], refetchType: 'none' })
}

/** Researchers edit only what they recorded; administrators edit everything. */
export function canEditSample(scope: 'own_samples' | 'lab_all_samples' | null, userId: number, recordedById: number | null): boolean {
  if (scope === 'lab_all_samples') return true
  return scope === 'own_samples' && recordedById === userId
}

/** The toxin inputs come from the backend catalog, so the form has to wait for them (or retry when the request failed). */
export type ToxinState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'error' }
  | { readonly kind: 'ready'; readonly toxins: readonly ToxinOption[] }

export type SampleFormOptions = { readonly locations: readonly SampleLocation[]; readonly subTypes: readonly string[]; readonly toxins: ToxinState }

/** Datalist suggestions and the toxin catalog from the filter-options query; suggestions are optional, toxins are not. */
export function suggestionOptions(options: SampleFilterOptions | undefined, failed: boolean): SampleFormOptions {
  if (options) return { locations: options.locations, subTypes: options.sub_types, toxins: { kind: 'ready', toxins: options.toxins } }
  return { locations: [], subTypes: [], toxins: { kind: failed ? 'error' : 'loading' } }
}
