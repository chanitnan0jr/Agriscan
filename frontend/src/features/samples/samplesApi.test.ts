import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  advanceProcess, createSample, deleteSample, deleteSamples, exportSamples, getSample, listSampleFilterOptions, listSamples, reverseProcess, saveSampleFile, toxinFamilies,
  updateSample,
} from './samplesApi'

const row = {
  sample_id: 'A+B', sub_type: 'Rice', province: 'Bangkok', region: 'Central', district: 'Chatuchak', food_feed_type: 'food',
  collection_date: null, received_at: '2026-05-01T00:00:00Z', status: 'completed', tested_toxin_count: 1, positive_toxin_count: 1,
}
const toxin = { toxin_code: 'AFB1', label: 'Aflatoxin B1', value: '0.00001', is_below_lod: false, unit: 'ug_kg', updated_at: '2026-05-01T00:00:00Z' }
const processLog = { state: 'registered', test_id: '', notes: '', conducted_by: null, performed_by: '', created_at: '2026-05-01T03:00:00Z' }
const detail = {
  ...row, district: 'Chatuchak', screening_result: 'positive', additional_info: null,
  purpose: null, sample_type: null, processing_type: null, collected_by: null, recorded_by_id: 7, recorded_by_name: 'Researcher A', updated_at: '2026-05-02T00:00:00.123456Z', mycotoxin_results: [toxin],
  process_logs: [processLog],
}
const status_counts = { pending: 0, in_progress: 0, completed: 1, flagged: 0 }
const page = { data: [row], total: 1, page: 1, page_size: 25, status_counts }
const signal = new AbortController().signal

afterEach(() => vi.restoreAllMocks())

describe('Samples API', () => {
  it('sends scoped requests, accepts max page_size=100, and keeps exact concentration decimals', async () => {
    const maxPage = { ...page, page_size: 100 }
    const request = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json(maxPage))
      .mockResolvedValueOnce(Response.json(detail))
    expect(await listSamples('province=Bangkok', 'token', signal)).toEqual(maxPage)
    expect(await getSample('A+B', 'token', signal)).toEqual(detail)
    expect(request).toHaveBeenNthCalledWith(1, '/api/v1/samples?province=Bangkok', expect.objectContaining({ headers: { Authorization: 'Bearer token' }, signal }))
    expect(request).toHaveBeenNthCalledWith(2, '/api/v1/sample-details?sample_id=A%2BB', expect.objectContaining({ signal }))
  })

  it.each([
    null, { ...page, data: 1 }, { ...page, data: [null] },
    ...Object.keys(row).map((key) => Object.assign({}, page, { data: [Object.assign({}, row, { [key]: false })] })),
    { ...page, data: [{ ...row, tested_toxin_count: -1 }] },
    { ...page, data: [{ ...row, food_feed_type: 'drink' }] }, { ...page, data: [{ ...row, district: null }] },
    { ...page, data: [{ ...row, district: undefined }] },
    { ...page, page: 0 }, { ...page, page: -1 }, { ...page, total: -1 }, { ...page, total: 0.1 },
    { ...page, total: '1' }, { ...page, status_counts: undefined }, { ...page, status_counts: null }, { ...page, status_counts: { ...status_counts, flagged: undefined } },
    ...Object.keys(status_counts).map((key) => Object.assign({}, page, { status_counts: Object.assign({}, status_counts, { [key]: -1 }) })),
    ...Object.keys(status_counts).map((key) => Object.assign({}, page, { status_counts: Object.assign({}, status_counts, { [key]: 1.5 }) })), { ...page, page_size: '25' }, { ...page, page_size: 0 }, { ...page, page_size: 101 },
  ])('rejects invalid list bodies', async (body) => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(body))
    await expect(listSamples('', 'token', signal)).rejects.toThrow('Invalid sample list response')
  })

  it.each([
    null, { ...detail, received_at: null }, { ...detail, district: null },
    { ...detail, screening_result: 5 }, { ...detail, additional_info: 5 }, { ...detail, status: false },
    { ...detail, purpose: 1 }, { ...detail, sample_type: 1 }, { ...detail, processing_type: 1 }, { ...detail, collected_by: 1 },
    { ...detail, recorded_by_id: '7' }, { ...detail, recorded_by_name: 7 }, { ...detail, recorded_by_name: false }, { ...detail, recorded_by_name: undefined },
    { ...detail, updated_at: null }, { ...detail, updated_at: undefined },
    { ...detail, mycotoxin_results: null }, { ...detail, mycotoxin_results: [null] },
    { ...detail, process_logs: null }, { ...detail, process_logs: [null] }, { ...detail, process_logs: [{ ...processLog, conducted_by: 4 }] },
    ...Object.keys(processLog).map((key) => Object.assign({}, detail, { process_logs: [Object.assign({}, processLog, { [key]: 4 })] })),
    ...Object.keys(toxin).map((key) => Object.assign({}, detail, { mycotoxin_results: [Object.assign({}, toxin, { [key]: 4 })] })),
  ])('rejects invalid detail bodies', async (body) => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(body))
    await expect(getSample('A+B', 'token', signal)).rejects.toThrow('Invalid sample detail response')
  })

  it('reads a detail whose recorded_by_name is null, such as a removed account', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ ...detail, recorded_by_name: null }))
    expect(await getSample('A+B', 'token', signal)).toMatchObject({ recorded_by_name: null })
  })

  it('accepts any string or null for process_state on list rows, and absence on detail', async () => {
    const rows = [
      { ...row, process_state: 'preparing' },
      { ...row, sample_id: 'S-2', process_state: 'some_future_step' },
      { ...row, sample_id: 'S-3', process_state: null },
    ]
    const listBody = { ...page, data: rows }
    const detailWithoutStep = { ...detail }
    delete (detailWithoutStep as Record<string, unknown>)['process_state']
    const request = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json(listBody))
      .mockResolvedValueOnce(Response.json(detailWithoutStep))
    expect(await listSamples('', 'token', signal)).toEqual(listBody)
    expect(await getSample('A+B', 'token', signal)).toEqual(detailWithoutStep)
    expect(request).toHaveBeenCalledTimes(2)
  })

  it.each([[false], [1], [{}], [['preparing']]])('rejects a list row whose process_state is %o', async (bad) => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ ...page, data: [{ ...row, process_state: bad }] }))
    await expect(listSamples('', 'token', signal)).rejects.toThrow('Invalid sample list response')
  })

  it('keeps problem details on missing records', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ code: 'RESOURCE_NOT_FOUND', request_id: 'req-1' }, { status: 404 }))
    await expect(getSample('missing', 'token', signal)).rejects.toMatchObject({ status: 404, requestId: 'req-1' })
  })
})

