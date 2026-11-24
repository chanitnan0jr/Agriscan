export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly detail: string

  constructor(status: number, code: string, detail: string) {
    super(detail || code)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.detail = detail
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function parseProblem(body: unknown, status: number): ApiError {
  if (isRecord(body)) {
    const code = typeof body['code'] === 'string' && body['code'].length > 0 ? body['code'] : `HTTP_${status}`
    const detail = typeof body['detail'] === 'string' && body['detail'].length > 0 ? body['detail'] : code
    return new ApiError(status, code, detail)
  }
  return new ApiError(status, `HTTP_${status}`, `HTTP ${status}`)
}

export type RequestOptions = {
  readonly method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  readonly body?: unknown
  readonly accessToken?: string
  readonly signal?: AbortSignal
}

export async function apiRequest(path: string, options: RequestOptions = {}): Promise<unknown> {
  const headers: Record<string, string> = {}
  if (options.accessToken) {
    headers['Authorization'] = `Bearer ${options.accessToken}`
  }

  let bodyPayload: string | undefined
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json'
    bodyPayload = JSON.stringify(options.body)
  }

  const init: RequestInit = {
    method: options.method ?? 'GET',
    credentials: 'same-origin',
    headers,
    signal: options.signal ?? AbortSignal.timeout(15_000),
  }
  if (bodyPayload !== undefined) {
    init.body = bodyPayload
  }

  const response = await fetch(path, init)
  if (response.status === 204) {
    return null
  }

  let parsed: unknown = null
  const text = await response.text()
  try {
    parsed = JSON.parse(text)
  } catch {
    // Non-JSON or empty bodies remain null.
  }

  if (!response.ok) {
    throw parseProblem(parsed, response.status)
  }

  return parsed
}

