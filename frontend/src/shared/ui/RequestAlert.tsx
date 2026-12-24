import { ApiError, classifyFailure } from '../api/client'
import { appCopy, failureText, useLocale } from '../i18n/locale'

/** A list that could not load: what happened, the request id, and either "try again" or "sign in" when the session ended. */
export function RequestAlert({ error, onRetry, onSignIn }: { error: unknown; onRetry: () => void; onSignIn: () => void }) {
  const { locale } = useLocale()
  const t = appCopy[locale]
  const { kind } = classifyFailure(error)
  const requestId = error instanceof ApiError ? error.requestId : null
  return (
    <section role="alert" className="ws-alert ws-alert-split">
      <div className="space-y-1">
        <p className="ws-alert-title">{failureText(kind, locale)}</p>
        {requestId && <p className="ws-alert-meta">{t.requestId} {requestId}</p>}
      </div>
      {kind === 'expired'
        ? <button type="button" className="ws-control ws-primary" onClick={onSignIn}>{t.signIn}</button>
        : <button type="button" className="ws-control" onClick={onRetry}>{t.retry}</button>}
    </section>
  )
}
