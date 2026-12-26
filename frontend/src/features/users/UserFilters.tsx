import { Search } from 'lucide-react'
import { useEffect, useEffectEvent, useId, useState, type KeyboardEvent } from 'react'
import { Link } from 'react-router'
import { roleLabel, useLocale } from '../../shared/i18n/locale'
import { useSentFilters } from '../../shared/ui/useSentFilters'
import { usersCopy } from './usersCopy'
import { userFilterFields } from './usersCriteria'
import { userRoles, userStatuses } from './usersApi'

const TEXT_DELAY = 350

type Change = Partial<Record<(typeof userFilterFields)[number], string>>

const searchOf = (criteria: URLSearchParams) => criteria.get('search') ?? ''

/** The filters the form shows, and the search box's text, which is sent after a pause in typing. */
function useUserFilters(criteria: URLSearchParams, onChange: (next: URLSearchParams, replace: boolean) => void) {
  const [draft, setDraft] = useState(searchOf(criteria))
  const [shown, send] = useSentFilters(criteria, (outside) => setDraft(searchOf(outside)))

  function commit(change: Change, replace: boolean) {
    const next = new URLSearchParams(shown)
    for (const [field, raw] of Object.entries(change)) {
      const value = raw.trim()
      if (value) next.set(field, value)
      else next.delete(field)
    }
    next.delete('page')
    if (next.toString() === shown.toString()) return
    send(next, () => onChange(next, replace))
  }

  const search = useEffectEvent(() => commit({ search: draft }, true))
  // The filters hold the trimmed text, so a space at the end is no change.
  const unsent = draft.trim() !== searchOf(shown)
  useEffect(() => {
    if (!unsent) return
    const timer = window.setTimeout(search, TEXT_DELAY)
    return () => window.clearTimeout(timer)
  }, [draft, unsent])

  function enter(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== 'Enter') return
    event.preventDefault()
    commit({ search: draft }, true)
  }

  return { shown, draft, setDraft, commit, enter }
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
  const { shown, draft, setDraft, commit, enter } = useUserFilters(criteria, onChange)
  return (
    <section aria-labelledby={headingId} className="users-filters">
      <h2 id={headingId} className="sr-only">{t.filtersHeading}</h2>
      <label className="users-filter-search">
        <span className="sr-only">{t.search}</span>
        <span className="users-search-box">
          <Search aria-hidden="true" className="size-4" />
          <input type="search" name="search" className="ws-field ws-field-search" placeholder={t.searchPlaceholder} value={draft} autoComplete="off"
            onChange={(event) => setDraft(event.currentTarget.value)} onKeyDown={enter} />
        </span>
      </label>
      <div className="users-filter-controls">
        <FilterSelect name="role" label={t.role} value={shown.get('role') ?? ''} all={t.allRoles}
          options={userRoles.map((role) => [role, roleLabel(role, locale)] as const)} onChange={(role) => commit({ search: draft, role }, false)} />
        <FilterSelect name="status" label={t.status} value={shown.get('status') ?? ''} all={t.allStatuses}
          options={userStatuses.map((status) => [status, t.statusLabels[status]] as const)} onChange={(status) => commit({ search: draft, status }, false)} />
        {clearTo && <Link to={clearTo} className="users-clear">{t.clear}</Link>}
      </div>
    </section>
  )
}
