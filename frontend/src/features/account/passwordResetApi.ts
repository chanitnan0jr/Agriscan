import { ApiError, apiRequest, isRecord } from '../../shared/api/client'

const path = '/api/v1/auth/password-reset'

/** Whether this server can send links. Only a clear "no" counts: an unreadable answer leaves it to the request itself. */
export async function canResetByEmail(signal: AbortSignal): Promise<boolean> {
  const status = await apiRequest(path, { signal })
  return !(isRecord(status) && status['enabled'] === false)
}

/** The server answers the same whether or not the address has an account. */
export async function requestPasswordReset(email: string): Promise<void> {
  await apiRequest(path, { method: 'POST', body: { email } })
}

export async function confirmPasswordReset(token: string, newPassword: string): Promise<void> {
  await apiRequest(`${path}/confirm`, { method: 'POST', body: { token, new_password: newPassword } })
}

export function isInvalidLink(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'RESET_LINK_INVALID'
}
