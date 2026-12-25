import { apiRequest, isRecord } from '../../shared/api/client'
import type { Locale } from '../../shared/i18n/locale'

/** The OpenAPI document of GET /api/v1/openapi.json, read into what the viewer draws. */
export type ApiText = Readonly<Record<Locale, string>>
export type ApiRecord = Readonly<Record<string, unknown>>

type ApiTag = { readonly name: string; readonly title: ApiText; readonly description: ApiText }
export type ApiParameter = { readonly name: string; readonly place: string; readonly required: boolean; readonly description: ApiText; readonly schema: unknown }
export type ApiContent = { readonly type: string; readonly schema: unknown; readonly example: unknown }
type ApiBody = { readonly description: ApiText; readonly content: readonly ApiContent[] }
export type ApiResponse = ApiBody & { readonly status: string; readonly errorCodes: readonly string[] }
type ApiRateLimit = { readonly perSecond: number; readonly burst: number; readonly bucket: string }

export type ApiOperation = {
  readonly id: string
  readonly method: string
  readonly path: string
  readonly tag: string
  readonly summary: ApiText
  readonly description: ApiText
  readonly access: string
  readonly actions: readonly string[]
  readonly rateLimit: ApiRateLimit | null
  readonly parameters: readonly ApiParameter[]
  readonly body: ApiBody | null
  readonly responses: readonly ApiResponse[]
}

export type ApiCode = { readonly code: string; readonly description: ApiText }

export type ApiSpec = {
  readonly tags: readonly ApiTag[]
  readonly operations: readonly ApiOperation[]
  readonly schemas: ApiRecord
  readonly errorCodes: readonly ApiCode[]
  readonly fieldErrorCodes: readonly ApiCode[]
  readonly rowErrorCodes: readonly ApiCode[]
}

const methods = ['get', 'post', 'put', 'patch', 'delete'] as const

export function record(value: unknown): ApiRecord {
  return isRecord(value) && !Array.isArray(value) ? value : {}
}

const list = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : [])
const string = (value: unknown): string => (typeof value === 'string' ? value : '')
const number = (value: unknown): number => (typeof value === 'number' ? value : 0)
const strings = (value: unknown): string[] => list(value).filter((item) => typeof item === 'string')

/** `description` with its Thai twin `x-description-th`; a missing Thai text falls back to English. */
export function twin(source: ApiRecord, key: 'description' | 'summary'): ApiText {
  const en = string(source[key])
  return { en, th: string(source[`x-${key}-th`]) || en }
}

/** The component a local `$ref` names, such as `#/components/schemas/Problem`; empty for anything else. */
export function refName(value: unknown, kind: 'schemas' | 'parameters'): string {
  const ref = string(record(value)['$ref'])
  const prefix = `#/components/${kind}/`
  return ref.startsWith(prefix) ? ref.slice(prefix.length) : ''
}

function parameter(value: unknown, shared: ApiRecord): ApiParameter[] {
  const name = refName(value, 'parameters')
  const source = record(name ? shared[name] : value)
  if (!string(source['name'])) return []
  return [{ name: string(source['name']), place: string(source['in']), required: source['required'] === true, description: twin(source, 'description'), schema: source['schema'] }]
}

function body(source: ApiRecord): ApiBody {
  const content = Object.entries(record(source['content'])).map(([type, media]) => ({ type, schema: record(media)['schema'], example: record(media)['example'] }))
  return { description: twin(source, 'description'), content }
}

function rateLimit(value: unknown): ApiRateLimit | null {
  if (!isRecord(value)) return null
  return { perSecond: number(value['requests_per_second']), burst: number(value['burst']), bucket: string(value['bucket']) }
}

function operation(path: string, method: string, source: ApiRecord, shared: ApiRecord): ApiOperation {
  const responses = Object.entries(record(source['responses'])).map(([status, value]) => {
    const { description, content } = body(record(value))
    return { status, description, content, errorCodes: strings(record(value)['x-error-codes']) }
  })
  return {
    id: string(source['operationId']),
    method: method.toUpperCase(),
    path,
    tag: strings(source['tags'])[0] ?? '',
    summary: twin(source, 'summary'),
    description: twin(source, 'description'),
    access: string(source['x-access']),
    actions: strings(source['x-rbac-actions']),
    rateLimit: rateLimit(source['x-rate-limit']),
    parameters: list(source['parameters']).flatMap((value) => parameter(value, shared)),
    body: isRecord(source['requestBody']) ? body(source['requestBody']) : null,
    responses,
  }
}

function codes(value: unknown): ApiCode[] {
  return Object.entries(record(value)).map(([code, item]) => ({ code, description: twin(record(item), 'description') }))
}

/** Null when the value is not an OpenAPI document with operations to show. */
export function parseSpec(value: unknown): ApiSpec | null {
  const root = record(value)
  if (!string(root['openapi']).startsWith('3.') || !isRecord(root['paths']) || !Array.isArray(root['tags'])) return null
  const components = record(root['components'])
  const shared = record(components['parameters'])
  const operations = Object.entries(root['paths']).flatMap(([path, item]) => (
    methods.flatMap((method) => {
      const source = record(item)[method]
      return isRecord(source) && string(source['operationId']) ? [operation(path, method, source, shared)] : []
    })
  ))
  const tags = root['tags'].map((item) => {
    const tag = record(item)
    const name = string(tag['name'])
    return { name, title: { en: name, th: string(tag['x-summary-th']) || name }, description: twin(tag, 'description') }
  })
  return {
    tags,
    operations,
    schemas: record(components['schemas']),
    errorCodes: codes(root['x-error-codes']),
    fieldErrorCodes: codes(root['x-field-error-codes']),
    rowErrorCodes: codes(root['x-row-error-codes']),
  }
}

const requestTimeout = 15_000

export async function getApiSpec(token: string, signal: AbortSignal): Promise<ApiSpec> {
  const spec = parseSpec(await apiRequest('/api/v1/openapi.json', {
    accessToken: token, signal: AbortSignal.any([signal, AbortSignal.timeout(requestTimeout)]),
  }))
  if (!spec) throw new Error('Invalid OpenAPI document')
  return spec
}
