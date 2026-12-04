import { apiDownload, apiRequest, isRecord } from '../../shared/api/client'

export type ImportMode = 'create' | 'update'
export type DuplicatePolicy = 'skip' | 'overwrite'
type TemplateFormat = 'csv' | 'xlsx'

export type FailedRow = {
  row_number: number
  sample_id: string
  code: string
  import_error: string
  raw_row: Record<string, string>
}

type Diagnostics = { unmatched_sample_ids: string[]; failed_rows: FailedRow[] }
export type ImportPreview = Diagnostics & {
  total_rows: number
  valid_rows: number
  duplicate_sample_ids: string[]
  preview_token?: string
}
export type ImportResult = Diagnostics & {
  created_count: number
  overwritten_count: number
  updated_count: number
  skipped_count: number
}

type ImportCommit =
  | { mode: 'update'; file: File }
  | { mode: 'create'; file: File; token: string; ids: string[]; policy: DuplicatePolicy }

const templatePath = '/api/v1/import-templates'
const importsPath = '/api/v1/imports'
export const maxImportBytes = 20 * 1024 * 1024
export const importTimeout = 90_000

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === 'string')
}

function isFailure(value: unknown): value is FailedRow {
  if (!isRecord(value)) return false
  const { row_number, sample_id, code, import_error, raw_row } = value
  return isCount(row_number) && row_number > 0 && typeof sample_id === 'string'
    && typeof code === 'string' && typeof import_error === 'string' && isRecord(raw_row)
    && !Array.isArray(raw_row) && Object.values(raw_row).every(cell => typeof cell === 'string')
}

function isDiagnostics(value: unknown): value is Diagnostics & Record<string, unknown> {
  if (!isRecord(value)) return false
  return isStringArray(value['unmatched_sample_ids'])
    && Array.isArray(value['failed_rows']) && value['failed_rows'].every(isFailure)
}

function isPreview(value: unknown, mode: ImportMode): value is ImportPreview {
  if (!isDiagnostics(value)) return false
  const { total_rows, valid_rows, preview_token, duplicate_sample_ids } = value
  return isCount(total_rows) && isCount(valid_rows) && valid_rows <= total_rows
    && isStringArray(duplicate_sample_ids)
    && (mode === 'create'
      ? typeof preview_token === 'string' && preview_token.length > 0
      : preview_token === undefined)
}

function isResult(value: unknown): value is ImportResult {
  if (!isDiagnostics(value)) return false
  return isCount(value['created_count']) && isCount(value['overwritten_count'])
    && isCount(value['updated_count']) && isCount(value['skipped_count'])
}

function importForm(mode: ImportMode, file: File) {
  const body = new FormData()
  body.set('mode', mode)
  body.set('file', file)
  return body
}

export async function previewImport(mode: ImportMode, file: File, accessToken: string, signal: AbortSignal) {
  const body = importForm(mode, file)
  const response = await apiRequest(importsPath + '/preview', { method: 'POST', accessToken, signal, body })
  if (!isPreview(response, mode)) throw new Error('Invalid import preview response')
  return response
}

export async function commitImport(input: ImportCommit, accessToken: string, signal: AbortSignal) {
  const body = importForm(input.mode, input.file)
  if (input.mode === 'create') {
    body.set('preview_token', input.token)
    body.set('confirmed_duplicate_ids', JSON.stringify(input.ids))
    body.set('duplicate_policy', input.policy)
  }
  const response = await apiRequest(importsPath, { method: 'POST', accessToken, signal, body })
  if (!isResult(response)) throw new Error('Invalid import commit response')
  return response
}

const contentTypes = {
  csv: 'text/csv',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
} as const

async function readTemplate(response: Response, format: TemplateFormat, fallback: string) {
  const contentType = response.headers.get('Content-Type')?.split(';', 1)[0]
  if (contentType !== contentTypes[format]) throw new Error('Invalid import template response')
  const name = response.headers.get('Content-Disposition')?.match(/filename="([\w.-]+)"/i)?.[1]
  return { blob: await response.blob(), filename: name?.endsWith('.' + format) ? name : fallback }
}

export async function downloadTemplate(mode: ImportMode, format: TemplateFormat, accessToken: string, signal: AbortSignal) {
  const query = new URLSearchParams({ mode, format })
  const response = await apiDownload(templatePath + '?' + query, { accessToken, signal })
  return readTemplate(response, format, 'agriscan-' + mode + '-template.' + format)
}

export async function listTemplateColumns(accessToken: string, signal: AbortSignal): Promise<string[]> {
  const result = await apiRequest(templatePath + '?mode=update&format=columns', { accessToken, signal })
  if (isRecord(result) && isStringArray(result['columns'])) return result['columns']
  throw new Error('Invalid import template columns')
}

export async function downloadPrefilledTemplate(sample_ids: string[], columns: string[], accessToken: string, signal: AbortSignal) {
  const response = await apiDownload(templatePath, { method: 'POST', body: { sample_ids, columns }, accessToken, signal })
  return readTemplate(response, 'xlsx', 'agriscan-update-samples.xlsx')
}
