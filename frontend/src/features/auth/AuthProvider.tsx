import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { apiRequest, onPasswordChangeRequired } from '../../shared/api/client'
import { AuthContext, parseAuthSession, type AuthSession } from './auth'

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<AuthSession | null>(null)
  const [initializing, setInitializing] = useState(true)

  useEffect(() => {
    const controller = new AbortController()
    let active = true

    void apiRequest('/api/v1/auth/refresh', { method: 'POST', signal: controller.signal })
      .then((body) => {
        if (active) setSession((prev) => prev ?? parseAuthSession(body))
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setInitializing(false)
      })

    return () => {
      active = false
      controller.abort()
    }
  }, [])

  // Any request the API refuses with PASSWORD_CHANGE_REQUIRED means this session must still replace its temporary password.
  useEffect(() => onPasswordChangeRequired(() => {
    setSession((prev) => (prev && !prev.user.must_change_password ? { ...prev, user: { ...prev.user, must_change_password: true } } : prev))
  }), [])

  const login = useCallback(async (email: string, password: string): Promise<void> => {
    const body = await apiRequest('/api/v1/auth/login', {
      method: 'POST',
      body: { email, password },
    })
    const next = parseAuthSession(body)
    if (!next) {
      throw new Error('Invalid session response')
    }
    setSession(next)
  }, [])

  const logout = useCallback(async (everywhere = false): Promise<void> => {
    await apiRequest(
      everywhere ? '/api/v1/auth/logout-all' : '/api/v1/auth/logout',
      session ? { method: 'POST', accessToken: session.accessToken } : { method: 'POST' },
    )
    setSession(null)
  }, [session])

  const allowedActions = useMemo(
    () => new Set(session?.permissions.map((permission) => permission.action)),
    [session],
  )

  const can = useCallback((action: string): boolean => allowedActions.has(action), [allowedActions])

  const forgetSession = useCallback(() => setSession(null), [])
  // Only for the user already signed in: an answer that arrives after sign-out must not sign them back in.
  const replaceSession = useCallback((next: AuthSession) => setSession((prev) => (prev?.user.id === next.user.id ? next : prev)), [])

  // An updater, never a captured session: an older access token must not come back with the new name.
  const renameUser = useCallback((userId: number, name: string) => {
    setSession((prev) => (prev?.user.id === userId ? { ...prev, user: { ...prev.user, name } } : prev))
  }, [])

  const value = useMemo(
    () => ({ session, initializing, login, logout, can, forgetSession, replaceSession, renameUser }),
    [session, initializing, login, logout, can, forgetSession, replaceSession, renameUser],
  )

  return <AuthContext value={value}>{children}</AuthContext>
}