it('reads the scoped filter options with an abort signal and accepts empty and partial pairs', async () => {
  const locations = [{ region: '', province: 'Bangkok' }, { region: 'Northern', province: '' }]
  const toxins = [
    { code: 'AFB1', label: 'Aflatoxin B1', family: 'aflatoxin' }, { code: 'DON', label: 'Deoxynivalenol', family: 'trichothecene' },
  ]
  const provinces = [
    { province: 'Bangkok', province_th: 'กรุงเทพมหานคร', region: 'Central', districts: ['Chatuchak'] },
    { province: 'Trat', province_th: 'ตราด', region: 'Eastern', districts: [] },
  ]
  const request = vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json({ locations, sub_types: ['Maize', 'Rice'], toxins, provinces }))
    .mockResolvedValueOnce(Response.json({ locations: [], sub_types: [], toxins: [], provinces: [] }))
  await expect(listSampleFilterOptions('token', signal)).resolves.toEqual({ locations, sub_types: ['Maize', 'Rice'], toxins, provinces })
  await expect(listSampleFilterOptions('token', signal)).resolves.toEqual({ locations: [], sub_types: [], toxins: [], provinces: [] })
  expect(request).toHaveBeenCalledWith('/api/v1/sample-filter-options', expect.objectContaining({ headers: { Authorization: 'Bearer token' }, signal }))
})

const trat = { province: 'Trat', province_th: 'ตราด', region: 'Eastern', districts: ['Laem Ngop'] }
const valid = { locations: [], sub_types: [], toxins: [], provinces: [trat] }

