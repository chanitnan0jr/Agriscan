import { useEffect, useRef, useState } from 'react'
import { Link, Navigate, useLocation } from 'react-router'
import { useLocale } from '../../shared/i18n/locale'
import { PageHeading } from '../../shared/ui/PageHeading'
import { useAuth } from '../auth/auth'
import { accountCopy } from './accountCopy'
import { PasswordForm } from './PasswordForm'
import { confirmPasswordReset, isInvalidLink } from './passwordResetApi'
import './Account.css'

type Outcome = 'done' | 'invalid'

function Result({ outcome, focus, onOpenSignIn }: { outcome: Outcome; focus: boolean; onOpenSignIn: () => void }) {
  const { locale } = useLocale()
  const t = accountCopy[locale]
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (focus) heading.current?.focus()
  }, [focus])
  const done = outcome === 'done'
  return (
    <>
      <h2 ref={heading} tabIndex={-1} className="ws-section-title">{done ? t.resetDoneTitle : t.resetInvalidTitle}</h2>
      <p className="mt-2">{done ? t.resetDone : t.resetInvalid}</p>
      <div className="account-actions mt-4">
        {done
          ? <button type="button" className="ws-control ws-primary" onClick={onOpenSignIn}>{t.signIn}</button>
          : <Link to="/forgot-password" className="ws-control ws-primary">{t.resetNewLink}</Link>}
      </div>
    </>
  )
}

/** /reset-password#token=…: the page behind the link in the email. The part after "#" never reaches a server by itself. */
export default function ResetPasswordPage({ onOpenSignIn }: { onOpenSignIn: () => void }) {
  const { locale } = useLocale()
  const t = accountCopy[locale]
  const { session, forgetSession } = useAuth()
  const { hash } = useLocation()
  const token = new URLSearchParams(hash.slice(1)).get('token')
  // Kept with its token: a second link opened in the same tab changes only the part after "#" and starts anew.
  const [result, setResult] = useState<{ readonly token: string; readonly outcome: Outcome } | null>(null)
  const reached = result !== null && result.token === token ? result.outcome : null
  const usable = reached === null ? token : null

  async function save(secret: string, next: string) {
    try {
      await confirmPasswordReset(secret, next)
    } catch (error) {
      if (!isInvalidLink(error)) throw error
      setResult({ token: secret, outcome: 'invalid' })
      return
    }
    forgetSession() // the server ended every session of the account, this one too
    setResult({ token: secret, outcome: 'done' })
  }

  // Signed in with the new password: nothing is left to do here, and the used link leaves the address.
  if (reached === 'done' && session) return <Navigate to="/dashboard" replace />

  return (
    <section className="ws-page">
      <PageHeading title={t.resetTitle} {...(usable ? { description: t.resetIntro } : {})} />
      <div className="account-sections">
        <div className="ws-surface"><div className="ws-surface-body">
          {usable
            ? <PasswordForm key={usable} title={t.resetTitle} hasPassword={false} save={(_, next) => save(usable, next)} onSignIn={onOpenSignIn} />
            : <Result outcome={reached ?? 'invalid'} focus={reached !== null} onOpenSignIn={onOpenSignIn} />}
        </div></div>
      </div>
    </section>
  )
}
