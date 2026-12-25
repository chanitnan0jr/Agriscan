import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ApiError, apiRequest, onPasswordChangeRequired, onTokenUse } from '../../shared/api/client'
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
    // This device signs out with its refresh cookie alone; only "everywhere" has to say who is asking.
    await apiRequest(
      everywhere ? '/api/v1/auth/logout-all' : '/api/v1/auth/logout',
      everywhere && session ? { method: 'POST', accessToken: session.accessToken } : { method: 'POST' },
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

  const accessToken = session?.accessToken
  const lifetime = session?.expiresIn
  const userId = session?.user.id

  // Whose each access token was. A request still holding the token of an account signed in before keeps it.
  const tokenOwners = useRef(new Map<string, number>())

  // The access token lasts minutes. It is renewed when a request is about to send an expired one, not by a timer, which stalls
  // while the computer sleeps. The margin of 30 seconds covers the time a request spends on its way.
  useEffect(() => {
    if (!accessToken || !lifetime || userId === undefined) return
    tokenOwners.current.set(accessToken, userId)
    const staleAt = Date.now() + (lifetime - 30) * 1000
    let renewal: Promise<string> | null = null
    return onTokenUse((token) => {
      if (tokenOwners.current.get(token) !== userId) return null
      if (Date.now() < staleAt) return token === accessToken ? null : Promise.resolve(accessToken)
      renewal ??= apiRequest('/api/v1/auth/refresh', { method: 'POST' })
        .then((body) => {
          const next = parseAuthSession(body)
          // Every tab shares the cookie: another one may have signed in as someone else since.
          if (!next || next.user.id !== userId) {
            // The cookie may be this account's again by the next request.
            renewal = null
            return accessToken
          }
          replaceSession(next)
          return next.accessToken
        })
        .catch((error: unknown) => {
          renewal = null
          if (error instanceof ApiError && error.status === 401) return accessToken
          throw error
        })
      return renewal
    })
  }, [accessToken, lifetime, userId, replaceSession])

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

