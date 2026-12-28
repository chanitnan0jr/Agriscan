import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, apiDownload, apiRequest, isAccessRejected, isCount, isNullableString, isPositiveInt, isStringList, onTokenUse } from './client'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('ApiError', () => {
  it('uses detail as message, defaults requestId to null, and falls back to code when detail is empty', () => {
    const withDetail = new ApiError(401, 'INVALID_CREDENTIALS', 'bad password', 'req-1')
    expect(withDetail.name).toBe('ApiError')
    expect(withDetail.status).toBe(401)
    expect(withDetail.code).toBe('INVALID_CREDENTIALS')
    expect(withDetail.detail).toBe('bad password')
    expect(withDetail.requestId).toBe('req-1')
    expect(withDetail.message).toBe('bad password')

    const codeOnly = new ApiError(500, 'INTERNAL_ERROR', '')
    expect(codeOnly.message).toBe('INTERNAL_ERROR')
    expect(codeOnly.requestId).toBeNull()
    expect(codeOnly.fieldErrors).toEqual([])
    expect(codeOnly.missingColumns).toEqual([])
  })
})

describe('shared guards', () => {
  it('validates counts, nullable strings, string lists, and positive integer text', () => {
    expect([0, 42, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, '1', null].map(isCount)).toEqual([true, true, false, false, false, false, false])
    expect([null, '', 'abc', 1, undefined].map(isNullableString)).toEqual([true, true, true, false, false])
    expect([[], ['a', 'b'], ['a', 1], 'a', null].map(isStringList)).toEqual([true, true, false, false, false])
    expect(['1', '42', '0', '01', '-1', '1.2', '99999999999999999999', ''].map(isPositiveInt)).toEqual([true, true, false, false, false, false, false, false])
  })
})

describe('field errors', () => {
  it('keeps well-formed errors[] entries from a 422 problem and ignores malformed ones', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({
      code: 'SAMPLE_INVALID', detail: 'invalid', errors: [
        { field: 'region', code: 'MISSING_REQUIRED_FIELD', message: 'region is required' },
        { field: 'mycotoxin_results.AFB1', code: 'INVALID_TOXIN_VALUE' },
        { field: 3, code: 'X' }, 'text', null,
      ],
    }, { status: 422 }))
    const error = await apiRequest('/api/v1/samples').catch((reason: unknown) => reason)
    if (!(error instanceof ApiError)) throw new Error('expected ApiError')
    expect(error.fieldErrors).toEqual([
      { field: 'region', code: 'MISSING_REQUIRED_FIELD', message: 'region is required' },
      { field: 'mycotoxin_results.AFB1', code: 'INVALID_TOXIN_VALUE', message: 'INVALID_TOXIN_VALUE' },
    ])
  })

  it('treats a non-array errors member as no field errors', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ code: 'SAMPLE_INVALID', errors: 'nope' }, { status: 422 }))
    const error = await apiRequest('/api/v1/samples').catch((reason: unknown) => reason)
    if (!(error instanceof ApiError)) throw new Error('expected ApiError')
    expect(error.fieldErrors).toEqual([])
  })

  it('keeps missing_columns from a file-format problem and ignores a malformed list', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({
      code: 'INVALID_FILE_FORMAT', detail: 'missing province', missing_columns: ['province'],
    }, { status: 422 }))
    const error = await apiRequest('/api/v1/imports/preview').catch((reason: unknown) => reason)
    if (!(error instanceof ApiError)) throw new Error('expected ApiError')
    expect(error.missingColumns).toEqual(['province'])

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({
      code: 'INVALID_FILE_FORMAT', detail: 'bad', missing_columns: ['province', 1],
    }, { status: 422 }))
    const bad = await apiRequest('/api/v1/imports/preview').catch((reason: unknown) => reason)
    if (!(bad instanceof ApiError)) throw new Error('expected ApiError')
    expect(bad.missingColumns).toEqual([])
  })
})

