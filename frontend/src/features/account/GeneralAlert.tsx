import type { RequestFailure } from '../../shared/api/client'
import { failureText, useLocale } from '../../shared/i18n/locale'
import { accountCopy } from './accountCopy'

/** Announced failure that no single field is to blame for; an expired session offers to sign in again. */
export function GeneralAlert({ kind, onSignIn }: { kind: RequestFailure['kind']; onSignIn: () => void }) {
  const { locale } = useLocale()
  const t = accountCopy[locale]
  return (
    <section role="alert" className="ws-alert">
      <p className="ws-alert-title">{failureText(kind, locale)}</p>
      {kind === 'expired' && <button type="button" className="ws-control ws-primary" onClick={onSignIn}>{t.signIn}</button>}
    </section>
  )
}
