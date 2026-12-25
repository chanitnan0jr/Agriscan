import { afterEach, describe, expect, it, vi } from 'vitest'
import fixture from './__fixtures__/spec.json'
import { getApiSpec, parseSpec, record, refName, twin } from './apiSpec'

afterEach(() => { vi.restoreAllMocks() })

describe('parseSpec', () => {
  it('reads tags, operations, shared parameters and code catalogs', () => {
    const spec = parseSpec(fixture)
    expect(spec?.tags.map(({ title }) => title)).toEqual([{ en: 'Samples', th: 'ตัวอย่าง' }, { en: 'Health', th: 'Health' }, { en: 'Empty', th: 'Empty' }])
    expect(spec?.operations.map(({ id, method, path, tag }) => [id, method, path, tag])).toEqual([
      ['createSample', 'POST', '/api/v1/samples', 'Samples'], ['getHealth', 'GET', '/health', 'Health'],
    ])
    const create = spec?.operations[0]
    expect(create?.actions).toEqual(['sample:create', 'sample:import_create'])
    expect(create?.rateLimit).toEqual({ perSecond: 2, burst: 5, bucket: 'import' })
    expect(create?.parameters.map(({ name, place, required }) => [name, place, required])).toEqual([['page', 'query', true], ['dry', 'query', false]])
    expect(create?.responses.map(({ status, errorCodes }) => [status, errorCodes])).toEqual([['201', []], ['422', ['SAMPLE_INVALID', 'UNDOCUMENTED']]])
    expect(spec?.operations[1]).toMatchObject({ rateLimit: null, body: null, parameters: [], actions: [] })
    expect(spec?.errorCodes).toEqual([{ code: 'SAMPLE_INVALID', description: { en: 'A field is invalid.', th: 'ข้อมูลบางช่องไม่ถูกต้อง' } }])
    expect(spec?.rowErrorCodes).toEqual([])
  })

  it('tolerates missing optional parts', () => {
    const spec = parseSpec({ openapi: '3.1.0', tags: [null], paths: { '/x': { get: { operationId: 'x', 'x-rate-limit': {} } } } })
    expect(spec?.operations[0]).toMatchObject({ tag: '', access: '', summary: { en: '', th: '' }, responses: [], rateLimit: { perSecond: 0, burst: 0, bucket: '' } })
    expect(spec?.tags).toEqual([{ name: '', title: { en: '', th: '' }, description: { en: '', th: '' } }])
    expect(spec?.schemas).toEqual({})
  })

  it.each([null, [], {}, { openapi: '2.0', paths: {}, tags: [] }, { openapi: '3.1.0', tags: [] }, { openapi: '3.1.0', paths: {} }])('rejects %j', (value) => {
    expect(parseSpec(value)).toBeNull()
  })
})

it('reads only local references of the asked kind', () => {
  expect(refName({ $ref: '#/components/schemas/User' }, 'schemas')).toBe('User')
  expect(refName({ $ref: '#/components/parameters/page' }, 'schemas')).toBe('')
  expect(refName({ $ref: 'https://example.invalid/x' }, 'parameters')).toBe('')
  expect(refName(null, 'schemas')).toBe('')
  expect(record([1])).toEqual({})
  expect(twin({ summary: 'A' }, 'summary')).toEqual({ en: 'A', th: 'A' })
})

it('asks for the document with the access token', async () => {
  const request = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(fixture))
  const spec = await getApiSpec('token-1', new AbortController().signal)
  expect(spec.operations).toHaveLength(2)
  expect(request).toHaveBeenCalledWith('/api/v1/openapi.json', expect.objectContaining({ headers: { Authorization: 'Bearer token-1' } }))
  request.mockResolvedValue(Response.json({}))
  await expect(getApiSpec('token-1', new AbortController().signal)).rejects.toThrow('Invalid OpenAPI document')
})

it('gives up after 15 seconds, and when the caller does', async () => {
  const timeout = new AbortController()
  const after = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(timeout.signal)
  const request = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json(fixture))
  const caller = new AbortController()
  await getApiSpec('token-1', caller.signal)
  await getApiSpec('token-1', new AbortController().signal)
  expect(after).toHaveBeenCalledWith(15_000)
  const [first, second] = request.mock.calls.map(([, init]) => init?.signal)
  caller.abort()
  expect(first?.aborted).toBe(true)
  expect(second?.aborted).toBe(false)
  timeout.abort()
  expect(second?.aborted).toBe(true)
})
