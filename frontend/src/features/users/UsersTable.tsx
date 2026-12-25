import { History } from 'lucide-react'
import { Link } from 'react-router'
import { formatDate } from '../../shared/i18n/date'
import { fillTemplate, roleLabel, useLocale } from '../../shared/i18n/locale'
import { initials } from './initials'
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

type OnAction = (action: RowAction, user: ManagedUser) => void

function RowActions({ user, self, onAction }: { user: ManagedUser; self: boolean; onAction: OnAction }) {
  const { locale } = useLocale()
  const t = usersCopy[locale]
  const act = (action: RowAction, label: string, className = 'ws-control') => (
    <button type="button" className={className} aria-label={`${label} · ${user.name}`} onClick={() => onAction(action, user)}>{label}</button>
  )
  return (
    <div className="users-actions">
      {act('edit', t.edit)}
      {self && <Link to="/account" className="ws-control">{t.myAccount}</Link>}
      {!self && act('reset', t.resetPassword)}
      {!self && user.deletable && act('delete', t.delete, 'ws-control text-danger')}
      <Link to={`/audit?user_id=${user.id}`} className="users-activity" aria-label={`${t.viewActivity} · ${user.name}`} title={t.viewActivity}>
        <History aria-hidden="true" className="size-4" />
      </Link>
    </div>
  )
}

const switchChoices = [
  { status: 'active', active: true, tone: 'completed', action: 'reactivate' },
  { status: 'inactive', active: false, tone: 'flagged', action: 'deactivate' },
] as const

/** The account's status. Pressing the other side only asks: nothing changes until the confirmation. */
function StatusSwitch({ user, onAction }: { user: ManagedUser; onAction: OnAction }) {
  const { locale } = useLocale()
  const t = usersCopy[locale]
  return (
    <fieldset className="users-switch">
      <legend className="sr-only">{fillTemplate(t.statusGroup, { name: user.name })}</legend>
      {switchChoices.map(({ status, active, tone, action }) => (
        <button key={status} type="button" data-tone={tone} aria-pressed={user.is_active === active}
          aria-label={`${t.statusLabels[status]} · ${user.name}`} onClick={() => { if (user.is_active !== active) onAction(action, user) }}>
          <i aria-hidden="true" />{t.statusLabels[status]}
        </button>
      ))}
    </fieldset>
  )
}

/** You cannot change your own status, so it is only shown. */
function OwnStatus({ active }: { active: boolean }) {
  const { locale } = useLocale()
  const t = usersCopy[locale]
  return <span className="ws-status" data-tone={active ? 'completed' : 'flagged'}><i aria-hidden="true" />{t.statusLabels[active ? 'active' : 'inactive']}</span>
}

function Identity({ user, self }: { user: ManagedUser; self: boolean }) {
  const { locale } = useLocale()
  const t = usersCopy[locale]
  return (
    <div className="users-identity">
      <span className="users-avatar" data-active={user.is_active} aria-hidden="true">{initials(user.name)}</span>
      <div>
        <span className="users-name">{user.name}{self && <span className="ws-badge" data-tone="neutral">{t.yourAccount}</span>}</span>
        <span className="users-email">{user.email}</span>
      </div>
    </div>
  )
}

const roleTones: Readonly<Record<string, string>> = { administrator: 'in_progress', researcher: 'tested' }

function UserRow({ user, self, onAction }: { user: ManagedUser; self: boolean; onAction: OnAction }) {
  const { locale } = useLocale()
  const t = usersCopy[locale]
  return (
    <tr>
      <th scope="row"><Identity user={user} self={self} /></th>
      <td><span className="ws-badge" data-tone={roleTones[user.role] ?? 'neutral'}>{roleLabel(user.role, locale)}</span></td>
      <td>{self ? <OwnStatus active={user.is_active} /> : <StatusSwitch user={user} onAction={onAction} />}</td>
      <td><SignInBadge user={user} t={t} /></td>
      <td className="users-number">{user.sample_count}</td>
      <td><time dateTime={user.created_at}>{formatDate(user.created_at)}</time></td>
      <td><RowActions user={user} self={self} onAction={onAction} /></td>
    </tr>
  )
}

function UsersPagination({ criteria, page, pages, pageSize, updating, onSize }: {
  criteria: URLSearchParams; page: number; pages: number; pageSize: number; updating: boolean; onSize: (size: string) => void
}) {
  const { locale } = useLocale()
  const t = usersCopy[locale]
  return (
    <nav aria-label={t.page} className="ws-pagination">
      <div className="ms-auto flex flex-wrap items-center gap-2">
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

export function UsersTable({ rows, criteria, page, pages, pageSize, updating, selfId, onAction, onSize }: {
  rows: readonly ManagedUser[]; criteria: URLSearchParams; page: number; pages: number; pageSize: number
  updating: boolean; selfId: number; onAction: OnAction; onSize: (size: string) => void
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
              <th scope="col">{t.user}</th>
              <th scope="col">{t.role}</th>
              <th scope="col">{t.status}</th>
              <th scope="col">{t.signInState}</th>
              <th scope="col">{t.samples}</th>
              <th scope="col">{t.memberSince}</th>
              <th scope="col">{t.actions}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((user) => <UserRow key={user.id} user={user} self={user.id === selfId} onAction={onAction} />)}
          </tbody>
        </table>
      </section>
      <UsersPagination criteria={criteria} page={page} pages={pages} pageSize={pageSize} updating={updating} onSize={onSize} />
    </div>
  )
}
