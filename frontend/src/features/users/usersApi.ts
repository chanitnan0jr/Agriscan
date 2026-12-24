import { apiRequest, isRecord } from '../../shared/api/client'

export const userRoles = ['researcher', 'administrator'] as const
export const userStatuses = ['active', 'inactive'] as const

export type ManagedUser = {
  readonly id: number
  readonly email: string
  readonly name: string
  readonly role: string
  readonly is_active: boolean
  readonly must_change_password: boolean
  readonly google_linked: boolean
  readonly has_password: boolean
  readonly sample_count: number
  readonly deletable: boolean
  readonly created_at: string
  /** Optimistic-concurrency token: send it back unchanged with PATCH. */
  readonly updated_at: string
}

/** Returned once by create and reset. It is shown to the administrator and then dropped; it is never stored or cached. */
export type TemporaryPassword = {
  readonly user: ManagedUser
  readonly temporary_password: string
  readonly temporary_password_expires_at: string
}

export type UserPage = { readonly data: readonly ManagedUser[]; readonly total: number; readonly page: number; readonly page_size: number }

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function isManagedUser(value: unknown): value is ManagedUser {
  if (!isRecord(value)) return false
  return typeof value['id'] === 'number' && typeof value['email'] === 'string' && typeof value['name'] === 'string'
    && typeof value['role'] === 'string' && typeof value['is_active'] === 'boolean' && typeof value['must_change_password'] === 'boolean'
    && typeof value['google_linked'] === 'boolean' && typeof value['has_password'] === 'boolean' && isCount(value['sample_count']) && typeof value['deletable'] === 'boolean'
    && typeof value['created_at'] === 'string' && typeof value['updated_at'] === 'string'
}

export async function listUsers(query: string, token: string, signal: AbortSignal): Promise<UserPage> {
  const payload = await apiRequest(query ? '/api/v1/users?' + query : '/api/v1/users', { accessToken: token, signal })
  if (isRecord(payload)) {
    const { data, total, page, page_size } = payload
    if (Array.isArray(data) && data.every(isManagedUser) && isCount(total) && isCount(page) && page > 0 && isCount(page_size) && page_size > 0) {
      return { data, total, page, page_size }
    }
  }
  throw new Error('Invalid user list response')
}

function readTemporaryPassword(payload: unknown): TemporaryPassword {
  if (isRecord(payload)) {
    const { user, temporary_password, temporary_password_expires_at } = payload
    if (isManagedUser(user) && typeof temporary_password === 'string' && temporary_password !== ''
      && typeof temporary_password_expires_at === 'string') {
      return { user, temporary_password, temporary_password_expires_at }
    }
  }
  throw new Error('Invalid temporary password response')
}

export type UserCreateBody = { readonly email: string; readonly name: string; readonly role: string }
/** PATCH body: `updated_at` plus only the fields that changed. */
export type UserPatchBody = { readonly updated_at: string; readonly email?: string; readonly name?: string; readonly role?: string; readonly is_active?: boolean }

function userPath(id: number): string {
  return '/api/v1/users/' + String(id)
}

export async function createUser(body: UserCreateBody, token: string): Promise<TemporaryPassword> {
  return readTemporaryPassword(await apiRequest('/api/v1/users', { method: 'POST', body, accessToken: token }))
}

function readUser(payload: unknown): ManagedUser {
  if (isRecord(payload) && isManagedUser(payload['user'])) return payload['user']
  throw new Error('Invalid user response')
}

export async function getUser(id: number, token: string): Promise<ManagedUser> {
  return readUser(await apiRequest(userPath(id), { accessToken: token }))
}

export async function updateUser(id: number, body: UserPatchBody, token: string): Promise<ManagedUser> {
  return readUser(await apiRequest(userPath(id), { method: 'PATCH', body, accessToken: token }))
}

export async function resetUserPassword(id: number, token: string): Promise<TemporaryPassword> {
  return readTemporaryPassword(await apiRequest(userPath(id) + '/reset-password', { method: 'POST', accessToken: token }))
}

export async function deleteUser(id: number, token: string): Promise<void> {
  await apiRequest(userPath(id), { method: 'DELETE', accessToken: token })
}
