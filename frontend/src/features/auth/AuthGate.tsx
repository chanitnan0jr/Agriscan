import type { ReactNode } from 'react'
import { appCopy, useLocale } from '../../shared/i18n/locale'
import { GateLoading, GateMessage } from '../../shared/ui/GateState'
import { useAuth, type AuthSession } from './auth'

/**
 * Route guard for pages that need a signed-in user, optionally with one permission. Shows loading while the first refresh runs,
 * a sign-in prompt for guests, and an access-denied message (never a silent redirect) for accounts without `action`.
 */
export function AuthGate({ onOpenSignIn, action, signInTitle, deniedTitle = '', children }: {
  onOpenSignIn: () => void
  action?: string
  signInTitle: string
  deniedTitle?: string
  children: (session: AuthSession) => ReactNode
}) {
  const { locale } = useLocale()
  const { session, initializing, can } = useAuth()
  if (initializing) return <GateLoading />
  if (!session) {
    return <GateMessage title={signInTitle} action={<button type="button" className="ws-control ws-primary" onClick={onOpenSignIn}>{appCopy[locale].signIn}</button>} />
  }
  if (action && !can(action)) return <GateMessage title={deniedTitle} />
  return children(session)
}