it.each([
  [], { ...valid, locations: {} }, { ...valid, locations: [null] },
  { ...valid, locations: [{ region: false, province: 'Bangkok' }] }, { ...valid, locations: [{ region: 'Central' }] },
  { locations: [] }, { ...valid, sub_types: 'Rice' }, { ...valid, sub_types: [1] }, { ...valid, sub_types: null },
  { locations: [], sub_types: [] }, { ...valid, toxins: {} }, { ...valid, toxins: [null] },
  { ...valid, toxins: [{ code: 'AFB1' }] }, { ...valid, toxins: [{ code: 1, label: 'x' }] },
  { ...valid, toxins: [{ code: 'AFB1', label: false }] }, { ...valid, toxins: [{ code: null, label: 'Aflatoxin B1' }] },
  { locations: [], sub_types: [], toxins: [] }, { ...valid, provinces: {} }, { ...valid, provinces: [null] },
  { ...valid, provinces: [{ ...trat, province: 1 }] }, { ...valid, provinces: [{ ...trat, province_th: undefined }] },
  { ...valid, provinces: [{ ...trat, region: null }] }, { ...valid, provinces: [{ ...trat, districts: 'Laem Ngop' }] },
  { ...valid, provinces: [{ ...trat, districts: [1] }] }, { ...valid, provinces: [trat, { province: 'Bangkok' }] },
])('rejects an invalid filter options body', async (body) => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json(body))
  await expect(listSampleFilterOptions('token', signal)).rejects.toThrow('Invalid sample filter options response')
})

it('exports the five toxin families in catalog order and turns missing or unknown families into other', async () => {
  expect(toxinFamilies).toEqual(['aflatoxin', 'trichothecene', 'fumonisin', 'ochratoxin', 'other'])
  const raw = [
    { code: 'AFB1', label: 'Aflatoxin B1', family: 'aflatoxin' },
    { code: 'DON', label: 'Deoxynivalenol', family: 'trichothecene' },
    { code: 'FB1', label: 'Fumonisin B1', family: 'fumonisin' },
    { code: 'OTA', label: 'Ochratoxin A', family: 'ochratoxin' },
    { code: 'ZEA', label: 'Zearalenone', family: 'other' },
    { code: 'HT2', label: 'HT2' },
    { code: 'T2', label: 'T-2', family: 'new-family' },
    { code: 'PAT', label: 'Patulin', family: null },
    { code: 'CIT', label: 'Citrinin', family: 7 },
  ]
  vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({ ...valid, toxins: raw }))
  const result = await listSampleFilterOptions('token', signal)
  expect(result.toxins).toEqual([
    ...raw.slice(0, 5),
    { code: 'HT2', label: 'HT2', family: 'other' },
    { code: 'T2', label: 'T-2', family: 'other' },
    { code: 'PAT', label: 'Patulin', family: 'other' },
    { code: 'CIT', label: 'Citrinin', family: 'other' },
  ])
})

it('exports the current criteria as CSV without pagination and validates file headers', async () => {
  const body = 'Sample ID\nA+B'
  const request = vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(new Response(body, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="report.csv"' } }))
    .mockResolvedValueOnce(new Response(body, { headers: { 'Content-Type': 'text/csv' } }))
    .mockResolvedValueOnce(Response.json({}))
  const criteria = new URLSearchParams('province=Bangkok&page=2&page_size=50')
  expect(await exportSamples(criteria, 'token', signal)).toMatchObject({ filename: 'report.csv' })
  expect(await exportSamples(criteria, 'token', signal)).toMatchObject({ filename: 'samples.csv' })
  await expect(exportSamples(criteria, 'token', signal)).rejects.toThrow('Invalid samples export response')
  expect(request).toHaveBeenNthCalledWith(1, '/api/v1/samples/export?province=Bangkok&format=csv', expect.objectContaining({ signal }))
})

it('uses the requested XLSX format, reads the whole response, and rejects a different content type', async () => {
  const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  const body = Uint8Array.of(80, 75, 3, 4)
  const request = vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(new Response(body, { headers: { 'Content-Type': type, 'Content-Disposition': 'attachment; filename="run.xlsx"' } }))
    .mockResolvedValueOnce(new Response(body, { headers: { 'Content-Type': type, 'Content-Disposition': 'attachment; filename="run.csv"' } }))
    .mockResolvedValueOnce(new Response(body, { headers: { 'Content-Type': 'text/csv' } }))
    .mockResolvedValueOnce(new Response(body, { headers: { 'Content-Type': 'text/csv-invalid' } }))
  const criteria = new URLSearchParams('format=csv&search=A%2BB&page_size=100')
  const result = await exportSamples(criteria, 'token', signal, 'xlsx')
  expect(result.filename).toBe('run.xlsx')
  expect(body).toEqual(new Uint8Array(await result.blob.arrayBuffer()))
  expect(await exportSamples(criteria, 'token', signal, 'xlsx')).toMatchObject({ filename: 'samples.xlsx' })
  await expect(exportSamples(criteria, 'token', signal, 'xlsx')).rejects.toThrow('Invalid samples export response')
  await expect(exportSamples(criteria, 'token', signal)).rejects.toThrow('Invalid samples export response')
  expect(request).toHaveBeenNthCalledWith(1, '/api/v1/samples/export?format=xlsx&search=A%2BB', expect.objectContaining({ signal }))
  expect(criteria.toString()).toBe('format=csv&search=A%2BB&page_size=100')
})

it('surfaces a response whose file stream ended with an error', async () => {
  const body = new ReadableStream({ start(controller) { controller.error(new Error('File stream interrupted')) } })
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(body, { headers: { 'Content-Type': 'text/csv' } }))
  await expect(exportSamples(new URLSearchParams(), 'token', signal)).rejects.toThrow('File stream interrupted')
})

it('starts the download and revokes the object URL afterwards', () => {
  vi.useFakeTimers()
  const create = vi.fn(() => 'blob:1')
  const revoke = vi.fn()
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    expect(this.download).toBe('report.csv')
    expect(this.href).toBe('blob:1')
  })
  vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL: create, revokeObjectURL: revoke }))
  try {
    const blob = new Blob(['example'])
    saveSampleFile(blob, 'report.csv')
    expect(create).toHaveBeenCalledWith(blob)
    expect(click).toHaveBeenCalledTimes(1)
    expect(revoke).not.toHaveBeenCalled()
    vi.runAllTimers()
    expect(revoke).toHaveBeenCalledWith('blob:1')
  } finally {
    click.mockRestore()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  }
})

