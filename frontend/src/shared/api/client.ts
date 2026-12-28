export const DEFAULT_TIMEOUT_MS = 15_000

/** One entry of the RFC 9457 `errors[]` extension (422 SAMPLE_INVALID). */
export type FieldError = { readonly field: string; readonly code: string; readonly message: string }

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly detail: string
  readonly requestId: string | null
  readonly fieldErrors: readonly FieldError[]
  readonly missingColumns: readonly string[]

  constructor(status: number, code: string, detail: string, requestId: string | null = null, fieldErrors: readonly FieldError[] = [], missingColumns: readonly string[] = []) {
    super(detail || code)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.detail = detail
    this.requestId = requestId
    this.fieldErrors = fieldErrors
    this.missingColumns = missingColumns
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

export function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

export function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string'
}

export function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
}

export function isPositiveInt(value: string): boolean {
  return /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value))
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

const passwordChangeListeners = new Set<() => void>()

/** Called once for every 403 PASSWORD_CHANGE_REQUIRED, whichever request caused it. Returns the unsubscribe function. */
export function onPasswordChangeRequired(listener: () => void): () => void {
  passwordChangeListeners.add(listener)
  return () => {
    passwordChangeListeners.delete(listener)
  }
}

function parseProblem(body: unknown, status: number, headerRequestId: string | null): ApiError {
  const problem = readProblem(body, status, headerRequestId)
  if (status === 403 && problem.code === 'PASSWORD_CHANGE_REQUIRED') {
    for (const listener of passwordChangeListeners) listener()
  }
  return problem
}

function readProblem(body: unknown, status: number, headerRequestId: string | null): ApiError {
  const fallbackId = nonEmptyString(headerRequestId)
  if (isRecord(body)) {
    const code = nonEmptyString(body['code']) ?? `HTTP_${status}`
    const detail = nonEmptyString(body['detail']) ?? code
    const requestId = nonEmptyString(body['request_id']) ?? fallbackId
    const missing = body['missing_columns']
    return new ApiError(status, code, detail, requestId, parseFieldErrors(body['errors']), isStringList(missing) ? missing : [])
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

/** Answers with the token to send in place of `token`, or null when `token` is still good. */
type TokenRenewal = (token: string) => Promise<string> | null

let renewToken: TokenRenewal | null = null

/** Every request that carries a token asks `renewal` before it is sent. Returns the unsubscribe function. */
export function onTokenUse(renewal: TokenRenewal): () => void {
  renewToken = renewal
  return () => {
    if (renewToken === renewal) renewToken = null
  }
}

async function send(path: string, options: RequestOptions): Promise<Response> {
  const renewed = options.accessToken ? renewToken?.(options.accessToken) : null
  return fetch(path, buildRequestInit(renewed ? { ...options, accessToken: await renewed } : options))
}

export async function apiRequest(path: string, options: RequestOptions = {}): Promise<unknown> {
  const response = await send(path, options)
  if (response.status === 204) {
    return null
  }

  // Outside the try: an answer that stops half way is a failed request, not an empty one.
  const text = await response.text()
  let parsed: unknown = null
  try {
    parsed = JSON.parse(text)
  } catch {
    // Non-JSON or empty bodies remain null.
  }
  if (!response.ok) {
    throw parseProblem(parsed, response.status, response.headers.get('X-Request-ID'))
  }
  return parsed
}

export async function apiDownload(path: string, options: RequestOptions): Promise<Response> {
  const response = await send(path, options)
  if (response.ok) return response
  const body: unknown = await response.json().catch(() => null)
  throw parseProblem(body, response.status, response.headers.get('X-Request-ID'))
}

/** What a failed request means for the person using the page; `invalid` carries the server's field errors (422). */
export type RequestFailure =
  | { readonly kind: 'invalid'; readonly errors: readonly FieldError[] }
  | { readonly kind: 'expired' | 'denied' | 'missing' | 'rate' | 'failed' }

export function classifyFailure(error: unknown): RequestFailure {
  if (!(error instanceof ApiError)) return { kind: 'failed' }
  if (error.status === 422 && error.fieldErrors.length > 0) return { kind: 'invalid', errors: error.fieldErrors }
  switch (error.status) {
    case 401: return { kind: 'expired' }
    case 403: return { kind: 'denied' }
    case 404: return { kind: 'missing' }
    case 429: return { kind: 'rate' }
    default: return { kind: 'failed' }
  }
}

/** The session ended or the right was taken back: what was loaded before must leave the screen. */
export function isAccessRejected(error: unknown): boolean {
  const { kind } = classifyFailure(error)
  return kind === 'expired' || kind === 'denied'
}
