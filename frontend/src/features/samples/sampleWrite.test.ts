import { QueryClient } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../shared/api/client'
import {
  canEditSample, classifyWriteError, clearedToxinCodes, createBody, isDistrictRequired, emptySampleValues, invalidateSampleQueries, noticeState, patchBody,
  readSampleNotice, splitFieldErrors, storedResults, suggestionOptions, validateSampleValues, valuesFromDetail, withProvince,
} from './sampleWrite'
import type { ProvinceOption, SampleDetail, ToxinOption } from './samplesApi'

const detail: SampleDetail = {
  sample_id: 'RIC-2026-001', sub_type: 'Rice', province: 'Bangkok', region: 'Central', district: 'Chatuchak', food_feed_type: 'food',
  collection_date: '2026-03-04', received_at: '2026-05-01T00:00:00Z', status: 'completed', tested_toxin_count: 3, positive_toxin_count: 1,
  screening_result: 'positive', additional_info: 'cold', purpose: 'research', sample_type: 'field', processing_type: 'raw',
  collected_by: 'Somchai', recorded_by_id: 7, recorded_by_name: 'Researcher A', updated_at: '2026-05-02T00:00:00.123456Z',
  process_logs: [{ state: 'registered', test_id: '', notes: '', conducted_by: 'Dr A', performed_by: '', created_at: '2026-05-01T03:00:00Z' }],
  mycotoxin_results: [
    { toxin_code: 'AFB1', label: 'Aflatoxin B1', value: '0.00001', is_below_lod: false, unit: 'ug_kg', updated_at: '2026-05-02T00:00:00Z' },
    { toxin_code: 'DON', label: 'Deoxynivalenol', value: '0', is_below_lod: true, unit: 'ug_kg', updated_at: '2026-05-02T00:00:00Z' },
    { toxin_code: 'OTA', label: 'Ochratoxin A', value: '0', is_below_lod: false, unit: 'ug_kg', updated_at: '2026-05-02T00:00:00Z' },
  ],
}
const filled = valuesFromDetail(detail)

describe('valuesFromDetail', () => {
  it('prefills every field, keeping exact decimals, <LOD and a true zero apart', () => {
    expect(filled).toEqual({
      sample_id: 'RIC-2026-001', sub_type: 'Rice', food_feed_type: 'food', region: 'Central', province: 'Bangkok', district: 'Chatuchak',
      collection_date: '2026-03-04', purpose: 'research', sample_type: 'field', processing_type: 'raw', collected_by: 'Somchai',
      additional_info: 'cold', screening_result: 'positive',
      toxins: { AFB1: '0.00001', DON: '<LOD', OTA: '0' }, flagged: false, removed: [],
    })
  })

  it('turns every null into an empty string', () => {
    const sparse = valuesFromDetail({
      ...detail, food_feed_type: null, collection_date: null, purpose: null, sample_type: null, processing_type: null,
      collected_by: null, additional_info: null, screening_result: null, mycotoxin_results: [],
    })
    expect(sparse).toMatchObject({
      food_feed_type: '', collection_date: '', purpose: '', sample_type: '', processing_type: '', collected_by: '',
      additional_info: '', screening_result: '', toxins: {},
    })
  })
})

