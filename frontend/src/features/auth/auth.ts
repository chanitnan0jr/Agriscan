import { createContext, useContext } from 'react'
import { isRecord } from '../../shared/api/client'

type AuthUser = {
  readonly id: number
  readonly email: string
  readonly name: string
  readonly role: string
  /** True while the account still uses a temporary password: only the "set your own password" step is allowed. */
  readonly must_change_password: boolean
}

type AuthPermission = {
  readonly action: string
  readonly data_scope: string
}

export type AuthSession = {
  readonly accessToken: string
  readonly expiresIn: number
  readonly user: AuthUser
  readonly permissions: readonly AuthPermission[]
}

export type AuthContextValue = {
  readonly session: AuthSession | null
  readonly initializing: boolean
  /** True when the first refresh could not ask the server (5xx, 429, network, or the time limit). */
  readonly restoreFailed: boolean
  /** Asks once more to restore the session, without reloading the page. */
  readonly restoreSession: () => void
  readonly login: (email: string, password: string) => Promise<void>
  readonly forgetSession: () => void
  /** Swaps in the fresh session a password change returns, without signing out. */
  readonly replaceSession: (next: AuthSession) => void
  /** Changes only the display name, on whatever session that user has now. */
  readonly renameUser: (userId: number, name: string) => void
  /** Ends the session of this device, or with `everywhere` every session of the account. */
  readonly logout: (everywhere?: boolean) => Promise<void>
  readonly can: (action: string) => boolean
}

export const AuthContext = createContext<AuthContextValue | null>(null)

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext)
  if (!value) {
    throw new Error('useAuth must be used within AuthProvider')
  }
  return value
}

function isNonBlankString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function parsePermission(value: unknown): AuthPermission | null {
  if (!isRecord(value)) return null
  const action = value['action']
  const scope = value['data_scope']
  if (!isNonBlankString(action) || !isNonBlankString(scope)) return null
  return { action, data_scope: scope }
}

function parseUser(value: unknown): AuthUser | null {
  if (!isRecord(value)) return null
  const id = value['id']
  const email = value['email']
  const name = value['name']
  const role = value['role']
  if (typeof id !== 'number' || !Number.isInteger(id) || id <= 0) return null
  const mustChange = value['must_change_password']
  if (!isNonBlankString(email) || !isNonBlankString(name) || !isNonBlankString(role)) return null
  if (typeof mustChange !== 'boolean') return null
  return { id, email, name: name.trim(), role, must_change_password: mustChange }
}

function parsePermissions(value: unknown): AuthPermission[] | null {
  if (!Array.isArray(value)) return null
  const permissions: AuthPermission[] = []
  for (const item of value) {
    const parsed = parsePermission(item)
    if (!parsed) return null
    permissions.push(parsed)
  }
  return permissions
}

export function parseAuthSession(value: unknown): AuthSession | null {
  if (!isRecord(value)) return null
  const accessToken = value['access_token']
  const expiresIn = value['expires_in']
  if (!isNonBlankString(accessToken)) return null
  if (typeof expiresIn !== 'number' || !Number.isFinite(expiresIn) || expiresIn <= 0) return null

  const user = parseUser(value['user'])
  const permissions = parsePermissions(value['permissions'])
  if (!user || !permissions) return null

  return { accessToken, expiresIn, user, permissions }
}

