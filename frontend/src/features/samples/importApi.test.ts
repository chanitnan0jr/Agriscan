import { afterEach, expect, it, vi } from 'vitest'
import { commitImport, downloadPrefilledTemplate, downloadTemplate, listTemplateColumns, previewImport } from './importApi'

const file = new File(['Sample ID,AFB1\nA-01,1'], 'data.csv')
const diagnostics = { failed_rows: [], unmatched_sample_ids: [] }
const preview = {
  ...diagnostics, total_rows: 1, valid_rows: 1, duplicate_sample_ids: [], blank_toxin_cells: 0, ignored_columns: [], preview_token: 'proof',
}
const result = { ...diagnostics, created_count: 0, overwritten_count: 0, updated_count: 1, skipped_count: 0 }
const signal = new AbortController().signal
const xlsx = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

afterEach(() => vi.restoreAllMocks())

it('sends the same File as multipart on preview and commit while preserving bearer token', async () => {
  const fetch = vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json(preview))
    .mockResolvedValueOnce(Response.json(result))
    .mockResolvedValueOnce(Response.json(result))
  expect(await previewImport('create', file, 'token', signal)).toEqual(preview)
  await commitImport({ mode: 'create', file, token: 'proof', ids: ['A+B'], policy: 'overwrite' }, 'token', signal)
  await commitImport({ mode: 'update', file }, 'token', signal)
  expect(fetch.mock.calls.map(([path]) => path)).toEqual(['/api/v1/imports/preview', '/api/v1/imports', '/api/v1/imports'])
  for (const [, init] of fetch.mock.calls) {
    expect(init?.method).toBe('POST')
    expect(init?.headers).toEqual({ Authorization: 'Bearer token' })
    expect(init?.signal).toBe(signal)
    expect(init?.body).toBeInstanceOf(FormData)
    if (!(init?.body instanceof FormData)) throw new Error('Expected multipart body')
    expect(init.body.get('file')).toBe(file)
  }
  expect(fetch.mock.calls[1]?.[1]?.body).toEqual(expect.any(FormData))
  const create = fetch.mock.calls[1]?.[1]?.body
  const update = fetch.mock.calls[2]?.[1]?.body
  if (!(create instanceof FormData) || !(update instanceof FormData)) throw new Error('Expected multipart controls')
  expect(create.get('mode')).toBe('create')
  expect(create.get('preview_token')).toBe('proof')
  expect(create.get('confirmed_duplicate_ids')).toBe('["A+B"]')
  expect(create.get('duplicate_policy')).toBe('overwrite')
  expect([...update.keys()]).toEqual(['mode', 'file'])
})

it('requires a creation preview token, accepts an update preview without one and validates counts and diagnostics', async () => {
  const noProof = { ...preview, preview_token: undefined }
  const failure = { row_number: 2, sample_id: 'bad', code: 'INVALID_DATE', import_error: 'wrong date', raw_row: { date: 'yesterday' } }
  const fetch = vi.spyOn(globalThis, 'fetch')
  fetch.mockResolvedValueOnce(Response.json(noProof))
  await expect(previewImport('create', file, 'token', signal)).rejects.toThrow('Invalid import preview')
  fetch.mockResolvedValueOnce(Response.json({ ...noProof, failed_rows: [failure] }))
  await expect(previewImport('update', file, 'token', signal)).resolves.toMatchObject({ failed_rows: [failure] })
  for (const invalid of [
    null, { ...preview, total_rows: -1 }, { ...preview, total_rows: '1' }, { ...preview, valid_rows: 2 }, { ...preview, duplicate_sample_ids: [1] },
    { ...preview, unmatched_sample_ids: null }, { ...preview, failed_rows: [null] }, { ...preview, failed_rows: [failure.row_number] },
    ...Object.entries({ row_number: 0, sample_id: false, code: [], import_error: null, raw_row: ['v'] })
      .map(([key, bad]) => Object.assign({}, preview, { failed_rows: [Object.assign({}, failure, { [key]: bad })] })),
    { ...preview, failed_rows: [{ ...failure, raw_row: { date: 3, sample_id: 'sample' } }] }, { ...preview, preview_token: '' },
  ]) {
    fetch.mockResolvedValueOnce(Response.json(invalid))
    // oxlint-disable-next-line eslint/no-await-in-loop -- Stub responses apply in order.
    await expect(previewImport('create', file, 'token', signal)).rejects.toThrow('Invalid import preview')
  }
  fetch.mockResolvedValueOnce(Response.json(preview))
  await expect(previewImport('update', file, 'token', signal)).rejects.toThrow('Invalid import preview')
  const { preview_token: _token, ...updatePreview } = preview
  const richPreview = { ...preview, blank_toxin_cells: 12, ignored_columns: ['AFB2x', 'remark'] }
  fetch.mockResolvedValueOnce(Response.json(richPreview))
  await expect(previewImport('create', file, 'token', signal)).resolves.toEqual(richPreview)
  fetch.mockResolvedValueOnce(Response.json({ ...updatePreview, blank_toxin_cells: 3, ignored_columns: ['AFB2x'] }))
  await expect(previewImport('update', file, 'token', signal)).resolves.toEqual({ ...updatePreview, blank_toxin_cells: 3, ignored_columns: ['AFB2x'] })
  for (const invalid of [
    { blank_toxin_cells: -1 }, { blank_toxin_cells: 1.5 }, { blank_toxin_cells: '0' }, { blank_toxin_cells: null },
    { ignored_columns: null }, { ignored_columns: 'AFB1' }, { ignored_columns: [1] }, { ignored_columns: ['AFB1', 2] },
  ]) {
    for (const candidate of [{ ...preview, ...invalid }, { ...updatePreview, ...invalid }]) {
      fetch.mockResolvedValueOnce(Response.json(candidate))
      const mode = 'preview_token' in candidate ? 'create' : 'update'
      // oxlint-disable-next-line eslint/no-await-in-loop -- Stub responses apply in order.
      await expect(previewImport(mode, file, 'token', signal)).rejects.toThrow('Invalid import preview')
    }
  }
  const { blank_toxin_cells: _blank, ignored_columns: _ignored, ...missingBoth } = preview
  for (const candidate of [missingBoth, { ...missingBoth, blank_toxin_cells: 0 }, { ...missingBoth, ignored_columns: [] }]) {
    fetch.mockResolvedValueOnce(Response.json(candidate))
    // oxlint-disable-next-line eslint/no-await-in-loop -- Stub responses apply in order.
    await expect(previewImport('create', file, 'token', signal)).rejects.toThrow('Invalid import preview')
  }
  for (const invalid of [false, { ...result, created_count: -1 }, { ...result, unmatched_sample_ids: null }, ...['created_count', 'overwritten_count', 'updated_count', 'skipped_count']
    .map(key => Object.assign({}, result, { [key]: 1.5 }))]) {
    fetch.mockResolvedValueOnce(Response.json(invalid))
    // oxlint-disable-next-line eslint/no-await-in-loop -- Stub responses apply in order.
    await expect(commitImport({ mode: 'update', file }, 'token', signal)).rejects.toThrow('Invalid import commit')
  }
})