describe('validateSampleValues', () => {
  it('requires commodity, province and (on create only) district; the region follows the province so it is never asked for', () => {
    const create = validateSampleValues(emptySampleValues, 'create', emptySampleValues)
    expect(create.map(({ field }) => field)).toEqual(['sub_type', 'province', 'district'])
    expect(create.every(({ code }) => code === 'MISSING_REQUIRED_FIELD')).toBe(true)
    expect(validateSampleValues(emptySampleValues, 'edit', emptySampleValues).map(({ field }) => field)).toEqual(['sub_type', 'province'])
    expect(validateSampleValues({ ...emptySampleValues, sub_type: ' ', region: 'x', province: 'y', district: 'z' }, 'create', emptySampleValues).map(({ field }) => field))
      .toEqual(['sub_type'])
  })

  it('on edit requires district only when the stored sample has one', () => {
    expect(isDistrictRequired('create', emptySampleValues)).toBe(true)
    expect(isDistrictRequired('edit', emptySampleValues)).toBe(false)
    expect(isDistrictRequired('edit', { ...emptySampleValues, district: '  ' })).toBe(false)
    expect(isDistrictRequired('edit', filled)).toBe(true)
    expect(validateSampleValues({ ...filled, district: ' ' }, 'edit', filled).map(({ field }) => field)).toEqual(['district'])
    expect(validateSampleValues({ ...filled, district: '' }, 'edit', { ...filled, district: '' })).toEqual([])
  })

  it('rejects reserved TEST- ids in any case and accepts everything else', () => {
    expect(validateSampleValues({ ...filled, sample_id: ' test-1 ' }, 'create', emptySampleValues)).toEqual([
      { field: 'sample_id', code: 'RESERVED_SAMPLE_ID', message: 'reserved' },
    ])
    expect(validateSampleValues({ ...filled, sample_id: 'TESTING-1' }, 'create', emptySampleValues)).toEqual([])
    expect(validateSampleValues({ ...filled, sample_id: '' }, 'create', emptySampleValues)).toEqual([])
  })
})

describe('createBody', () => {
  it('sends only required and filled fields, with toxin text untouched', () => {
    expect(createBody({
      ...emptySampleValues, sub_type: ' Rice ', region: 'Central', province: 'Bangkok', district: ' Muang ', purpose: 'research',
      toxins: { AFB1: ' 0.00001 ', DON: '<LOD', OTA: '0', FB1: '  ', ZEA: '' },
    })).toEqual({
      sub_type: 'Rice', region: 'Central', province: 'Bangkok', district: 'Muang', purpose: 'research',
      mycotoxin_results: { AFB1: '0.00001', DON: '<LOD', OTA: '0' },
    })
  })

  it('omits collection_date, optional text and mycotoxin_results when untouched, and never sends status', () => {
    const body = createBody({ ...emptySampleValues, sub_type: 'Rice', region: 'Central', province: 'Bangkok', flagged: true })
    expect(body).toEqual({ sub_type: 'Rice', region: 'Central', province: 'Bangkok' })
    expect(body).not.toHaveProperty('collection_date')
    expect(body).not.toHaveProperty('flagged')
    expect(body).not.toHaveProperty('status')
  })

  it('sends a typed sample id and the date the user picked', () => {
    expect(createBody({ ...filled, sample_id: ' X-1 ', toxins: {} })).toMatchObject({
      sample_id: 'X-1', collection_date: '2026-03-04', screening_result: 'positive', additional_info: 'cold',
    })
  })
})

