import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { useLocale } from '../../shared/i18n/locale'
import { DateField } from '../../shared/ui/DateField'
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

/** Committed on Enter or when focus leaves. The box stays mounted, keeping focus, and follows the URL when that changes. */
function SampleBox({ criteria, onChange }: FilterProps) {
  const { locale } = useLocale()
  const t = auditCopy[locale]
  const current = (criteria.get('resource_type') === 'sample' && criteria.get('resource_id')) || ''
  const [seen, setSeen] = useState(current)
  const [draft, setDraft] = useState(current)
  if (seen !== current) {
    setSeen(current)
    setDraft(current)
  }

  function commit() {
    const id = draft.trim()
    setDraft(id)
    if (id !== current) onChange(withFilters(criteria, { resource_type: id ? 'sample' : '', resource_id: id }))
  }

  function enter(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') commit()
  }

  return (
    <label className="audit-filter">
      <span>{t.sampleId}</span>
      <input className="ws-field" name="sample_id" maxLength={128} value={draft} autoComplete="off" title={t.sampleIdHint}
        onChange={(event) => setDraft(event.currentTarget.value)} onKeyDown={enter} onBlur={commit} />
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
  const chosen = new Set(criteria.getAll('group'))
  return (
    <section ref={panel} tabIndex={-1} aria-labelledby={headingId} className="ws-surface audit-filters">
      <h2 id={headingId} className="sr-only">{t.filtersHeading}</h2>
      <fieldset className="audit-groups">
        <legend>{t.groupsLegend}</legend>
        {auditGroups.map((group) => (
          <label key={group}>
            <input type="checkbox" checked={chosen.has(group)} onChange={() => onChange(toggleGroup(criteria, group))} />
            {auditGroupCopy[locale][group]}
          </label>
        ))}
      </fieldset>
      <div className="audit-fields">
        {(['date_from', 'date_to'] as const).map((field) => (
          <DateField key={field} name={field} className="audit-filter" label={field === 'date_from' ? t.dateFrom : t.dateTo} calendarLabel={t.openCalendar}
            value={criteria.get(field) ?? ''} onChange={(value) => onChange(withDate(criteria, field, value))} />
        ))}
        <SampleBox criteria={criteria} onChange={onChange} />
      </div>
      <div className="audit-chips">
        <Chips criteria={criteria} token={token} onChange={onChange} onRemoved={onRemoved} />
        {criteria.size > 0 && <Link to="/audit" className="audit-clear" onClick={onRemoved}>{t.clear}</Link>}
      </div>
    </section>
  )
}
