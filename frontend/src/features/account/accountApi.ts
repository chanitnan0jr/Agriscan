import { apiRequest, isRecord } from '../../shared/api/client'
import { parseAuthSession, type AuthSession } from '../auth/auth'

export type Account = {
  readonly email: string
  readonly name: string
  readonly role: string
  readonly has_password: boolean
  readonly must_change_password: boolean
  readonly google_email: string | null
  readonly created_at: string
}

function parseAccount(value: unknown): Account {
  if (isRecord(value)) {
    const { email, name, role, has_password, must_change_password, google_email, created_at } = value
    if (typeof email === 'string' && typeof name === 'string' && typeof role === 'string' && typeof has_password === 'boolean'
      && typeof must_change_password === 'boolean' && (google_email === null || typeof google_email === 'string') && typeof created_at === 'string') {
      return { email, name, role, has_password, must_change_password, google_email, created_at }
    }
  }
  throw new Error('Invalid account response')
}

export async function getAccount(token: string, signal: AbortSignal): Promise<Account> {
  return parseAccount(await apiRequest('/api/v1/auth/account', { accessToken: token, signal }))
}

export async function updateAccountName(name: string, token: string): Promise<Account> {
  return parseAccount(await apiRequest('/api/v1/auth/account', { method: 'PATCH', body: { name }, accessToken: token }))
}

/** `currentPassword` is sent only when the account has one; the answer is a fresh session, so every other device is signed out. */
export async function changePassword(currentPassword: string | null, newPassword: string, token: string): Promise<AuthSession> {
  const body = currentPassword === null ? { new_password: newPassword } : { current_password: currentPassword, new_password: newPassword }
  const session = parseAuthSession(await apiRequest('/api/v1/auth/password', { method: 'POST', body, accessToken: token }))
  if (!session) throw new Error('Invalid session response')
  return session
}