describe('patchBody', () => {
  const version = detail.updated_at

  it('sends flagged only when the checkbox changed, never status', () => {
    expect(valuesFromDetail({ ...detail, status: 'flagged' }).flagged).toBe(true)
    expect(patchBody(filled, { ...filled, flagged: true }, version)).toEqual({ updated_at: version, flagged: true })
    const flagged = valuesFromDetail({ ...detail, status: 'flagged' })
    expect(patchBody(flagged, { ...flagged, flagged: false }, version)).toEqual({ updated_at: version, flagged: false })
    expect(patchBody(flagged, { ...flagged, region: 'North' }, version)).toEqual({ updated_at: version, region: 'North', province: 'Bangkok' })
  })

  it('returns null when nothing changed, ignoring surrounding whitespace and blank toxins', () => {
    expect(patchBody(filled, filled, version)).toBeNull()
    expect(patchBody(filled, { ...filled, region: ' Central ', toxins: { ...filled.toxins, AFB1: '0.00001 ', FB1: ' ' } }, version)).toBeNull()
  })

  it('sends updated_at plus only the changed fields, using null to clear nullable ones', () => {
    expect(patchBody(filled, {
      ...filled, region: 'North', district: '', collection_date: '', purpose: '', additional_info: 'warm',
    }, version)).toEqual({
      updated_at: version, region: 'North', province: 'Bangkok', district: '', collection_date: null, purpose: null, additional_info: 'warm',
    })
  })

  it('sends region and province together whenever either changes, trimmed, and neither when both are untouched', () => {
    expect(patchBody(filled, { ...filled, province: 'Chiang Mai', region: 'Northern' }, version)).toEqual({ updated_at: version, region: 'Northern', province: 'Chiang Mai' })
    expect(patchBody(filled, { ...filled, province: ' Chiang Mai ' }, version)).toEqual({ updated_at: version, region: 'Central', province: 'Chiang Mai' })
    expect(patchBody(filled, { ...filled, district: 'Dusit' }, version)).toEqual({ updated_at: version, district: 'Dusit' })
  })

  it('upserts only the toxins whose text changed, as strings', () => {
    expect(patchBody(filled, { ...filled, toxins: { AFB1: '0.00001', DON: '2.25', OTA: '<LOD', FB1: '3.10' } }, version)).toEqual({
      updated_at: version, mycotoxin_results: { DON: '2.25', OTA: '<LOD', FB1: '3.10' },
    })
  })

  it('names the results to remove, and never sends a value for one of them', () => {
    const removed = { ...filled, removed: ['AFB1', 'DON'], toxins: { ...filled.toxins, AFB1: '9', OTA: '4' } }
    expect(patchBody(filled, removed, version)).toEqual({ updated_at: version, mycotoxin_results: { OTA: '4' }, remove_mycotoxin_results: ['AFB1', 'DON'] })
    expect(patchBody(filled, { ...filled, removed: ['OTA'] }, version)).toEqual({ updated_at: version, remove_mycotoxin_results: ['OTA'] })
  })

  it('never sends the immutable sample id', () => {
    expect(patchBody(filled, { ...filled, sample_id: 'OTHER' }, version)).toBeNull()
  })
})

describe('classifyWriteError', () => {
  const problem = (status: number, code: string, fieldErrors: ApiError['fieldErrors'] = []) => new ApiError(status, code, 'detail text', 'req', fieldErrors)

  it('keeps field errors from 422 SAMPLE_INVALID', () => {
    const errors = [{ field: 'region', code: 'MISSING_REQUIRED_FIELD', message: 'm' }]
    expect(classifyWriteError(problem(422, 'SAMPLE_INVALID', errors))).toEqual({ kind: 'invalid', errors })
  })

  it('reports a version conflict and turns a duplicate id into a sample_id field error', () => {
    expect(classifyWriteError(problem(409, 'VERSION_CONFLICT'))).toEqual({ kind: 'conflict' })
    expect(classifyWriteError(problem(409, 'DUPLICATE_SAMPLE_ID'))).toEqual({
      kind: 'invalid', errors: [{ field: 'sample_id', code: 'DUPLICATE_SAMPLE_ID', message: 'detail text' }],
    })
  })

  it.each([
    [401, 'expired'], [403, 'denied'], [404, 'missing'], [500, 'failed'], [422, 'failed'],
  ] as const)('maps HTTP %i without field errors to %s', (status, kind) => {
    expect(classifyWriteError(problem(status, 'X'))).toEqual({ kind })
  })

  it('treats network failures as a generic failure', () => {
    expect(classifyWriteError(new TypeError('offline'))).toEqual({ kind: 'failed' })
  })
})

describe('splitFieldErrors', () => {
  it('keys form and toxin errors by input name and leaves the rest as general messages', () => {
    const district = { field: 'district', code: 'A', message: 'a' }
    const toxin = { field: 'mycotoxin_results.AFB1', code: 'B', message: 'b' }
    const body = { field: 'body', code: 'NO_UPDATABLE_FIELDS', message: 'c' }
    const later = { field: 'district', code: 'D', message: 'd' }
    const stranger = { field: 'mycotoxin_results.NOPE', code: 'INVALID_TOXIN_CODE', message: 'e' }
    expect(splitFieldErrors([district, toxin, body, later, stranger], new Set(['AFB1']))).toEqual({
      byField: { district: later, 'mycotoxin_results.AFB1': toxin }, general: [body, stranger],
    })
    expect(splitFieldErrors([], new Set())).toEqual({ byField: {}, general: [] })
  })
})

