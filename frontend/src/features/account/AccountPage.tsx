import { ShieldCheck, SlidersHorizontal, User } from 'lucide-react'
import { useId, type ReactNode } from 'react'
import { classifyFailure } from '../../shared/api/client'
import { appCopy, useLocale } from '../../shared/i18n/locale'
import { GoogleMark } from '../../shared/ui/GoogleMark'
import { PageHeading } from '../../shared/ui/PageHeading'
import { AuthGate } from '../auth/AuthGate'
import { useAuth, type AuthSession } from '../auth/auth'
import { changePassword, type Account } from './accountApi'
import { accountCopy, fillEmail } from './accountCopy'
import { GeneralAlert } from './GeneralAlert'
import { PasswordForm } from './PasswordForm'
import { Preferences, type ThemeControl } from './Preferences'
import { ProfileForm } from './ProfileForm'
import { SignOutEverywhere } from './SignOutEverywhere'
import { useAccount } from './useAccount'
import './Account.css'

function Section({ title, icon, className, children }: {
  title: string; icon: ReactNode; className?: string; children: ReactNode
}) {
  const id = useId()
  return (
    <section className={className ? `ws-surface ${className}` : 'ws-surface'} aria-labelledby={id}>
      <div className="ws-surface-body">
        <h2 id={id} className="ws-section-title account-card-title">{icon}{title}</h2>
        {children}
      </div>
    </section>
  )
}

function GoogleStatus({ account }: { account: Account }) {
  const { locale } = useLocale()
  const t = accountCopy[locale]
  const email = account.google_email
  return (
    <div className="account-security-block account-security-row">
      <div className="account-security-info">
        <GoogleMark size={20} />
        <div className="account-security-text">
          <h3 className="account-subhead">{t.google}</h3>
          <p className="ws-section-note">{email === null ? t.googleNote : fillEmail(t.googleConnected, email)}</p>
        </div>
      </div>
      <span className="ws-badge" data-tone={email === null ? 'neutral' : 'success'}>
        {email === null ? t.googleNotConnected : t.googleConnectedBadge}
      </span>
    </div>
  )
}

function AccountContent({ session, theme, onSignIn }: { session: AuthSession; theme: ThemeControl; onSignIn: () => void }) {
  const { locale } = useLocale()
  const t = accountCopy[locale]
  const { replaceSession, renameUser } = useAuth()
  const { state, retry, patchAccount } = useAccount(session.accessToken)
  const token = session.accessToken

  if (state.status === 'loading') {
    return <output className="ws-state ws-state-inline text-sm font-semibold text-muted">{t.loading}</output>
  }
  if (state.status === 'error') {
    // Retrying cannot help an expired session.
    if (classifyFailure(state.error).kind === 'expired') return <GeneralAlert kind="expired" onSignIn={onSignIn} />
    return (
      <section role="alert" className="ws-alert">
        <p className="ws-alert-title">{t.loadFailed}</p>
        <button type="button" className="ws-control" onClick={retry}>{t.retry}</button>
      </section>
    )
  }
  const { account } = state
  function nameSaved(saved: Account) {
    patchAccount({ name: saved.name })
    renameUser(session.user.id, saved.name)
  }
  async function savePassword(current: string | null, next: string) {
    const fresh = await changePassword(current, next, token)
    // Known from the success itself: the form must not wait for (or depend on) the reload to switch to "change password".
    patchAccount({ has_password: true, must_change_password: false })
    replaceSession(fresh)
  }
  const passwordTitle = account.has_password ? t.passwordTitle : t.setPasswordTitle
  return (
    <div className="account-grid">
      <div className="account-column">
        <Section title={t.profile} icon={<User className="size-5 shrink-0 text-brand" aria-hidden="true" />}>
          <ProfileForm account={account} token={token} onSaved={nameSaved} onSignIn={onSignIn} />
        </Section>
        <Section title={t.preferences} icon={<SlidersHorizontal className="size-5 shrink-0 text-brand" aria-hidden="true" />} className="account-card-grow">
          <Preferences theme={theme} />
        </Section>
      </div>
      <Section title={t.security} icon={<ShieldCheck className="size-5 shrink-0 text-brand" aria-hidden="true" />}>
        <div className="account-security-block">
          <h3 className="account-subhead">{passwordTitle}</h3>
          <p className="ws-section-note mt-1">{account.has_password ? t.passwordIntro : t.setPasswordIntro}</p>
          <PasswordForm title={passwordTitle} email={account.email} hasPassword={account.has_password}
            save={savePassword} onSignIn={onSignIn} />
        </div>
        <GoogleStatus account={account} />
        <SignOutEverywhere onSignIn={onSignIn} />
      </Section>
    </div>
  )
}

/** /account: profile, security (password, Google status, signed-in devices) and preferences for any signed-in user. */
export default function AccountPage({ onOpenSignIn, theme }: { onOpenSignIn: () => void; theme: ThemeControl }) {
  const { locale } = useLocale()
  const t = accountCopy[locale]
  const { forgetSession } = useAuth()
  function signInAgain() {
    forgetSession()
    onOpenSignIn()
  }
  return (
    <AuthGate onOpenSignIn={onOpenSignIn} signInTitle={appCopy[locale].accountSignIn}>
      {(session) => (
        <section className="ws-page">
          <PageHeading title={t.title} description={t.subtitle} />
          <AccountContent key={session.user.id} session={session} theme={theme} onSignIn={signInAgain} />
        </section>
      )}
    </AuthGate>
  )
}
