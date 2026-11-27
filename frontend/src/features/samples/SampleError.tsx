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
    <section role="alert" className="flex flex-col items-start gap-4 rounded-2xl border border-danger/25 bg-danger/8 p-6 shadow-card sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-start gap-3.5">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-danger/25 bg-surface text-danger">
          <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0ZM12 9v4m0 4h.01" />
          </svg>
        </span>
        <div className="space-y-1.5">
          <p className="font-bold text-editorial">{message}</p>
          {problem?.requestId && (
            <p className="inline-flex rounded-full border border-brand/15 bg-surface px-3 py-0.5 font-mono text-xs text-muted">
              {t.requestId} {problem.requestId}
            </p>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {problem?.status === 401 && (
          <button
            type="button"
            className="inline-flex min-h-11 cursor-pointer items-center rounded-full bg-brand px-5 text-sm font-bold text-white transition-colors hover:bg-brand-hover"
            onClick={onSignIn}
          >
            {appCopy[locale].signIn}
          </button>
        )}
        {retryable && (
          <button
            type="button"
            className="inline-flex min-h-11 cursor-pointer items-center rounded-full border border-brand/30 bg-surface px-5 text-sm font-bold text-brand transition-colors hover:border-brand hover:bg-brand/8"
            onClick={onRetry}
          >
            {t.retry}
          </button>
        )}
      </div>
    </section>
  )
}