describe('splitFieldErrors and the read-only region', () => {
  const mismatch = { field: 'region', code: 'REGION_MISMATCH', message: 'region must be Central' }

  it('moves a region error onto the province, which the user can act on', () => {
    expect(splitFieldErrors([mismatch], new Set())).toEqual({ byField: { province: mismatch }, general: [] })
  })

  it('lets a province error win over a region error, whichever comes first', () => {
    const invalid = { field: 'province', code: 'INVALID_ENUM', message: 'unknown' }
    expect(splitFieldErrors([mismatch, invalid], new Set()).byField).toEqual({ province: invalid })
    expect(splitFieldErrors([invalid, mismatch], new Set()).byField).toEqual({ province: invalid })
  })
})

describe('withProvince', () => {
  const catalog: ProvinceOption[] = [
    { province: 'Bangkok', province_th: 'กรุงเทพมหานคร', region: 'Central', districts: ['Chatuchak', 'Dusit'] },
    { province: 'Nonthaburi', province_th: 'นนทบุรี', region: 'Central', districts: ['Dusit', 'Bang Yai'] },
    { province: 'Chiang Mai', province_th: 'เชียงใหม่', region: 'Northern', districts: ['Mueang Chiang Mai'] },
    { province: 'Trat', province_th: 'ตราด', region: 'Eastern', districts: [] },
  ]

  it('sets the region from the catalog and clears the district only when it came from the old province list', () => {
    expect(withProvince(filled, filled, 'Chiang Mai', catalog)).toEqual({ ...filled, province: 'Chiang Mai', region: 'Northern', district: '' })
  })

  it('keeps a district the user typed that is not in the old province list', () => {
    const typed = { ...filled, district: 'Somewhere else' }
    expect(withProvince(typed, filled, 'Chiang Mai', catalog)).toMatchObject({ region: 'Northern', district: 'Somewhere else' })
  })

  it('keeps a district that the new province lists too', () => {
    expect(withProvince({ ...filled, district: 'Dusit' }, filled, 'Nonthaburi', catalog)).toMatchObject({ province: 'Nonthaburi', district: 'Dusit' })
  })

  it('keeps the typed district when the old province has no suggestions or is not in the catalog', () => {
    const typed = { ...filled, province: 'Trat', region: 'Eastern', district: 'Laem Ngop' }
    expect(withProvince(typed, filled, 'Bangkok', catalog)).toMatchObject({ region: 'Central', district: 'Laem Ngop' })
    const unknown = { ...filled, province: 'Krung Thep', district: 'Chatuchak' }
    expect(withProvince(unknown, { ...filled, province: 'Krung Thep' }, 'Trat', catalog)).toMatchObject({ region: 'Eastern', district: 'Chatuchak' })
  })

  it('empties the region for the placeholder, and returns to the stored region when the stored unlisted province is picked again', () => {
    expect(withProvince(filled, filled, '', catalog)).toMatchObject({ province: '', region: '' })
    const stored = { ...filled, province: 'Krung Thep', region: 'Middle', district: '' }
    const moved = withProvince(stored, stored, 'Trat', catalog)
    expect(moved.region).toBe('Eastern')
    expect(withProvince(moved, stored, 'Krung Thep', catalog)).toMatchObject({ province: 'Krung Thep', region: 'Middle' })
  })
})

describe('notice state', () => {
  it('round-trips each kind and rejects anything else', () => {
    for (const kind of ['created', 'saved', 'deleted'] as const) {
      expect(readSampleNotice(noticeState(kind, 'A+B'))).toEqual({ kind, id: 'A+B' })
    }
    expect(readSampleNotice(null)).toBeNull()
    expect(readSampleNotice({})).toBeNull()
    expect(readSampleNotice({ notice: 'saved' })).toBeNull()
    expect(readSampleNotice({ notice: { kind: 'saved', id: 4 } })).toBeNull()
    expect(readSampleNotice({ notice: { kind: 'other', id: 'A' } })).toBeNull()
  })
})

