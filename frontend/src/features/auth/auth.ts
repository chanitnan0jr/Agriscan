import { createContext, useContext } from 'react'

export type AuthUser = {
  readonly id: number
  readonly email: string
  readonly name: string
  readonly role: string
}

export type AuthPermission = {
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
  readonly login: (email: string, password: string) => Promise<void>
  readonly logout: () => Promise<void>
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function parsePermission(value: unknown): AuthPermission | null {
  if (!isRecord(value)) return null
  const action = value['action']
  const scope = value['data_scope']
  if (typeof action !== 'string' || action.trim().length === 0) return null
  if (typeof scope !== 'string' || scope.trim().length === 0) return null
  return { action, data_scope: scope }
}

export function parseAuthSession(value: unknown): AuthSession | null {
  if (!isRecord(value)) return null
  const accessToken = value['access_token']
  const expiresIn = value['expires_in']
  const rawUser = value['user']
  const rawPermissions = value['permissions']

  if (typeof accessToken !== 'string' || accessToken.trim().length === 0) return null
  if (typeof expiresIn !== 'number' || !Number.isFinite(expiresIn) || expiresIn <= 0) return null
  if (!isRecord(rawUser) || !Array.isArray(rawPermissions)) return null

  const id = rawUser['id']
  const email = rawUser['email']
  const name = rawUser['name']
  const role = rawUser['role']
  if (typeof id !== 'number' || !Number.isInteger(id) || id <= 0) return null
  if (typeof email !== 'string' || email.trim().length === 0) return null
  if (typeof name !== 'string' || name.trim().length === 0) return null
  if (typeof role !== 'string' || role.trim().length === 0) return null

  const permissions: AuthPermission[] = []
  for (const item of rawPermissions) {
    const parsed = parsePermission(item)
    if (!parsed) return null
    permissions.push(parsed)
  }

  return {
    accessToken,
    expiresIn,
    user: { id, email, name: name.trim(), role },
    permissions,
  }
}

