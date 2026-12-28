import { Plus } from 'lucide-react'
import { useMemo, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, Navigate, useSearchParams } from 'react-router'
import { isAccessRejected } from '../../shared/api/client'
import { failureText, fillTemplate, useLocale, type Locale } from '../../shared/i18n/locale'
import { PageHeading } from '../../shared/ui/PageHeading'
import { RequestAlert } from '../../shared/ui/RequestAlert'
import type { AuthSession } from '../auth/auth'
import { TemporaryPasswordDialog } from './TemporaryPasswordDialog'
import { UserConfirmDialog } from './UserConfirmDialog'
import { UserFilters } from './UserFilters'
import { UserFormDialog } from './UserFormDialog'
import { listUsers, type ManagedUser } from './usersApi'
import { usersCopy, userRuleKeys } from './usersCopy'
import { clearedUserFilters, parseUserCriteria, userFilterFields, userPageUrl, usersUrl } from './usersCriteria'
import { classifyUserError } from './usersWrite'
import { UsersKpis } from './UsersKpis'
import { UsersTable, type RowAction } from './UsersTable'
import { useUserActions } from './useUserActions'
import './Users.css'

const emptyCriteria = new URLSearchParams()

const usersIcon = 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm13 10v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75'

function isFiltered(criteria: URLSearchParams): boolean {
  return userFilterFields.some((field) => criteria.has(field))
}

function EmptyState({ criteria }: { criteria: URLSearchParams }) {
  const { locale } = useLocale()
  const t = usersCopy[locale]
  const filtered = isFiltered(criteria)
  return (
    <div className="ws-state">
      <span className="ws-state-icon">
        <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={usersIcon} /></svg>
      </span>
      <output className="ws-state-title">{filtered ? t.noMatches : t.empty}</output>
      <p>{filtered ? t.noMatchesHint : t.emptyHint}</p>
      {filtered && <Link to={usersUrl(clearedUserFilters(criteria))} className="ws-control">{t.resetFilters}</Link>}
    </div>
  )
}

/** The text a failed confirmation shows inside its dialog. */
function confirmFailure(error: unknown, locale: Locale, onReload: () => void): ReactNode {
  const t = usersCopy[locale]
  const failure = classifyUserError(error)
  switch (failure.kind) {
    case 'conflict': return <>{t.conflictTitle} <button type="button" className="ws-control" onClick={onReload}>{t.reload}</button></>
    case 'rule': return t[userRuleKeys[failure.code]]
    case 'missing': return t.missing
    default: return failureText(failure.kind, locale)
  }
}

/** The list filters in the URL and the page they ask for. */
function useUserList(token: string) {
  const [current, setCurrent] = useSearchParams()
  const criteria = useMemo(() => parseUserCriteria(current), [current])
  const query = criteria ? criteria.toString() : ''
  const result = useQuery({
    queryKey: ['users', query],
    queryFn: ({ signal }) => listUsers(query, token, signal),
    enabled: criteria !== null,
    placeholderData: (previous) => previous,
  })
  function changePageSize(size: string) {
    const next = new URLSearchParams(query)
    next.delete('page')
    if (size === '25') next.delete('page_size')
    else next.set('page_size', size)
    setCurrent(next)
  }
  // A failed reload keeps what was loaded, unless it says the access is gone.
  const loaded = isAccessRejected(result.error) ? undefined : result.data
  return { criteria, result, loaded, setCurrent, changePageSize }
}

function ListBody({ list, selfId, onAction, onSignIn }: {
  list: ReturnType<typeof useUserList>; selfId: number; onAction: (action: RowAction, user: ManagedUser) => void; onSignIn: () => void
}) {
  const { locale } = useLocale()
  const t = usersCopy[locale]
  const { criteria, result, loaded, changePageSize } = list
  if (!criteria) {
    return (
      <section role="alert" className="ws-alert ws-alert-split">
        <p className="ws-alert-title">{t.invalidFilters}</p>
        <Link to="/users" className="ws-control">{t.resetFilters}</Link>
      </section>
    )
  }
  if (result.isPending || (result.isPlaceholderData && result.data.total === 0)) {
    return (
      <div className="ws-state ws-state-inline">
        <svg viewBox="0 0 24 24" className="ws-spinner size-5 text-brand" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
          <path d="M21 12a9 9 0 1 1-6.2-8.56" />
        </svg>
        <output className="text-sm font-semibold text-muted">{t.loading}</output>
      </div>
    )
  }
  const failure = result.error && (
    <div className="mb-3"><RequestAlert error={result.error} onRetry={() => { void result.refetch() }} onSignIn={onSignIn} /></div>
  )
  if (!loaded) return failure
  const { data, total, page, page_size } = loaded
  const pages = Math.max(1, Math.ceil(total / page_size))
  if (!result.isPlaceholderData && total !== 0 && page > pages) return <Navigate to={userPageUrl(criteria, pages)} replace />
  const content = total === 0 ? <EmptyState criteria={criteria} /> : (
    <UsersTable rows={data} criteria={criteria} total={total} page={page} pages={pages} pageSize={page_size} updating={result.isPlaceholderData}
      selfId={selfId} onAction={onAction} onSize={changePageSize} />
  )
  return <>{failure}{content}</>
}

export function UsersWorkspace({ session, onSignIn }: { session: AuthSession; onSignIn: () => void }) {
  const { locale } = useLocale()
  const t = usersCopy[locale]
  const token = session.accessToken
  const list = useUserList(token)
  const { form, confirm, choose, notice, noticeRef, secret, dropSecret } = useUserActions(session, onSignIn)
  const editing = form.form?.user ?? null
  const found = list.criteria ? list.loaded : undefined
  const clearTo = list.criteria && found?.total !== 0 && isFiltered(list.criteria)
    ? usersUrl(clearedUserFilters(list.criteria))
    : null

  return (
    <section className="ws-page">
      <PageHeading
        title={t.title}
        description={t.subtitle}
        actions={(
          <button type="button" className="ws-control ws-primary" onClick={() => form.open(null)}>
            <Plus aria-hidden="true" className="size-4" />
            <span>{t.addUser}</span>
          </button>
        )}
      />
      <output ref={noticeRef} tabIndex={-1} className={notice ? 'ws-notice mb-4' : 'sr-only'}>{notice && fillTemplate(t[notice.key], { name: notice.name })}</output>
      <UsersKpis token={token} criteria={list.criteria ?? emptyCriteria} />
      <UserFilters criteria={list.criteria ?? emptyCriteria} clearTo={clearTo} onChange={(next, replace) => list.setCurrent(next, { replace })} />
      <div className="users-results">
        <ListBody list={list} selfId={session.user.id} onAction={choose} onSignIn={onSignIn} />
      </div>
      {form.form && (
        <UserFormDialog key={form.form.nonce} user={editing} self={editing?.id === session.user.id} token={token} onClose={form.close} onSaved={form.saved}
          onReload={async () => { if (editing) await form.reloadLatest(editing) }} onSignIn={form.signIn} />
      )}
      <UserConfirmDialog target={confirm.target} pending={confirm.pending} error={confirm.error && confirmFailure(confirm.error.error, locale, confirm.closeAndRefresh)}
        onConfirm={() => { void confirm.run() }} onCancel={confirm.cancel} />
      {secret && (
        <TemporaryPasswordDialog kind={secret.kind} name={secret.name} password={secret.password} expiresAt={secret.expiresAt} onClose={dropSecret} />
      )}
    </section>
  )
}
