import { History } from 'lucide-react'
import { Link } from 'react-router'
import { formatDate } from '../../shared/i18n/date'
import { roleLabel, useLocale } from '../../shared/i18n/locale'
import type { ManagedUser } from './usersApi'
import { usersCopy, type UsersText } from './usersCopy'
import { userPageSizes, userPageUrl } from './usersCriteria'

export type RowAction = 'edit' | 'reset' | 'deactivate' | 'reactivate' | 'delete'

/** How this person signs in right now. With neither a password nor Google they cannot, so it says what to do. */
function SignInBadge({ user, t }: { user: ManagedUser; t: UsersText }) {
  if (user.must_change_password) return <span className="ws-badge" data-tone="in_progress">{t.signInPending}</span>
  if (user.google_linked) return <span className="ws-badge" data-tone="tested">{user.has_password ? t.signInBoth : t.signInGoogle}</span>
  if (user.has_password) return <span className="ws-badge" data-tone="neutral">{t.signInPassword}</span>
  return (
    <>
      <span className="ws-badge" data-tone="flagged">{t.signInNone}</span>
      <span className="users-signin-hint">{t.signInNoneHint}</span>
    </>
  )
}

function RowActions({ user, self, onAction }: { user: ManagedUser; self: boolean; onAction: (action: RowAction, user: ManagedUser) => void }) {
  const { locale } = useLocale()
  const t = usersCopy[locale]
  const act = (action: RowAction, label: string, className = 'ws-control') => (
    <button type="button" className={className} aria-label={`${label} · ${user.name}`} onClick={() => onAction(action, user)}>{label}</button>
  )
  if (self) {
    return (
      <div className="users-actions">
        {act('edit', t.edit)}
        <Link to="/account" className="ws-control">{t.myAccount}</Link>
      </div>
    )
  }
  return (
    <div className="users-actions">
      {act('edit', t.edit)}
      {act('reset', t.resetPassword)}
      {user.is_active ? act('deactivate', t.deactivate) : act('reactivate', t.reactivate)}
      {user.deletable && act('delete', t.delete, 'ws-control text-danger')}
    </div>
  )
}

function UserRow({ user, self, onAction }: { user: ManagedUser; self: boolean; onAction: (action: RowAction, user: ManagedUser) => void }) {
  const { locale } = useLocale()
  const t = usersCopy[locale]
  return (
    <tr>
      <th scope="row">
        <div className="users-identity">
          <div>
            <span className="users-name">{user.name}{self && <span className="ws-badge" data-tone="neutral">{t.yourAccount}</span>}</span>
            <span className="users-email">{user.email}</span>
          </div>
          {/* In the name cell, where it adds no height: the actions already fill their line. */}
          <Link to={`/audit?user_id=${user.id}`} className="users-activity" aria-label={`${t.viewActivity} · ${user.name}`} title={t.viewActivity}>
            <History aria-hidden="true" className="size-4" />
          </Link>
        </div>
      </th>
      <td>{roleLabel(user.role, locale)}</td>
      <td><span className="ws-status" data-tone={user.is_active ? 'completed' : 'pending'}><i aria-hidden="true" />{t.statusLabels[user.is_active ? 'active' : 'inactive']}</span></td>
      <td><SignInBadge user={user} t={t} /></td>
      <td className="users-number">{user.sample_count}</td>
      <td><time dateTime={user.created_at}>{formatDate(user.created_at)}</time></td>
      <td><RowActions user={user} self={self} onAction={onAction} /></td>
    </tr>
  )
}

function UsersPagination({ criteria, page, pages, pageSize, total, shown, updating, onSize }: {
  criteria: URLSearchParams; page: number; pages: number; pageSize: number; total: number; shown: number; updating: boolean; onSize: (size: string) => void
}) {
  const { locale } = useLocale()
  const t = usersCopy[locale]
  const offset = (page - 1) * pageSize
  return (
    <nav aria-label={t.page} className="ws-pagination">
      <output>{updating ? t.updating : `${offset + 1}–${offset + shown} ${t.rangeOf} ${total} ${t.count.toLocaleLowerCase(locale)}`}</output>
      <div className="flex flex-wrap items-center gap-2">
        {!updating && page > 1 && <Link className="ws-control" to={userPageUrl(criteria, page - 1)}>{t.previous}</Link>}
        <span className="ws-current-page" aria-current="page">{t.page} {page} / {pages}</span>
        {!updating && page < pages && <Link className="ws-control" to={userPageUrl(criteria, page + 1)}>{t.next}</Link>}
        <label className="flex items-center gap-2">
          <span className="sr-only">{t.perPage}</span>
          <select className="ws-control" value={pageSize} onChange={(event) => onSize(event.currentTarget.value)}>
            {userPageSizes.map((size) => <option key={size} value={size}>{size} · {t.perPage}</option>)}
          </select>
        </label>
      </div>
    </nav>
  )
}

export function UsersTable({ rows, criteria, total, page, pages, pageSize, updating, selfId, onAction, onSize }: {
  rows: readonly ManagedUser[]; criteria: URLSearchParams; total: number; page: number; pages: number; pageSize: number
  updating: boolean; selfId: number; onAction: (action: RowAction, user: ManagedUser) => void; onSize: (size: string) => void
}) {
  const { locale } = useLocale()
  const t = usersCopy[locale]
  return (
    <div className="ws-table-frame">
      {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Keyboard users can scroll the table. */}
      <section className="ws-table-scroll" aria-label={t.listLabel} aria-busy={updating} tabIndex={0}>
        <table className="ws-table users-table">
          <caption className="sr-only">{t.listLabel}</caption>
          <thead>
            <tr>
              <th scope="col">{t.nameAndEmail}</th>
              <th scope="col">{t.role}</th>
              <th scope="col">{t.status}</th>
              <th scope="col">{t.signInState}</th>
              <th scope="col">{t.samples}</th>
              <th scope="col">{t.created}</th>
              <th scope="col">{t.actions}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((user) => <UserRow key={user.id} user={user} self={user.id === selfId} onAction={onAction} />)}
          </tbody>
        </table>
      </section>
      <UsersPagination criteria={criteria} page={page} pages={pages} pageSize={pageSize} total={total} shown={rows.length} updating={updating} onSize={onSize} />
    </div>
  )
}
