import { Search } from 'lucide-react'
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { Link } from 'react-router'
import { roleLabel, useLocale } from '../../shared/i18n/locale'
import { usersCopy } from './usersCopy'
import { userFilterFields } from './usersCriteria'
import { userRoles, userStatuses } from './usersApi'

const TEXT_DELAY = 350

type Change = Partial<Record<(typeof userFilterFields)[number], string>>

/** The search box's text: it follows the URL, and typing reaches the URL after a pause. */
function useSearchDraft(criteria: URLSearchParams, onChange: (next: URLSearchParams, replace: boolean) => void) {
  const timer = useRef<number | undefined>(undefined)
  const urlSearch = criteria.get('search') ?? ''
  const [seen, setSeen] = useState(urlSearch)
  const [draft, setDraft] = useState(urlSearch)
  // Back/forward or "clear" changed the URL's search: show it instead of the stale draft. The URL holds the trimmed text, so a
  // draft that only differs by spaces is the one being typed and must not be overwritten.
  if (seen !== urlSearch) {
    setSeen(urlSearch)
    if (draft.trim() !== urlSearch) setDraft(urlSearch)
  }
  // A pending search belongs to the filters it was typed under: drop it when they change (and on unmount).
  useEffect(() => () => window.clearTimeout(timer.current), [criteria])

  function commit(change: Change, replace: boolean) {
    window.clearTimeout(timer.current)
    const next = new URLSearchParams(criteria)
    for (const [field, raw] of Object.entries(change)) {
      const value = raw.trim()
      if (value) next.set(field, value)
      else next.delete(field)
    }
    next.delete('page')
    if (next.toString() !== criteria.toString()) onChange(next, replace)
  }

  function typing(value: string) {
    setDraft(value)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => commit({ search: value }, true), TEXT_DELAY)
  }

  function enter(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== 'Enter') return
    event.preventDefault()
    commit({ search: draft }, true)
  }

  return { draft, commit, typing, enter }
}

function FilterSelect({ name, label, value, all, options, onChange }: {
  name: string; label: string; value: string; all: string; options: readonly (readonly [string, string])[]; onChange: (value: string) => void
}) {
  return (
    <label className="users-filter-select">
      <span className="users-filter-label">{label}</span>
      <select name={name} className="ws-field" value={value} onChange={(event) => onChange(event.currentTarget.value)}>
        <option value="">{all}</option>
        {options.map(([option, text]) => <option key={option} value={option}>{text}</option>)}
      </select>
    </label>
  )
}

/** Search (debounced), role and status. Every change resets to page 1 and goes to the URL through `onChange`. */
export function UserFilters({ criteria, clearTo = null, onChange }: {
  criteria: URLSearchParams; clearTo?: string | null; onChange: (next: URLSearchParams, replace: boolean) => void
}) {
  const { locale } = useLocale()
  const t = usersCopy[locale]
  const headingId = useId()
  const { draft, commit, typing, enter } = useSearchDraft(criteria, onChange)
  return (
    <section aria-labelledby={headingId} className="users-filters">
      <h2 id={headingId} className="sr-only">{t.filtersHeading}</h2>
      <label className="users-filter-search">
        <span className="sr-only">{t.search}</span>
        <span className="users-search-box">
          <Search aria-hidden="true" className="size-4" />
          <input type="search" name="search" className="ws-field ws-field-search" placeholder={t.searchPlaceholder} value={draft} autoComplete="off"
            onChange={(event) => typing(event.currentTarget.value)} onKeyDown={enter} />
        </span>
      </label>
      <div className="users-filter-controls">
        <FilterSelect name="role" label={t.role} value={criteria.get('role') ?? ''} all={t.allRoles}
          options={userRoles.map((role) => [role, roleLabel(role, locale)] as const)} onChange={(role) => commit({ search: draft, role }, false)} />
        <FilterSelect name="status" label={t.status} value={criteria.get('status') ?? ''} all={t.allStatuses}
          options={userStatuses.map((status) => [status, t.statusLabels[status]] as const)} onChange={(status) => commit({ search: draft, status }, false)} />
        {clearTo && <Link to={clearTo} className="users-clear">{t.clear}</Link>}
      </div>
    </section>
  )
}
