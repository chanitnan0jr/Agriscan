import { useMemo, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, Navigate, useSearchParams } from 'react-router'
import { ApiError, classifyFailure } from '../../shared/api/client'
import { failureText, useLocale, type Locale } from '../../shared/i18n/locale'
import { PageHeading } from '../../shared/ui/PageHeading'
import type { AuthSession } from '../auth/auth'
import { TemporaryPasswordDialog } from './TemporaryPasswordDialog'
import { UserConfirmDialog } from './UserConfirmDialog'
import { UserFilters } from './UserFilters'
import { UserFormDialog } from './UserFormDialog'
import { listUsers, type ManagedUser } from './usersApi'
import { fillCopy, usersCopy, userRuleKeys } from './usersCopy'
import { clearedUserFilters, parseUserCriteria, userPageUrl, usersUrl } from './usersCriteria'
import { classifyUserError } from './usersWrite'
import { UsersTable, type RowAction } from './UsersTable'
import { useUserActions } from './useUserActions'
import './Users.css'

const emptyCriteria = new URLSearchParams()

function ListError({ error, onRetry, onSignIn }: { error: unknown; onRetry: () => void; onSignIn: () => void }) {
  const { locale } = useLocale()
  const t = usersCopy[locale]
  const failure = classifyFailure(error)
  const requestId = error instanceof ApiError ? error.requestId : null
  return (
    <section role="alert" className="ws-alert ws-alert-split">
      <div className="space-y-1">
        <p className="ws-alert-title">{failureText(failure.kind, locale)}</p>
        {requestId && <p className="ws-alert-meta">{t.requestId} {requestId}</p>}
      </div>
      {failure.kind === 'expired'
        ? <button type="button" className="ws-control ws-primary" onClick={onSignIn}>{t.signIn}</button>
        : <button type="button" className="ws-control" onClick={onRetry}>{t.retry}</button>}
    </section>
  )
}

function EmptyState({ filtered, criteria }: { filtered: boolean; criteria: URLSearchParams }) {
  const { locale } = useLocale()
  const t = usersCopy[locale]
  return (
    <div className="ws-state">
      <output className="ws-state-title">{filtered ? t.noMatches : t.empty}</output>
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
  return { criteria, result, setCurrent, changePageSize }
}

function ListBody({ list, selfId, onAction, onSignIn }: {
  list: ReturnType<typeof useUserList>; selfId: number; onAction: (action: RowAction, user: ManagedUser) => void; onSignIn: () => void
}) {
  const { locale } = useLocale()
  const t = usersCopy[locale]
  const { criteria, result, changePageSize } = list
  if (!criteria) {
    return (
      <section role="alert" className="ws-alert ws-alert-split">
        <p className="ws-alert-title">{t.invalidFilters}</p>
        <Link to="/users" className="ws-control">{t.resetFilters}</Link>
      </section>
    )
  }
  if (result.isPending) {
    return <div className="ws-state ws-state-inline"><output className="text-sm font-semibold text-muted">{t.loading}</output></div>
  }
  if (result.isError) return <ListError error={result.error} onRetry={() => { void result.refetch() }} onSignIn={onSignIn} />
  const { data, total, page, page_size } = result.data
  const pages = Math.max(1, Math.ceil(total / page_size))
  if (!result.isPlaceholderData && total !== 0 && page > pages) return <Navigate to={userPageUrl(criteria, pages)} replace />
  if (total === 0) return <EmptyState filtered={['search', 'role', 'status'].some((field) => criteria.has(field))} criteria={criteria} />
  return (
    <UsersTable rows={data} criteria={criteria} total={total} page={page} pages={pages} pageSize={page_size} updating={result.isPlaceholderData}
      selfId={selfId} onAction={onAction} onSize={changePageSize} />
  )
}

export function UsersWorkspace({ session, onSignIn }: { session: AuthSession; onSignIn: () => void }) {
  const { locale } = useLocale()
  const t = usersCopy[locale]
  const token = session.accessToken
  const list = useUserList(token)
  const actions = useUserActions(session, onSignIn)
  const { form, confirm, notice, secret } = actions
  const editing = form.form?.user ?? null

  return (
    <section className="ws-page">
      <PageHeading
        title={t.title}
        description={t.subtitle}
        actions={<button type="button" className="ws-control ws-primary" onClick={() => form.open(null)}>{t.addUser}</button>}
      />
      <output ref={actions.noticeRef} tabIndex={-1} className={notice ? 'ws-notice' : 'sr-only'}>{notice && fillCopy(t[notice.key], { name: notice.name })}</output>
      <UserFilters criteria={list.criteria ?? emptyCriteria} onChange={(next, replace) => list.setCurrent(next, { replace })} />
      <ListBody list={list} selfId={session.user.id} onAction={actions.choose} onSignIn={onSignIn} />
      {form.form && (
        <UserFormDialog key={form.form.nonce} user={editing} self={editing?.id === session.user.id} token={token} onClose={form.close} onSaved={form.saved}
          onReload={async () => { if (editing) await form.reloadLatest(editing) }} onSignIn={form.signIn} />
      )}
      <UserConfirmDialog target={confirm.target} pending={confirm.pending} error={confirm.error && confirmFailure(confirm.error.error, locale, confirm.closeAndRefresh)}
        onConfirm={() => { void confirm.run() }} onCancel={confirm.cancel} />
      {secret && (
        <TemporaryPasswordDialog kind={secret.kind} name={secret.name} password={secret.password} expiresAt={secret.expiresAt} onClose={actions.dropSecret} />
      )}
    </section>
  )
}
