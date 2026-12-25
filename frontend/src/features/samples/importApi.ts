import { apiDownload, apiRequest, isRecord } from '../../shared/api/client'
import { readSampleDownload, type SampleFileFormat } from './samplesApi'

export type ImportMode = 'create' | 'update'
export type DuplicatePolicy = 'skip' | 'overwrite'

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
  blank_toxin_cells: number
  ignored_columns: string[]
  preview_token?: string
}
export type ImportJobStatus = 'queued' | 'processing' | 'completed' | 'failed'
/** One uploaded file and how its import went. The counts grow while it runs. */
export type ImportJob = {
  id: number
  /** `null` once the account is gone. */
  user_name: string | null
  filename: string
  mode: ImportMode
  status: ImportJobStatus
  /** Why a failed import stopped. */
  error_code: string | null
  total_rows: number
  processed_rows: number
  created_count: number
  overwritten_count: number
  updated_count: number
  skipped_count: number
  unmatched_count: number
  failed_count: number
  created_at: string
}
/** The lists stay empty until the job has ended. */
export type ImportJobDetail = ImportJob & Diagnostics
export type ImportJobPage = { items: ImportJob[]; next_before: number | null }

type ImportCommit =
  | { mode: 'update'; file: File }
  | { mode: 'create'; file: File; token: string; ids: string[]; policy: DuplicatePolicy }

const templatePath = '/api/v1/import-templates'
const importsPath = '/api/v1/imports'

export const importTimeout = 90_000
const historyPageSize = '10'
/** Query key of every cached page of the import history. */
export const importListKey = ['import-jobs', 'list'] as const
/** The open import and the history refresh together while one runs, so their row counts agree. */
export const jobPollMs = 2000

export function isRunning({ status }: Pick<ImportJob, 'status'>) {
  return status === 'queued' || status === 'processing'
}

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
  const { total_rows, valid_rows, preview_token, duplicate_sample_ids, blank_toxin_cells, ignored_columns } = value
  return isCount(total_rows) && isCount(valid_rows) && valid_rows <= total_rows
    && isStringArray(duplicate_sample_ids) && isCount(blank_toxin_cells) && isStringArray(ignored_columns)
    && (mode === 'create'
      ? typeof preview_token === 'string' && preview_token.length > 0
      : preview_token === undefined)
}

const jobStatuses: ReadonlySet<unknown> = new Set<ImportJobStatus>(['queued', 'processing', 'completed', 'failed'])
const jobCounts = ['total_rows', 'processed_rows', 'created_count', 'overwritten_count', 'updated_count', 'skipped_count',
  'unmatched_count', 'failed_count'] as const

function isTextOrNull(value: unknown) {
  return value === null || typeof value === 'string'
}

function isJob(value: unknown): value is ImportJob {
  if (!isRecord(value)) return false
  const { id, user_name, filename, mode, status, error_code, created_at } = value
  return isCount(id) && id > 0 && typeof filename === 'string' && typeof created_at === 'string'
    && (mode === 'create' || mode === 'update') && jobStatuses.has(status)
    && isTextOrNull(user_name) && isTextOrNull(error_code) && jobCounts.every(key => isCount(value[key]))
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
  if (!isJob(response)) throw new Error('Invalid import job response')
  return response
}

export async function getImportJob(id: number, accessToken: string, signal: AbortSignal): Promise<ImportJobDetail> {
  const response = await apiRequest(`${importsPath}/${id}`, { accessToken, signal })
  if (!isDiagnostics(response) || !isJob(response)) throw new Error('Invalid import job response')
  return response
}

/** One page of earlier imports, newest first. `before` is the id to continue below. */
export async function listImportJobs(before: number | null, accessToken: string, signal: AbortSignal): Promise<ImportJobPage> {
  const query = new URLSearchParams({ limit: historyPageSize })
  if (before !== null) query.set('before', String(before))
  const response = await apiRequest(`${importsPath}?${query}`, { accessToken, signal })
  if (isRecord(response)) {
    const { items, next_before } = response
    if (Array.isArray(items) && items.every(isJob) && (next_before === null || isCount(next_before))) return { items, next_before }
  }
  throw new Error('Invalid import history response')
}

export async function downloadTemplate(mode: ImportMode, format: SampleFileFormat, accessToken: string, signal: AbortSignal) {
  const query = new URLSearchParams({ mode, format })
  const response = await apiDownload(templatePath + '?' + query, { accessToken, signal })
  return readSampleDownload(response, format, 'agriscan-' + mode + '-template.' + format, 'import template')
}

export async function listTemplateColumns(accessToken: string, signal: AbortSignal): Promise<string[]> {
  const result = await apiRequest(templatePath + '?mode=update&format=columns', { accessToken, signal })
  if (isRecord(result) && isStringArray(result['columns'])) return result['columns']
  throw new Error('Invalid import template columns')
}

export async function downloadPrefilledTemplate(sample_ids: string[], columns: string[], accessToken: string, signal: AbortSignal) {
  const response = await apiDownload(templatePath, { method: 'POST', body: { sample_ids, columns }, accessToken, signal })
  return readSampleDownload(response, 'xlsx', 'agriscan-update-samples.xlsx', 'import template')
}
