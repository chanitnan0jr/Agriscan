import { useState } from 'react'
import { failureText, useLocale } from '../../shared/i18n/locale'
import { PageHeading } from '../../shared/ui/PageHeading'
import { useAuth, type AuthSession } from '../auth/auth'
import { changePassword } from './accountApi'
import { accountCopy } from './accountCopy'
import { PasswordForm } from './PasswordForm'
import { Preferences, type ThemeControl } from './Preferences'
import './Account.css'

/** The only page a session with a temporary password can use: choose your own password (plus language, theme and sign out). */
export default function ForcedPasswordPage({ session, theme, onOpenSignIn, onDone }: {
  session: AuthSession; theme: ThemeControl; onOpenSignIn: () => void
  /** Called on success, before the fresh session unlocks the app and this screen disappears. */
  onDone: () => void
}) {
  const { locale } = useLocale()
  const t = accountCopy[locale]
  const { logout, replaceSession, forgetSession } = useAuth()
  const [signOutFailed, setSignOutFailed] = useState(false)

  function signInAgain() {
    forgetSession()
    onOpenSignIn()
  }
  async function savePassword(current: string | null, next: string) {
    const fresh = await changePassword(current, next, session.accessToken)
    onDone()
    replaceSession(fresh)
  }
  async function signOut() {
    try {
      await logout()
    } catch {
      setSignOutFailed(true)
    }
  }

  return (
    <section className="ws-page">
      <PageHeading title={t.forcedTitle} description={t.forcedIntro} />
      <div className="ws-stack account-sections">
        <section className="ws-surface" aria-label={t.forcedTitle}><div className="ws-surface-body">
            {/* A temporary password is a password, so the account always has one to replace here. */}
            <PasswordForm title={t.forcedTitle} email={session.user.email} currentHint={t.temporaryHint} hasPassword
              save={savePassword} onSignIn={signInAgain} />
          </div>
        </section>
        <section className="ws-surface" aria-label={t.forcedSetup}>
          <div className="ws-surface-body account-forced-tools">
            <Preferences theme={theme} />
            <button type="button" className="ws-control" onClick={() => { void signOut() }}>{t.signOut}</button>
            {signOutFailed && <p role="alert" className="ws-alert-title">{failureText('failed', locale)}</p>}
          </div>
        </section>
      </div>
    </section>
  )
}
