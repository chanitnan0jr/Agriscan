import { useMemo, useState } from 'react'
import { Calendar as CalendarIcon, Filter, X } from 'lucide-react'
import { Link } from 'react-router'
import { useLocale } from '../../shared/i18n/locale'
import { formatDate } from '../../shared/i18n/date'
import { DateField } from '../../shared/ui/DateField'
import { Disclosure } from '../../shared/ui/Disclosure'
import { dashboardCopy } from './copy'
import type { DashboardSections } from './dashboardApi'
import { criteriaParams, hasCriteria, parseDashboardCriteria, type DashboardCriteria } from './dashboardCriteria'

type FilterOptions = DashboardSections['filter_options']
type Dates = Pick<DashboardCriteria, 'from' | 'to'>
type Change = (changes: Partial<DashboardCriteria>) => void
// Province has no pill (legacy parity); it is still set by clicking the map and kept in the URL.
const multiSelects = [['sub_type', 'commodities'], ['region', 'regions']] as const
const emptyOptions: readonly string[] = []
const quarterEnds = ['03-31', '06-30', '09-30', '12-31']
const pill = 'db-pill'

/** Filters apply as soon as they change. Only the two date fields keep a draft, so a half-typed or inverted range stays visible. */
export function DashboardFilters({ criteria, options, onApply }: {
  criteria: DashboardCriteria
  options?: FilterOptions | undefined
  onApply: (query: string) => void
}) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const appliedDates = criteria.from + '|' + criteria.to
  const [seen, setSeen] = useState(appliedDates)
  const [draft, setDraft] = useState<Dates>({ from: criteria.from, to: criteria.to })
  const [invalid, setInvalid] = useState(false)
  if (seen !== appliedDates) {
    setSeen(appliedDates)
    setDraft({ from: criteria.from, to: criteria.to })
    setInvalid(false)
  }

  const apply: Change = (changes) => {
    const next = parseDashboardCriteria(criteriaParams({ ...criteria, ...draft, ...changes }))
    setInvalid(!next.valid)
    if (next.valid) onApply(next.query)
  }
  const changeDates: Change = (changes) => {
    setDraft((current) => ({ ...current, ...changes }))
    apply(changes)
  }

  return (
    <form aria-label={t.filterTitle} onSubmit={(event) => event.preventDefault()} className="db-card db-filters">
      <div className="db-filters-title">
        <span className="db-chip"><Filter aria-hidden="true" className="size-4" /></span>
        <span>{t.filterTitle}</span>
      </div>
      <div className="db-filters-pills">
        <DateFilter draft={draft} applied={criteria} onChange={changeDates} />
        {multiSelects.map(([field, list]) => <MultiChoiceFilter key={field} name={field} label={t[field]} value={criteria[field]}
          options={options?.[list] ?? emptyOptions} onChange={(value) => apply({ [field]: value })} />)}
        <QuarterFilter range={options?.date_range} draft={draft} onChange={changeDates} />
        {hasCriteria(criteria) && (
          <Link to="/dashboard" className={`ws-control ${pill}`}><X aria-hidden="true" className="size-4" />{t.clear}</Link>
        )}
      </div>
      {criteria.province.length > 0 && (
        <ul aria-label={t.selectedProvinces} className="db-chips">
          {criteria.province.map((name) => (
            <li key={name} className="db-tag">
              {name}
              <button type="button" aria-label={t.removeFilter.replace('{x}', name)}
                onClick={() => apply({ province: criteria.province.filter((item) => item !== name) })}>
                <X aria-hidden="true" className="size-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {invalid && <p role="alert" className="db-filters-alert">{t.invalidDates}</p>}
    </form>
  )
}

function DateFilter({ draft, applied, onChange }: { draft: Dates; applied: DashboardCriteria; onChange: Change }) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const value = applied.from || applied.to ? (applied.from ? formatDate(applied.from) : '…') + ' — ' + (applied.to ? formatDate(applied.to) : '…') : t.reset
  return (
    <Disclosure label={t.dateRange} className="db-date" triggerClassName={pill} icon={<>
      <CalendarIcon aria-hidden="true" className="size-4 text-brand" />{value}<span aria-hidden="true" className="ws-chevron" />
    </>}>
      <div className="db-date-popover">
        <DateField className="db-date-field" label={t.from} name="from" value={draft.from} calendarLabel={t.openCalendar}
          onChange={(from) => onChange({ from })} />
        <DateField className="db-date-field" label={t.to} name="to" value={draft.to} calendarLabel={t.openCalendar}
          onChange={(to) => onChange({ to })} />
      </div>
    </Disclosure>
  )
}

/** Checkboxes plus an All action; every tick applies at once and the popover stays open. */
function MultiChoiceFilter({ name, label, value, options, onChange }: {
  name: string
  label: string
  value: readonly string[]
  options: readonly string[]
  onChange: (value: string[]) => void
}) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const choices = [...value.filter((item) => !options.includes(item)), ...options]
  const toggle = (item: string, on: boolean) => onChange(on ? [...value, item] : value.filter((current) => current !== item))
  return (
    <Disclosure label={`${t.filterBy} ${label}`} triggerClassName={pill} icon={<>
      {value.length === 1 ? value[0] : label}
      {value.length > 1 && <span className="db-count">{value.length}</span>}
      <span aria-hidden="true" className="ws-chevron" />
    </>}>
      <fieldset className="db-options">
        <legend className="sr-only">{label}</legend>
        <label>
          <input type="checkbox" checked={value.length === 0} onChange={() => onChange([])} />
          {t.all}
        </label>
        {choices.map((item) => (
          <label key={item}>
            <input type="checkbox" name={name} value={item} checked={value.includes(item)} onChange={(event) => toggle(item, event.currentTarget.checked)} />
            {item}
          </label>
        ))}
      </fieldset>
    </Disclosure>
  )
}

/** A single radio choice that closes the popover on pick. */
function ChoiceFilter({ name, label, value, options, onChange }: {
  name: string
  label: string
  value: string
  options: readonly string[]
  onChange: (value: string) => void
}) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  return (
    <Disclosure label={`${t.filterBy} ${label}`} triggerClassName={pill}
      icon={<>{value || label}<span aria-hidden="true" className="ws-chevron" /></>}>
      <fieldset className="db-options">
        <legend className="sr-only">{label}</legend>
        {[['', t.all], ...options.map((item) => [item, item])].map(([item, text]) => (
          <label key={item}>
            <input type="radio" name={name} value={item} checked={value === item} onChange={(event) => {
              const details = event.currentTarget.closest('details') as HTMLDetailsElement
              details.removeAttribute('open')
              details.querySelector('summary')?.focus()
              onChange(item as string)
            }} />
            {text}
          </label>
        ))}
      </fieldset>
    </Disclosure>
  )
}

function QuarterFilter({ range, draft, onChange }: { range: FilterOptions['date_range'] | undefined; draft: Dates; onChange: Change }) {
  const { locale } = useLocale()
  const quarters = useMemo(() => availableQuarters(range), [range])
  if (quarters.length === 0) return null
  const selected = quarters.find(({ from, to }) => draft.from === from && draft.to === to)
  return <ChoiceFilter name="quarter" label={dashboardCopy[locale].quarter} value={selected?.label ?? ''} options={quarters.map(({ label }) => label)}
    onChange={(label) => {
      const quarter = quarters.find((item) => item.label === label)
      onChange({ from: quarter?.from ?? '', to: quarter?.to ?? '' })
    }} />
}

function availableQuarters(range: FilterOptions['date_range'] | undefined) {
  if (!range) return []
  const quarters: { label: string; from: string; to: string }[] = []
  const first = Number(range.from.slice(0, 4))
  const last = Number(range.to.slice(0, 4))
  for (let year = last; year >= first; year--) {
    quarterEnds.forEach((end, index) => {
      const from = String(year).padStart(4, '0') + '-' + String(index * 3 + 1).padStart(2, '0') + '-01'
      const to = String(year).padStart(4, '0') + '-' + end
      if (from <= range.to && to >= range.from) quarters.push({ label: year + ' Q' + (index + 1), from, to })
    })
  }
  return quarters
}