it('marks the import-template-samples query stale on delete without marking the template columns', () => {
  const client = new QueryClient()
  client.setQueryData(['import-template-samples', 'province=Bangkok'], 1)
  client.setQueryData(['import-template-columns'], 1)
  invalidateSampleQueries(client, 'active')
  expect(client.getQueryState(['import-template-samples', 'province=Bangkok'])?.isInvalidated).toBe(true)
  expect(client.getQueryState(['import-template-columns'])?.isInvalidated).toBe(false)
})

it('marks every cached sample query stale without refetching', () => {
  const client = new QueryClient()
  const keys = ['sample-list', 'sample-detail', 'sample-filter-options', 'sample-export-count', 'dashboard']
  for (const key of keys) client.setQueryData([key, 'own_samples'], 1)
  invalidateSampleQueries(client)
  expect(keys.map((key) => client.getQueryState([key, 'own_samples'])?.isInvalidated)).toEqual([true, true, true, true, false])
})

it('refetches the sample queries on screen when asked to', async () => {
  const client = new QueryClient()
  const invalidate = vi.spyOn(client, 'invalidateQueries')
  invalidateSampleQueries(client, 'active')
  expect(invalidate.mock.calls.map(([filters]) => filters?.refetchType)).toEqual(['active', 'active', 'active', 'active', 'active'])
  expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey?.[0])).toEqual(['sample-list', 'sample-detail', 'sample-filter-options', 'sample-export-count', 'import-template-samples'])
})

it('lets administrators edit everything and researchers only their own samples', () => {
  expect(canEditSample('lab_all_samples', 1, 7)).toBe(true)
  expect(canEditSample('own_samples', 7, 7)).toBe(true)
  expect(canEditSample('own_samples', 1, 7)).toBe(false)
  expect(canEditSample('own_samples', 1, null)).toBe(false)
  expect(canEditSample(null, 7, 7)).toBe(false)
})

it('turns filter options into suggestions plus the toxin catalog, or a loading or error toxin state while unavailable', () => {
  const toxins: ToxinOption[] = [{ code: 'AFB1', label: 'Aflatoxin B1', family: 'aflatoxin' }]
  const provinces = [{ province: 'Bangkok', province_th: 'กรุงเทพมหานคร', region: 'Central', districts: ['Dusit'] }]
  const locations = [{ region: 'Central', province: 'Bangkok' }]
  expect(suggestionOptions({ locations, sub_types: ['Rice'], toxins, provinces }, false))
    .toEqual({ provinces, subTypes: ['Rice'], toxins: { kind: 'ready', toxins } })
  expect(suggestionOptions({ locations: [], sub_types: [], toxins, provinces: [] }, true).toxins).toEqual({ kind: 'ready', toxins })
  expect(suggestionOptions(undefined, false)).toEqual({ provinces: [], subTypes: [], toxins: { kind: 'loading' } })
  expect(suggestionOptions(undefined, true)).toEqual({ provinces: [], subTypes: [], toxins: { kind: 'error' } })
})

it('lists saved results with their rendered value, and finds the stored toxins a user emptied', () => {
  expect(storedResults(detail)).toEqual([
    { code: 'AFB1', label: 'Aflatoxin B1', value: '0.00001' }, { code: 'DON', label: 'Deoxynivalenol', value: '<LOD' },
    { code: 'OTA', label: 'Ochratoxin A', value: '0' },
  ])
  expect([...clearedToxinCodes(filled.toxins, { AFB1: '', DON: '  ', OTA: '0', ZEA: '' })]).toEqual(['AFB1', 'DON'])
  expect([...clearedToxinCodes({ ...filled.toxins, ZEA: '' }, { AFB1: '0.00001', DON: '<LOD', OTA: '0' })]).toEqual([])
  expect([...clearedToxinCodes(filled.toxins, {})]).toEqual(['AFB1', 'DON', 'OTA'])
})