describe('apiRequest', () => {
  it('sends GET with default credentials, omits body property, and returns parsed JSON', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), { status: 200 }),
    )

    const result = await apiRequest('/api/v1/health')
    expect(result).toEqual({ ok: true })
    expect(fetchMock).toHaveBeenCalledTimes(1)

    const [url, init] = fetchMock.mock.calls[0] ?? []
    expect(url).toBe('/api/v1/health')
    expect(init?.method).toBe('GET')
    expect(init?.credentials).toBe('same-origin')
    expect(init?.headers).toEqual({})
    expect(init && 'body' in init).toBe(false)
    expect(init?.signal).toBeInstanceOf(AbortSignal)
  })

  it('sends JSON body, Authorization bearer header, and external signal when provided', async () => {
    const controller = new AbortController()
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ saved: 1 }), { status: 200 }),
    )

    const result = await apiRequest('/api/v1/auth/login', {
      method: 'POST',
      body: { email: 'a@b.com' },
      accessToken: 'tok-123',
      signal: controller.signal,
    })

    expect(result).toEqual({ saved: 1 })
    const [, init] = fetchMock.mock.calls[0] ?? []
    expect(init?.method).toBe('POST')
    expect(init?.headers).toEqual({
      Authorization: 'Bearer tok-123',
      'Content-Type': 'application/json',
    })
    expect(init?.body).toBe('{"email":"a@b.com"}')
    expect(init?.signal).toBe(controller.signal)
  })

  it('short-circuits 204 No Content without reading response body and returns null for empty 200 bodies', async () => {
    const noContentRes = new Response(null, { status: 204 })
    const textSpy = vi.spyOn(noContentRes, 'text')
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(noContentRes)
      .mockResolvedValueOnce(new Response('', { status: 200 }))

    expect(await apiRequest('/api/v1/auth/logout', { method: 'POST' })).toBeNull()
    expect(textSpy).not.toHaveBeenCalled()
    expect(await apiRequest('/api/v1/empty')).toBeNull()
  })

  it('returns null when 200 response contains invalid JSON', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('not-json', { status: 200 }))
    expect(await apiRequest('/api/v1/plain')).toBeNull()
  })

  it('throws ApiError with JSON request_id taking precedence over X-Request-ID header', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          code: 'INVALID_CREDENTIALS',
          detail: 'invalid email or password',
          request_id: 'body-req-42',
        }),
        { status: 401, headers: { 'X-Request-ID': 'header-req-99' } },
      ),
    )

    await expect(apiRequest('/api/v1/auth/login', { method: 'POST' })).rejects.toMatchObject({
      name: 'ApiError',
      status: 401,
      code: 'INVALID_CREDENTIALS',
      detail: 'invalid email or password',
      requestId: 'body-req-42',
    })
  })

  it('falls back to HTTP status and X-Request-ID header when problem fields are empty, non-string, or non-object', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: '', detail: '', request_id: '' }), {
          status: 503,
          headers: { 'X-Request-ID': 'hdr-503' },
        }),
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: 123, detail: 456, request_id: 789 }), { status: 400 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: 'RATE_LIMIT_EXCEEDED' }), { status: 429 }))
      .mockResolvedValueOnce(
        new Response('upstream gateway error', {
          status: 502,
          headers: { 'X-Request-ID': 'hdr-502' },
        }),
      )

    await expect(apiRequest('/a')).rejects.toMatchObject({
      status: 503,
      code: 'HTTP_503',
      detail: 'HTTP_503',
      requestId: 'hdr-503',
    })
    await expect(apiRequest('/b')).rejects.toMatchObject({
      status: 400,
      code: 'HTTP_400',
      detail: 'HTTP_400',
      requestId: null,
    })
    await expect(apiRequest('/c')).rejects.toMatchObject({
      status: 429,
      code: 'RATE_LIMIT_EXCEEDED',
      detail: 'RATE_LIMIT_EXCEEDED',
      requestId: null,
    })
    await expect(apiRequest('/d')).rejects.toMatchObject({
      status: 502,
      code: 'HTTP_502',
      detail: 'HTTP 502',
      requestId: 'hdr-502',
    })
  })

  it('fails when the body of an answer stops half way', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(new ReadableStream({ start: (body) => body.error(new TypeError('cut off')) })))
    await expect(apiRequest('/a')).rejects.toThrow('cut off')
  })

  it('propagates network errors when fetch rejects', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('network down'))
    await expect(apiRequest('/api/v1/auth/refresh', { method: 'POST' })).rejects.toThrow('network down')
  })
})

it('returns successful binary responses and normalizes download errors', async () => {
  const fetchMock = vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(new Response('content', { headers: { 'Content-Type': 'text/csv' } }))
    .mockResolvedValueOnce(Response.json({ code: 'SCOPE_FORBIDDEN' }, { status: 403 }))
    .mockResolvedValueOnce(new Response('unavailable', { status: 503 }))
  const { apiDownload } = await import('./client')
  const options = { accessToken: 'download-token' }
  expect(await (await apiDownload('/export', options)).text()).toBe('content')
  await expect(apiDownload('/export', options)).rejects.toMatchObject({ code: 'SCOPE_FORBIDDEN', status: 403 })
  await expect(apiDownload('/export', options)).rejects.toMatchObject({ code: 'HTTP_503', status: 503 })
  expect(fetchMock).toHaveBeenCalledWith('/export', expect.objectContaining({ headers: { Authorization: 'Bearer download-token' } }))
})

