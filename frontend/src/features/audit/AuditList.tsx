import { useEffect, useRef, useState } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { useLocale } from '../../shared/i18n/locale'
import { RequestAlert } from '../../shared/ui/RequestAlert'
import { listAudit } from './auditApi'
import { auditCopy } from './auditCopy'
import { AuditTable } from './AuditTable'

/** What the last "Load older" brought: how many, and the first of them. */
type Loaded = { readonly count: number; readonly firstId: number | null }

function useAuditPages(query: string, token: string) {
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const result = useInfiniteQuery({
    queryKey: ['audit', query],
    queryFn: ({ pageParam, signal }) => listAudit(query, pageParam, token, signal),
    initialPageParam: null as number | null,
    getNextPageParam: (last) => last.next_before ?? undefined,
  })

  async function loadOlder() {
    if (result.isFetchingNextPage) return
    setLoaded(null)
    const next = await result.fetchNextPage()
    if (!next.isSuccess) return
    const added = next.data.pages.slice(-1).flatMap((page) => page.data)
    setLoaded({ count: added.length, firstId: added[0]?.id ?? null })
  }

  return { result, loaded, loadOlder }
}

/** "Load older", its failure, and the announcement of what it brought or that nothing is left. */
function Older({ pages, onSignIn }: { pages: ReturnType<typeof useAuditPages>; onSignIn: () => void }) {
  const { locale } = useLocale()
  const t = auditCopy[locale]
  const { result, loaded, loadOlder } = pages
  const status = useRef<HTMLOutputElement>(null)
  const added = loaded && loaded.count > 0 ? t.added.replace('{count}', String(loaded.count)) : ''
  const end = result.hasNextPage ? '' : t.end

  // With no new row to focus, the sentence that says so takes over from the button that just went away.
  useEffect(() => {
    if (loaded?.count === 0) status.current?.focus()
  }, [loaded])

  return (
    <div className="audit-older">
      {result.isFetchNextPageError && <RequestAlert error={result.error} onRetry={() => { void loadOlder() }} onSignIn={onSignIn} />}
      {result.hasNextPage && (
        <button type="button" className="ws-control" aria-busy={result.isFetchingNextPage} onClick={() => { void loadOlder() }}>
          {result.isFetchingNextPage ? t.loadingOlder : t.loadOlder}
        </button>
      )}
      <output ref={status} tabIndex={-1} className="ws-section-note">{`${added} ${end}`.trim()}</output>
    </div>
  )
}

/** The entries for one set of filters; the parent remounts it with a new `key` when they change, so paging starts over. */
export function AuditList({ query, token, onSignIn, onCleared }: { query: string; token: string; onSignIn: () => void; onCleared: () => void }) {
  const { locale } = useLocale()
  const t = auditCopy[locale]
  const pages = useAuditPages(query, token)
  const { result, loaded } = pages

  if (result.isPending) {
    return <div className="ws-state ws-state-inline"><output className="text-sm font-semibold text-muted">{t.loading}</output></div>
  }
  if (!result.data) return <RequestAlert error={result.error} onRetry={() => { void result.refetch() }} onSignIn={onSignIn} />
  const rows = result.data.pages.flatMap((page) => page.data)
  if (rows.length === 0) {
    return (
      <div className="ws-state">
        <output className="ws-state-title">{query ? t.noMatches : t.empty}</output>
        {query && <Link to="/audit" className="ws-control" onClick={onCleared}>{t.clear}</Link>}
      </div>
    )
  }
  return (
    <>
      <AuditTable rows={rows} focusId={loaded?.firstId ?? null} />
      <Older pages={pages} onSignIn={onSignIn} />
    </>
  )
}
