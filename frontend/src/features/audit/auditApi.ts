import { apiRequest, isRecord } from '../../shared/api/client'

export type AuditPerson = { readonly id: number; readonly name: string; readonly email: string }

export type AuditEntry = {
  readonly id: number
  readonly created_at: string
  readonly action: string
  readonly group: string
  readonly resource_type: string
  readonly resource_id: string
  /** The sample or account can still be opened. */
  readonly resource_exists: boolean
  /** `null` for a failed sign-in, the command line, or the system itself. */
  readonly actor: AuditPerson | null
  /** The account acted on, while it still exists. */
  readonly target: AuditPerson | null
  readonly metadata: Readonly<Record<string, unknown>>
}

export type AuditPage = { readonly data: readonly AuditEntry[]; readonly next_before: number | null }

function isPerson(value: unknown): value is AuditPerson {
  return isRecord(value) && typeof value['id'] === 'number' && typeof value['name'] === 'string' && typeof value['email'] === 'string'
}

function isEntry(value: unknown): value is AuditEntry {
  if (!isRecord(value)) return false
  return typeof value['id'] === 'number' && typeof value['created_at'] === 'string' && typeof value['action'] === 'string'
    && typeof value['group'] === 'string' && typeof value['resource_type'] === 'string' && typeof value['resource_id'] === 'string'
    && typeof value['resource_exists'] === 'boolean'
    && (value['actor'] === null || isPerson(value['actor'])) && (value['target'] === null || isPerson(value['target']))
    && isRecord(value['metadata']) && !Array.isArray(value['metadata'])
}

/** One page, newest first. `before` is the id to continue below. */
export async function listAudit(query: string, before: number | null, token: string, signal: AbortSignal): Promise<AuditPage> {
  const params = new URLSearchParams(query)
  if (before !== null) params.set('before', String(before))
  const search = params.toString()
  const payload = await apiRequest(search ? '/api/v1/audit-logs?' + search : '/api/v1/audit-logs', { accessToken: token, signal })
  if (isRecord(payload)) {
    const { data, next_before } = payload
    if (Array.isArray(data) && data.every(isEntry) && (next_before === null || typeof next_before === 'number')) {
      return { data, next_before }
    }
  }
  throw new Error('Invalid audit log response')
}

/** The name behind the person filter's chip; the log itself may have no entry that says it. */
export async function getPersonName(id: string, token: string, signal: AbortSignal): Promise<string> {
  const payload = await apiRequest('/api/v1/users/' + encodeURIComponent(id), { accessToken: token, signal })
  if (isRecord(payload) && isRecord(payload['user']) && typeof payload['user']['name'] === 'string') return payload['user']['name']
  throw new Error('Invalid user response')
}
