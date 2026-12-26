import { useEffect, useId, useRef, useState, type KeyboardEvent, type MouseEvent, type RefObject } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { useLocale } from '../../shared/i18n/locale'
import { DateField } from '../../shared/ui/DateField'
import { useSentFilters } from '../../shared/ui/useSentFilters'
import { getPersonName } from './auditApi'
import { auditCopy, auditGroupCopy } from './auditCopy'
import { auditGroups, toggleGroup, withDate, withFilters } from './auditCriteria'

type FilterProps = { criteria: URLSearchParams; onChange: (next: URLSearchParams) => void }
/** `onRemoved` is called when the pressed control goes away, so focus can be put somewhere that stays. */
type RemovableProps = FilterProps & { token: string; onRemoved: () => void }

function Chip({ label, value, onRemove }: { label: string; value: string; onRemove: () => void }) {
  const { locale } = useLocale()
  return (
    <button type="button" className="ws-pill audit-chip" onClick={onRemove}>
      <span>{label}: {value}</span>
      <span aria-hidden="true">×</span>
      <span className="sr-only">{auditCopy[locale].remove}</span>
    </button>
  )
}

/** The person filter arrives from a user row, so it is shown by name and can only be removed. */
function PersonChip({ id, token, onRemove }: { id: string; token: string; onRemove: () => void }) {
  const { locale } = useLocale()
  const t = auditCopy[locale]
  const person = useQuery({ queryKey: ['audit-person', id], queryFn: ({ signal }) => getPersonName(id, token, signal) })
  const fallback = person.isError ? `${t.unknownPerson} (#${id})` : `#${id}`
  return <Chip label={t.person} value={person.data ?? fallback} onRemove={onRemove} />
}

function Chips({ criteria, token, onChange, onRemoved }: RemovableProps) {
  const { locale } = useLocale()
  const person = criteria.get('user_id')
  // A sample shows in its own box; any other item has no box, so it gets a chip.
  const other = criteria.get('resource_type') === 'user' ? criteria.get('resource_id') : null
  function remove(change: Readonly<Record<string, string>>) {
    onRemoved()
    onChange(withFilters(criteria, change))
  }
  return (
    <>
      {person && <PersonChip id={person} token={token} onRemove={() => remove({ user_id: '' })} />}
      {other && (
        <Chip label={auditCopy[locale].item} value={auditCopy[locale].userNumber.replace('{id}', other)}
          onRemove={() => remove({ resource_type: '', resource_id: '' })} />
      )}
    </>
  )
}

const sampleOf = (criteria: URLSearchParams) => (criteria.get('resource_type') === 'sample' && criteria.get('resource_id')) || ''

/** Committed on Enter or when focus leaves, but not when "Clear filters" takes it (`clearingRef`). */
function SampleBox({ draft, onDraft, criteria, onChange, clearingRef }: FilterProps & {
  draft: string; onDraft: (text: string) => void; clearingRef: RefObject<boolean>
}) {
  const { locale } = useLocale()
  const t = auditCopy[locale]

  function commit() {
    const id = draft.trim()
    onDraft(id)
    if (id !== sampleOf(criteria)) onChange(withFilters(criteria, { resource_type: id ? 'sample' : '', resource_id: id }))
  }

  function enter(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') commit()
  }

  function leave() {
    if (!clearingRef.current) commit()
  }

  return (
    <label className="audit-filter">
      <span>{t.sampleId}</span>
      <input className="ws-field" name="sample_id" maxLength={128} value={draft} autoComplete="off" title={t.sampleIdHint}
        onChange={(event) => onDraft(event.currentTarget.value)} onKeyDown={enter}
        onFocus={() => { clearingRef.current = false }} onBlur={leave} />
    </label>
  )
}

/** Asks the filter panel to take focus: the control that was used (a chip or "Clear filters") is gone afterwards. */
function useFocusRequest(request: number) {
  const panel = useRef<HTMLElement>(null)
  useEffect(() => {
    if (request > 0) panel.current?.focus()
  }, [request])
  return panel
}

export function AuditFilters({ criteria, token, onChange, onRemoved, focusRequest }: RemovableProps & { focusRequest: number }) {
  const { locale } = useLocale()
  const t = auditCopy[locale]
  const headingId = useId()
  const panel = useFocusRequest(focusRequest)
  const [draft, setDraft] = useState(sampleOf(criteria))
  const [shown, send] = useSentFilters(criteria, (outside) => setDraft(sampleOf(outside)))
  const clearingRef = useRef(false)

  const change = (next: URLSearchParams) => send(next, () => onChange(next))
  function clear(event: MouseEvent) {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return // opens elsewhere; this page keeps its filters
    clearingRef.current = true
    onRemoved()
  }

  const chosen = new Set(shown.getAll('group'))
  return (
    <section ref={panel} tabIndex={-1} aria-labelledby={headingId} className="ws-surface audit-filters">
      <h2 id={headingId} className="sr-only">{t.filtersHeading}</h2>
      <fieldset className="audit-groups">
        <legend>{t.groupsLegend}</legend>
        {auditGroups.map((group) => (
          <label key={group}>
            <input type="checkbox" checked={chosen.has(group)} onChange={() => change(toggleGroup(shown, group))} />
            {auditGroupCopy[locale][group]}
          </label>
        ))}
      </fieldset>
      <div className="audit-fields">
        {(['date_from', 'date_to'] as const).map((field) => (
          <DateField key={field} name={field} className="audit-filter" label={field === 'date_from' ? t.dateFrom : t.dateTo} calendarLabel={t.openCalendar}
            value={shown.get(field) ?? ''} onChange={(value) => change(withDate(shown, field, value))} />
        ))}
        <SampleBox draft={draft} onDraft={setDraft} criteria={shown} onChange={change} clearingRef={clearingRef} />
      </div>
      <div className="audit-chips">
        <Chips criteria={shown} token={token} onChange={change} onRemoved={onRemoved} />
        {shown.size > 0 && (
          // The press leaves the focus in the sample box, so only a finished click takes it away, and the box knows why.
          <Link to="/audit" className="audit-clear" onMouseDown={(event) => event.preventDefault()} onClick={clear}>{t.clear}</Link>
        )}
      </div>
    </section>
  )
}