it('decodes template downloads, falls back to a safe filename and requests only selected columns for prefill', async () => {
  const fetch = vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(new Response('sample_id', { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="available.csv"' } }))
    .mockResolvedValueOnce(new Response('sample_id', { headers: { 'Content-Type': 'text/csv', 'Content-Disposition': 'attachment; filename="unsafe.xlsx"' } }))
    .mockResolvedValueOnce(Response.json({ columns: ['AFB1', 'screening_result'] }))
    .mockResolvedValueOnce(new Response('PK', { headers: { 'Content-Type': xlsx } }))
    .mockResolvedValueOnce(Response.json({ columns: null }))
    .mockResolvedValueOnce(new Response('<html>', { headers: { 'Content-Type': 'text/html' } }))
    .mockResolvedValueOnce(new Response(null))
    .mockResolvedValueOnce(new Response('columns', { headers: { 'Content-Type': 'text/csv', 'Content-Disposition': 'inline' } }))
    .mockResolvedValueOnce(new Response('columns', { headers: { 'Content-Type': 'text/csv', 'Content-Disposition': 'attachment; filename="filenamecsv"' } }))
  await expect(downloadTemplate('create', 'csv', 'token', signal)).resolves.toMatchObject({ filename: 'available.csv' })
  await expect(downloadTemplate('update', 'csv', 'token', signal)).resolves.toMatchObject({ filename: 'agriscan-update-template.csv' })
  await expect(listTemplateColumns('token', signal)).resolves.toEqual(['AFB1', 'screening_result'])
  await expect(downloadPrefilledTemplate(['001'], ['AFB1'], 'token', signal)).resolves.toMatchObject({ filename: 'agriscan-update-samples.xlsx' })
  expect(fetch.mock.calls[3]?.[1]).toMatchObject({ method: 'POST', body: '{"sample_ids":["001"],"columns":["AFB1"]}' })
  await expect(listTemplateColumns('token', signal)).rejects.toThrow('Invalid import template columns')
  await expect(downloadTemplate('update', 'xlsx', 'token', signal)).rejects.toThrow('Invalid import template response')
  await expect(downloadTemplate('update', 'csv', 'token', signal)).rejects.toThrow('Invalid import template response')
  await expect(downloadTemplate('update', 'csv', 'token', signal)).resolves.toMatchObject({ filename: 'agriscan-update-template.csv' })
  await expect(downloadTemplate('update', 'csv', 'token', signal)).resolves.toMatchObject({ filename: 'agriscan-update-template.csv' })
  const paths = fetch.mock.calls.map(([path]) => path)
  expect(paths.slice(0, 4)).toEqual([
    '/api/v1/import-templates?mode=create&format=csv',
    '/api/v1/import-templates?mode=update&format=csv',
    '/api/v1/import-templates?mode=update&format=columns',
    '/api/v1/import-templates',
  ])
  for (const [, init] of fetch.mock.calls) {
    expect(init?.headers).toMatchObject({ Authorization: 'Bearer token' })
    expect(init?.signal).toBe(signal)
  }
})
