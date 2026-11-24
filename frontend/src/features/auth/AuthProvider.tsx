import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { apiRequest } from '../../shared/api/client'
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

  const logout = useCallback(async (): Promise<void> => {
    const options = session ? { method: 'POST' as const, accessToken: session.accessToken } : { method: 'POST' as const }
    await apiRequest('/api/v1/auth/logout', options)
    setSession(null)
  }, [session])

  const can = useCallback(
    (action: string): boolean => session?.permissions.some((permission) => permission.action === action) ?? false,
    [session],
  )

  const value = useMemo(
    () => ({ session, initializing, login, logout, can }),
    [session, initializing, login, logout, can],
  )

  return <AuthContext value={value}>{children}</AuthContext>
}

