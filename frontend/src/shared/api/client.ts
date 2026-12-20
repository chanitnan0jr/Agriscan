const DEFAULT_TIMEOUT_MS = 15_000

/** One entry of the RFC 9457 `errors[]` extension (422 SAMPLE_INVALID). */
export type FieldError = { readonly field: string; readonly code: string; readonly message: string }

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly detail: string
  readonly requestId: string | null
  readonly fieldErrors: readonly FieldError[]

  constructor(status: number, code: string, detail: string, requestId: string | null = null, fieldErrors: readonly FieldError[] = []) {
    super(detail || code)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.detail = detail
    this.requestId = requestId
    this.fieldErrors = fieldErrors
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function nonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

function parseFieldErrors(value: unknown): FieldError[] {
  if (!Array.isArray(value)) return []
  const errors: FieldError[] = []
  for (const item of value) {
    if (isRecord(item) && typeof item['field'] === 'string' && typeof item['code'] === 'string') {
      errors.push({ field: item['field'], code: item['code'], message: typeof item['message'] === 'string' ? item['message'] : item['code'] })
    }
  }
  return errors
}

function parseProblem(body: unknown, status: number, headerRequestId: string | null): ApiError {
  const fallbackId = nonEmptyString(headerRequestId)
  if (isRecord(body)) {
    const code = nonEmptyString(body['code']) ?? `HTTP_${status}`
    const detail = nonEmptyString(body['detail']) ?? code
    const requestId = nonEmptyString(body['request_id']) ?? fallbackId
    return new ApiError(status, code, detail, requestId, parseFieldErrors(body['errors']))
  }
  return new ApiError(status, `HTTP_${status}`, `HTTP ${status}`, fallbackId)
}

function buildRequestInit(options: RequestOptions): RequestInit {
  const headers: Record<string, string> = {}
  if (options.accessToken) {
    headers['Authorization'] = `Bearer ${options.accessToken}`
  }

  const init: RequestInit = {
    method: options.method ?? 'GET',
    credentials: 'same-origin',
    headers,
    signal: options.signal ?? AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
  }
  if (options.body instanceof FormData) {
    init.body = options.body
  } else if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json'
    init.body = JSON.stringify(options.body)
  }
  return init
}

type RequestOptions = {
  readonly method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  readonly body?: unknown
  readonly accessToken?: string
  readonly signal?: AbortSignal
}

export async function apiRequest(path: string, options: RequestOptions = {}): Promise<unknown> {
  const response = await fetch(path, buildRequestInit(options))
  if (response.status === 204) {
    return null
  }

  let parsed: unknown = null
  try {
    parsed = JSON.parse(await response.text())
  } catch {
    // Non-JSON or empty bodies remain null.
  }
  if (!response.ok) {
    throw parseProblem(parsed, response.status, response.headers.get('X-Request-ID'))
  }
  return parsed
}

export async function apiDownload(path: string, options: RequestOptions): Promise<Response> {
  const response = await fetch(path, buildRequestInit(options))
  if (response.ok) return response
  const body: unknown = await response.json().catch(() => null)
  throw parseProblem(body, response.status, response.headers.get('X-Request-ID'))
}
