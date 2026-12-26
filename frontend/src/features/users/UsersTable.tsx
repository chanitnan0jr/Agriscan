import { AlertTriangle, ChevronLeft, ChevronRight, History, KeyRound, Lock, Pencil, Trash2 } from 'lucide-react'
import { Link } from 'react-router'
import { formatDate } from '../../shared/i18n/date'
import { fillTemplate, roleLabel, useLocale } from '../../shared/i18n/locale'
import { initials } from './initials'
import { userRoles, type ManagedUser } from './usersApi'
import { usersCopy, type UsersText } from './usersCopy'
import { userPageSizes, userPageUrl } from './usersCriteria'

export type RowAction = 'edit' | 'reset' | 'deactivate' | 'reactivate' | 'delete'
type OnAction = (action: RowAction, user: ManagedUser) => void

function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" className="size-4 shrink-0" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.1H42V20H24v8h11.3C33.6 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.6-.4-3.9z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.1H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.9z" />
    </svg>
  )
}

/** How this person signs in right now. With neither a password nor Google they cannot, so it offers a quick reset. */
function SignInMethod({ user, self, t, onAction }: { user: ManagedUser; self: boolean; t: UsersText; onAction: OnAction }) {
  if (user.must_change_password) {
    return (
      <span className="users-signin" data-state="pending">
        <KeyRound aria-hidden="true" className="size-4 text-warning" />
        <span>{t.signInPending}</span>
      </span>
    )
  }
  if (user.google_linked && user.has_password) {
    return (
      <span className="users-signin">
        <GoogleMark />
        <span className="sr-only">{t.signInGoogle}</span>
        <span className="users-signin-plus" aria-hidden="true">+</span>
        <Lock aria-hidden="true" className="size-4 text-muted" />
        <span>{t.signInPassword}</span>
      </span>
    )
  }
  if (user.google_linked) {
    return (
      <span className="users-signin">
        <GoogleMark />
        <span>{t.signInGoogle}</span>
      </span>
    )
  }
  if (user.has_password) {
    return (
      <span className="users-signin">
        <Lock aria-hidden="true" className="size-4 text-muted" />
        <span>{t.signInPassword}</span>
      </span>
    )
  }
  return (
    <div className="users-signin-none">
      <AlertTriangle aria-hidden="true" className="size-4 shrink-0 text-warning" />
      <div>
        <span className="users-signin-none-title">{t.signInNone}</span>
        {self
          ? <span className="users-signin-hint">{t.signInNoneHint}</span>
          : <button type="button" className="users-signin-reset" onClick={() => onAction('reset', user)}>{t.resetPassword}</button>}
      </div>
    </div>
  )
}

function RowActions({ user, self, onAction }: { user: ManagedUser; self: boolean; onAction: OnAction }) {
  const { locale } = useLocale()
  const t = usersCopy[locale]
  return (
    <div className="users-actions">
      <button type="button" className="users-icon-btn" aria-label={`${t.edit} · ${user.name}`} title={t.edit} onClick={() => onAction('edit', user)}>
        <Pencil aria-hidden="true" className="size-4" />
      </button>
      {self ? (
        <Link to="/account" className="users-my-account">
          <Lock aria-hidden="true" className="size-3.5" />
          <span>{t.myAccount}</span>
        </Link>
      ) : (
        <button type="button" className="users-icon-btn" aria-label={`${t.resetPassword} · ${user.name}`} title={t.resetPassword} onClick={() => onAction('reset', user)}>
          <KeyRound aria-hidden="true" className="size-4" />
        </button>
      )}
      <Link to={`/audit?user_id=${user.id}`} className="users-icon-btn" aria-label={`${t.viewActivity} · ${user.name}`} title={t.viewActivity}>
        <History aria-hidden="true" className="size-4" />
      </Link>
      {!self && user.deletable && (
        <button type="button" className="users-icon-btn users-icon-btn-danger" aria-label={`${t.delete} · ${user.name}`} title={t.delete} onClick={() => onAction('delete', user)}>
          <Trash2 aria-hidden="true" className="size-4" />
        </button>
      )}
    </div>
  )
}

/** Pill toggle switch for account status. Your own row is locked; other rows ask for confirmation before changing. */
function StatusToggle({ user, self, onAction }: { user: ManagedUser; self: boolean; onAction: OnAction }) {
  const { locale } = useLocale()
  const t = usersCopy[locale]
  return (
    <button
      type="button"
      role="switch"
      aria-checked={user.is_active}
      disabled={self}
      aria-label={fillTemplate(t.statusGroup, { name: user.name })}
      title={t.statusLabels[user.is_active ? 'active' : 'inactive']}
      className="users-toggle"
      onClick={() => onAction(user.is_active ? 'deactivate' : 'reactivate', user)}
    >
      <span className="users-toggle-thumb" aria-hidden="true" />
    </button>
  )
}