describe('sample writes', () => {
  it('POSTs the body as JSON with exact toxin strings and returns the detail', async () => {
    const request = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(detail, { status: 201 }))
    const body = { sub_type: 'Rice', region: 'Central', province: 'Bangkok', mycotoxin_results: { AFB1: '0.00001', DON: '<LOD' } }
    expect(await createSample(body, 'token')).toEqual(detail)
    const [url, init] = request.mock.calls[0] ?? []
    expect(url).toBe('/api/v1/samples')
    expect(init).toMatchObject({ method: 'POST', headers: { Authorization: 'Bearer token', 'Content-Type': 'application/json' } })
    expect(init?.body).toBe('{"sub_type":"Rice","region":"Central","province":"Bangkok","mycotoxin_results":{"AFB1":"0.00001","DON":"<LOD"}}')
  })

  it('PATCHes a percent-encoded path and rejects a malformed response', async () => {
    const request = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json(detail))
      .mockResolvedValueOnce(Response.json({ ...detail, updated_at: 1 }))
    expect(await updateSample('A/B #1', { updated_at: detail.updated_at, region: 'North' }, 'token')).toEqual(detail)
    expect(request.mock.calls[0]?.[0]).toBe('/api/v1/samples/A%2FB%20%231')
    expect(request.mock.calls[0]?.[1]).toMatchObject({ method: 'PATCH' })
    await expect(updateSample('A', { region: 'North' }, 'token')).rejects.toThrow('Invalid sample response')
  })

  it('DELETEs the encoded id and resolves on 204, surfacing problems otherwise', async () => {
    const request = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(Response.json({ code: 'INSUFFICIENT_PERMISSION' }, { status: 403 }))
    await expect(deleteSample('A+B', 'token')).resolves.toBeUndefined()
    expect(request.mock.calls[0]?.[0]).toBe('/api/v1/samples/A%2BB')
    expect(request.mock.calls[0]?.[1]).toMatchObject({ method: 'DELETE' })
    await expect(deleteSample('A+B', 'token')).rejects.toMatchObject({ status: 403, code: 'INSUFFICIENT_PERMISSION' })
  })

  it('POSTs bulk sample deletions and resolves on 204, surfacing problem field errors otherwise', async () => {
    const request = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(Response.json({
        code: 'RESOURCE_NOT_FOUND',
        errors: [{ field: 'sample_ids', code: 'NOT_FOUND', message: 'A-2' }],
      }, { status: 404 }))
    await expect(deleteSamples(['A-1', 'B/2+'], 'token')).resolves.toBeUndefined()
    const [url, init] = request.mock.calls[0] ?? []
    expect(url).toBe('/api/v1/sample-deletions')
    expect(init).toMatchObject({ method: 'POST', headers: { Authorization: 'Bearer token', 'Content-Type': 'application/json' } })
    expect(init?.body).toBe(JSON.stringify({ sample_ids: ['A-1', 'B/2+'] }))
    await expect(deleteSamples(['A-2'], 'token')).rejects.toMatchObject({
      status: 404, code: 'RESOURCE_NOT_FOUND', fieldErrors: [{ field: 'sample_ids', code: 'NOT_FOUND', message: 'A-2' }],
    })
  })

  it('POSTs the next step to the encoded process-steps path, returns the refreshed detail and rejects a malformed or conflicting reply', async () => {
    const refreshed = { ...detail, process_logs: [processLog, { ...processLog, state: 'preparing', conducted_by: 'Dr A' }] }
    const request = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json(refreshed))
      .mockResolvedValueOnce(Response.json({ ...detail, process_logs: 'x' }))
      .mockResolvedValueOnce(Response.json({ code: 'PROCESS_STEP_OUT_OF_ORDER' }, { status: 409 }))
    const body = { state: 'preparing', updated_at: detail.updated_at }
    expect(await advanceProcess('A/B #1', body, 'token')).toEqual(refreshed)
    const [url, init] = request.mock.calls[0] ?? []
    expect(url).toBe('/api/v1/samples/A%2FB%20%231/process-steps')
    expect(init).toMatchObject({ method: 'POST', headers: { Authorization: 'Bearer token' } })
    expect(init?.body).toBe(JSON.stringify(body))
    await expect(advanceProcess('A', body, 'token')).rejects.toThrow('Invalid sample response')
    await expect(advanceProcess('A', body, 'token')).rejects.toMatchObject({ status: 409, code: 'PROCESS_STEP_OUT_OF_ORDER' })
  })

  it('POSTs the latest step and reason to the encoded process-step-reversals path', async () => {
    const refreshed = { ...detail, process_logs: [processLog] }
    const request = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json(refreshed))
      .mockResolvedValueOnce(Response.json({ ...detail, process_logs: 'x' }))
      .mockResolvedValueOnce(Response.json({ code: 'PROCESS_AT_START' }, { status: 409 }))
    const body = { state: 'preparing', reason: 'wrong step', updated_at: detail.updated_at }
    expect(await reverseProcess('A/B #1', body, 'token')).toEqual(refreshed)
    const [url, init] = request.mock.calls[0] ?? []
    expect(url).toBe('/api/v1/samples/A%2FB%20%231/process-step-reversals')
    expect(init).toMatchObject({ method: 'POST', headers: { Authorization: 'Bearer token' } })
    expect(init?.body).toBe(JSON.stringify(body))
    await expect(reverseProcess('A', body, 'token')).rejects.toThrow('Invalid sample response')
    await expect(reverseProcess('A', body, 'token')).rejects.toMatchObject({ status: 409, code: 'PROCESS_AT_START' })
  })
})