it('tells listeners about every 403 PASSWORD_CHANGE_REQUIRED until they unsubscribe', async () => {
  const { apiRequest: request, apiDownload, onPasswordChangeRequired } = await import('./client')
  const listener = vi.fn()
  const unsubscribe = onPasswordChangeRequired(listener)
  const answer = (code: string, status: number) => vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ code }, { status }))
  answer('PASSWORD_CHANGE_REQUIRED', 403)
  await expect(request('/a')).rejects.toMatchObject({ code: 'PASSWORD_CHANGE_REQUIRED' })
  await expect(apiDownload('/b', {})).rejects.toMatchObject({ status: 403 })
  expect(listener).toHaveBeenCalledTimes(2)
  answer('SCOPE_FORBIDDEN', 403)
  await expect(request('/c')).rejects.toBeDefined()
  answer('PASSWORD_CHANGE_REQUIRED', 401)
  await expect(request('/d')).rejects.toBeDefined()
  expect(listener).toHaveBeenCalledTimes(2)
  unsubscribe()
  answer('PASSWORD_CHANGE_REQUIRED', 403)
  await expect(request('/e')).rejects.toBeDefined()
  expect(listener).toHaveBeenCalledTimes(2)
  vi.restoreAllMocks()
})

it('classifies failures by what the person can do about them', async () => {
  const { ApiError, classifyFailure } = await import('./client')
  const errors = [{ field: 'name', code: 'X', message: 'bad' }]
  expect(classifyFailure(new ApiError(422, 'USER_INVALID', '', null, errors))).toEqual({ kind: 'invalid', errors })
  expect(classifyFailure(new ApiError(422, 'USER_INVALID', ''))).toEqual({ kind: 'failed' })
  expect(classifyFailure(new ApiError(400, 'X', '', null, errors))).toEqual({ kind: 'failed' })
  expect([401, 403, 404, 429, 500].map((status) => classifyFailure(new ApiError(status, 'X', '')).kind))
    .toEqual(['expired', 'denied', 'missing', 'rate', 'failed'])
  expect(classifyFailure(new TypeError('offline'))).toEqual({ kind: 'failed' })
})

describe('onTokenUse', () => {
  const sentTokens = (request: { mock: { calls: unknown[][] } }) =>
    request.mock.calls.map(([, init]) => (init as RequestInit & { headers: Record<string, string> }).headers['Authorization'])

  it('sends the replacement the listener answers with, for requests and downloads, until unsubscribed', async () => {
    const request = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({}))
    const renewal = vi.fn((token: string) => (token === 'old' ? Promise.resolve('new') : null))
    const unsubscribe = onTokenUse(renewal)

    await apiRequest('/api/v1/samples', { accessToken: 'old' })
    await apiDownload('/api/v1/samples/export', { accessToken: 'old' })
    await apiRequest('/api/v1/samples', { accessToken: 'good' })
    await apiRequest('/api/v1/auth/logout', { method: 'POST' })
    unsubscribe()
    await apiRequest('/api/v1/samples', { accessToken: 'old' })

    expect(sentTokens(request)).toEqual(['Bearer new', 'Bearer new', 'Bearer good', undefined, 'Bearer old'])
    expect(renewal.mock.calls).toEqual([['old'], ['old'], ['good']])
  })

  it('keeps a newer listener when an older one unsubscribes late', async () => {
    const request = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({}))
    const first = onTokenUse(() => Promise.resolve('first'))
    const second = onTokenUse(() => Promise.resolve('second'))
    first()
    await apiRequest('/api/v1/samples', { accessToken: 'old' })
    expect(sentTokens(request)).toEqual(['Bearer second'])
    second()
  })
})

describe('isAccessRejected', () => {
  it.each([401, 403])('says HTTP %i takes the access away', (status) => {
    expect(isAccessRejected(new ApiError(status, 'X', ''))).toBe(true)
  })

  it.each([new ApiError(404, 'X', ''), new ApiError(429, 'X', ''), new ApiError(503, 'X', ''), new Error('offline'), null])('leaves the access for %s', (error) => {
    expect(isAccessRejected(error)).toBe(false)
  })
})