function Identity({ user, self }: { user: ManagedUser; self: boolean }) {
  const { locale } = useLocale()
  const t = usersCopy[locale]
  return (
    <div className="users-identity">
      <span className="users-avatar" data-active={user.is_active} aria-hidden="true">{initials(user.name)}</span>
      <div className="min-w-0">
        <span className="users-name">
          <span>{user.name}</span>
          {self && <span className="users-you-badge">{t.yourAccount}</span>}
        </span>
        <span className="users-email">{user.email}</span>
      </div>
    </div>
  )
}

function UserRow({ user, self, onAction }: { user: ManagedUser; self: boolean; onAction: OnAction }) {
  const { locale } = useLocale()
  const t = usersCopy[locale]
  const roleKind = userRoles.find((role) => role !== 'researcher' && role === user.role) ?? 'default'
  return (
    <tr>
      <th scope="row"><Identity user={user} self={self} /></th>
      <td><span className="users-role-badge" data-role={roleKind}>{roleLabel(user.role, locale)}</span></td>
      <td><StatusToggle user={user} self={self} onAction={onAction} /></td>
      <td><SignInMethod user={user} self={self} t={t} onAction={onAction} /></td>
      <td className="users-number">{user.sample_count}</td>
      <td className="users-date"><time dateTime={user.created_at}>{formatDate(user.created_at)}</time></td>
      <td className="users-actions-cell"><RowActions user={user} self={self} onAction={onAction} /></td>
    </tr>
  )
}

function visiblePages(page: number, pages: number): readonly (number | 'gap-start' | 'gap-end')[] {
  if (pages <= 5) return Array.from({ length: pages }, (_, i) => i + 1)
  if (page <= 3) return [1, 2, 3, 'gap-end', pages]
  if (page >= pages - 2) return [1, 'gap-start', pages - 2, pages - 1, pages]
  return [1, 'gap-start', page, 'gap-end', pages]
}

function UsersPagination({ criteria, shown, total, page, pages, pageSize, updating, onSize }: {
  criteria: URLSearchParams; shown: number; total: number; page: number; pages: number; pageSize: number
  updating: boolean; onSize: (size: string) => void
}) {
  const { locale } = useLocale()
  const t = usersCopy[locale]
  const start = (page - 1) * pageSize + 1
  const end = start + shown - 1
  const items = visiblePages(page, pages)

  return (
    <footer className="users-pagination">
      <output className="users-range">
        {updating ? t.updating : fillTemplate(t.showingRange, { start: String(start), end: String(end), total: String(total) })}
      </output>
      <div className="users-pagination-controls">
        <label className="users-page-size-label">
          <span>{t.rowsPerPage}</span>
          <select className="users-page-size" value={pageSize} onChange={(event) => onSize(event.currentTarget.value)}>
            {userPageSizes.map((size) => <option key={size} value={size}>{size}</option>)}
          </select>
        </label>
        <nav aria-label={t.page} className="users-pager">
          {!updating && page > 1 ? (
            <Link className="users-page-btn" to={userPageUrl(criteria, page - 1)} aria-label={t.previous} title={t.previous}>
              <ChevronLeft aria-hidden="true" className="size-4" />
            </Link>
          ) : (
            <span className="users-page-btn" data-disabled="true" aria-hidden="true"><ChevronLeft className="size-4" /></span>
          )}
          {items.map((item) => typeof item === 'string' ? (
            <span key={item} className="users-page-gap" aria-hidden="true">…</span>
          ) : item === page ? (
            <span key={item} className="users-page-btn" aria-current="page">{item}</span>
          ) : (
            <Link key={item} className="users-page-btn" to={userPageUrl(criteria, item)} aria-label={`${t.page} ${item}`}>{item}</Link>
          ))}
          {!updating && page < pages ? (
            <Link className="users-page-btn" to={userPageUrl(criteria, page + 1)} aria-label={t.next} title={t.next}>
              <ChevronRight aria-hidden="true" className="size-4" />
            </Link>
          ) : (
            <span className="users-page-btn" data-disabled="true" aria-hidden="true"><ChevronRight className="size-4" /></span>
          )}
        </nav>
      </div>
    </footer>
  )
}

export function UsersTable({ rows, criteria, total, page, pages, pageSize, updating, selfId, onAction, onSize }: {
  rows: readonly ManagedUser[]; criteria: URLSearchParams; total: number; page: number; pages: number; pageSize: number
  updating: boolean; selfId: number; onAction: OnAction; onSize: (size: string) => void
}) {
  const { locale } = useLocale()
  const t = usersCopy[locale]
  return (
    <div className="users-table-frame">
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
              <th scope="col" className="users-number">{t.samples}</th>
              <th scope="col">{t.memberSince}</th>
              <th scope="col">{t.actions}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((user) => <UserRow key={user.id} user={user} self={user.id === selfId} onAction={onAction} />)}
          </tbody>
        </table>
      </section>
      <UsersPagination criteria={criteria} shown={rows.length} total={total} page={page} pages={pages} pageSize={pageSize} updating={updating} onSize={onSize} />
    </div>
  )
}