it('preserves sample ownership on list rows and rejects invalid owner IDs', async () => {
  const data = [{ ...row, recorded_by_id: 7 }, { ...row, sample_id: 'OTHER', recorded_by_id: null }]
  const request = vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json({ ...page, data }))
    .mockResolvedValueOnce(Response.json({ ...page, data: [{ ...row, recorded_by_id: '7' }] }))
  expect((await listSamples('', 'token', signal)).data).toEqual(data)
  await expect(listSamples('', 'token', signal)).rejects.toThrow('Invalid sample list response')
  expect(request).toHaveBeenCalledTimes(2)
})

it('reads the recorder name on a list row and rejects a name that is not text', async () => {
  const named = { ...row, recorded_by_name: 'Researcher A' }
  vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json({ ...page, data: [named] }))
    .mockResolvedValueOnce(Response.json({ ...page, data: [{ ...row, recorded_by_name: 7 }] }))
    .mockResolvedValueOnce(Response.json({ ...page, data: [{ ...row, recorded_by_name: null }] }))
  expect((await listSamples('', 'token', signal)).data).toEqual([named])
  await expect(listSamples('', 'token', signal)).rejects.toThrow('Invalid sample list response')
  expect((await listSamples('', 'token', signal)).data).toEqual([{ ...row, recorded_by_name: null }])
})
