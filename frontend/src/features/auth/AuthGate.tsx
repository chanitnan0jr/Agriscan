import type { ReactNode } from 'react'
import { appCopy, useLocale } from '../../shared/i18n/locale'
import { GateLoading, GateMessage } from '../../shared/ui/GateState'
import { useAuth, type AuthSession } from './auth'

/** Loading, a failed restore, or the sign-in prompt: the one place that decides what a page shows with no session. */
export function MissingSession({ signInTitle, onOpenSignIn }: { signInTitle: string; onOpenSignIn: () => void }) {
  const { locale } = useLocale()
  const t = appCopy[locale]
  const { initializing, restoreFailed, restoreSession } = useAuth()
  if (initializing) return <GateLoading />
  if (restoreFailed) {
    const retry = () => {
      document.getElementById('main-content')?.focus() // the button goes away while the page asks again
      restoreSession()
    }
    return (
      <div role="alert">
        <GateMessage title={t.serverUnreachable} action={<button type="button" className="ws-control ws-primary" onClick={retry}>{t.retry}</button>} />
      </div>
    )
  }
  return <GateMessage title={signInTitle} action={<button type="button" className="ws-control ws-primary" onClick={onOpenSignIn}>{t.signIn}</button>} />
}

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
  const { session, can } = useAuth()
  if (!session) return <MissingSession signInTitle={signInTitle} onOpenSignIn={onOpenSignIn} />
  if (action && !can(action)) return <GateMessage title={deniedTitle} />
  return children(session)
}
