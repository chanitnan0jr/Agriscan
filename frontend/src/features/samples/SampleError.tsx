import { ApiError } from '../../shared/api/client'
import { appCopy, useLocale } from '../../shared/i18n/locale'
import { sampleCopy } from './copy'

export function SampleError({ error, onRetry, onSignIn }: { error: Error; onRetry: () => void; onSignIn: () => void }) {
  const { locale } = useLocale()
  const t = sampleCopy[locale]
  const problem = error instanceof ApiError ? error : null
  let message = t.failed
  let retryable = true
  switch (problem?.status) {
    case 400: message = t.invalidFilters; retryable = false; break
    case 401: message = t.expired; retryable = false; break
    case 403: message = t.denied; retryable = false; break
    case 404: message = t.missing; retryable = false; break
  }

  return (
    <section role="alert" className="space-y-3 rounded-2xl border border-brand/15 bg-surface p-5">
      <p className="font-semibold">{message}</p>
      {problem?.requestId && <p className="text-sm text-muted">{t.requestId} {problem.requestId}</p>}
      {problem?.status === 401 && <button type="button" className="min-h-11 cursor-pointer font-semibold text-brand underline" onClick={onSignIn}>{appCopy[locale].signIn}</button>}
      {retryable && <button type="button" className="min-h-11 cursor-pointer font-semibold text-brand underline" onClick={onRetry}>{t.retry}</button>}
    </section>
  )
}
