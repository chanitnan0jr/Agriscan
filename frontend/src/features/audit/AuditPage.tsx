import { useMemo, useRef, useState } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { useSearchParams } from 'react-router'
import { createQueryClient } from '../../shared/api/queryClient'
import { appCopy, useLocale } from '../../shared/i18n/locale'
import { PageHeading } from '../../shared/ui/PageHeading'
import { AuthGate } from '../auth/AuthGate'
import { useAuth, type AuthSession } from '../auth/auth'
import { auditCopy } from './auditCopy'
import { parseAuditCriteria } from './auditCriteria'
import { AuditClearLink } from './AuditClearLink'
import { AuditFilters } from './AuditFilters'
import { AuditList } from './AuditList'
import './Audit.css'

const VIEW_AUDIT_ACTION = 'audit:view'

function AuditSession({ session, onSignIn }: { session: AuthSession; onSignIn: () => void }) {
  const { locale } = useLocale()
  const t = auditCopy[locale]
  // A log is read newest first: coming back to a filter starts from the top again instead of showing a kept copy.
  const [client] = useState(() => createQueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0, refetchOnWindowFocus: false } } }))
  const [current, setCurrent] = useSearchParams()
  const criteria = useMemo(() => parseAuditCriteria(current), [current])
  const token = session.accessToken
  // Counts the times a filter control removed itself; the filter panel takes focus each time.
  const [focusRequest, setFocusRequest] = useState(0)
  const focusFilters = () => setFocusRequest((count) => count + 1)
  const clearingRef = useRef(false)
  function clearFilters() {
    clearingRef.current = true
    focusFilters()
  }
  return (
    <QueryClientProvider client={client}>
      <section className="ws-page">
        <PageHeading title={t.title} description={t.subtitle} />
        {criteria ? (
          <>
            <AuditFilters criteria={criteria} token={token} onChange={setCurrent} onRemoved={focusFilters} onCleared={clearFilters}
              clearingRef={clearingRef} focusRequest={focusRequest} />
            <AuditList key={criteria.toString()} query={criteria.toString()} token={token} onSignIn={onSignIn} onCleared={clearFilters} />
          </>
        ) : (
          <section role="alert" className="ws-alert ws-alert-split">
            <p className="ws-alert-title">{t.invalidFilters}</p>
            <AuditClearLink className="ws-control" onCleared={focusFilters} />
          </section>
        )}
      </section>
    </QueryClientProvider>
  )
}

/** /audit: administrators (audit:view) read who did what. Guests get a sign-in prompt, other accounts an access-denied message. */
export default function AuditPage({ onOpenSignIn }: { onOpenSignIn: () => void }) {
  const { locale } = useLocale()
  const t = appCopy[locale]
  const { forgetSession } = useAuth()
  function signInAgain() {
    forgetSession()
    onOpenSignIn()
  }
  return (
    <AuthGate action={VIEW_AUDIT_ACTION} onOpenSignIn={onOpenSignIn} signInTitle={t.auditSignIn} deniedTitle={t.auditDenied}>
      {(session) => <AuditSession key={session.user.id} session={session} onSignIn={signInAgain} />}
    </AuthGate>
  )
}
