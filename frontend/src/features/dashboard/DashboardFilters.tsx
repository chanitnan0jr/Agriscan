import { useMemo, useRef, useState } from 'react'
import { Calendar as CalendarIcon, Filter, X } from 'lucide-react'
import { Link } from 'react-router'
import { useLocale } from '../../shared/i18n/locale'
import { formatDate } from '../../shared/i18n/date'
import { DateField } from '../../shared/ui/DateField'
import { Disclosure } from '../../shared/ui/Disclosure'
import { MultiChoice } from '../../shared/ui/MultiChoice'
import { useSentFilters } from '../../shared/ui/useSentFilters'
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

const datesOf = ({ from, to }: Dates): Dates => ({ from, to })
const accepted = (dates: Dates) => parseDashboardCriteria(new URLSearchParams(datesOf(dates))).valid

/**
 * Filters apply as soon as they change. Only the two date fields keep a draft: a range the wrong way round stays in them with a warning,
 * and until it is put right the other filters go on with the dates applied last.
 */
export function DashboardFilters({ criteria, valid, options, onApply }: {
  criteria: DashboardCriteria
  /** False when the address holds dates that cannot be used: the page itself says so then. */
  valid: boolean
  options?: FilterOptions | undefined
  onApply: (query: string) => void
}) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const [draft, setDraft] = useState(() => datesOf(criteria))
  const [resets, setResets] = useState(0) // a new key empties the date boxes of a text that is no date, which only they know
  const [badDate, setBadDate] = useState(false) // the date pop-up closed over a text that is no date, and its message with it
  const [params, send] = useSentFilters(criteriaParams(criteria), () => {
    setDraft(datesOf(criteria))
    setResets(resets + 1)
    setBadDate(false)
  })
  const shown = parseDashboardCriteria(params).criteria

  const apply: Change = (changes) => {
    const { query } = parseDashboardCriteria(criteriaParams({ ...shown, ...changes }))
    send(new URLSearchParams(query), () => onApply(query))
  }
  const changeDates: Change = (changes) => {
    const dates = { ...draft, ...changes }
    setDraft(dates)
    if (accepted(dates)) apply(dates)
  }
  const chooseQuarter: Change = (dates) => {
    setResets(resets + 1)
    setBadDate(false)
    changeDates(dates)
  }

  return (
    <form aria-label={t.filterTitle} onSubmit={(event) => event.preventDefault()} className="db-card db-filters">
      <div className="db-filters-title">
        <span className="db-chip"><Filter aria-hidden="true" className="size-4" /></span>
        <span>{t.filterTitle}</span>
      </div>
      <div className="db-filters-pills">
        <DateFilter resets={resets} draft={draft} applied={shown} onChange={changeDates} onBadDate={setBadDate} />
        {multiSelects.map(([field, list]) => <MultiChoice key={field} name={field} label={t[field]} triggerLabel={`${t.filterBy} ${t[field]}`}
          allLabel={t.all} limitNote={t.choiceLimit} searchLabel={t.choiceSearch} noMatch={t.choiceNoMatch} triggerClassName={pill} value={shown[field]} options={options?.[list] ?? emptyOptions}
          onChange={(update) => apply({ [field]: update(shown[field]) })} />)}
        <QuarterFilter range={options?.date_range} draft={draft} onChange={chooseQuarter} />
        {hasCriteria(shown) && (
          <Link to="/dashboard" className={`ws-control ${pill}`}><X aria-hidden="true" className="size-4" />{t.clear}</Link>
        )}
      </div>
      {shown.province.length > 0 && (
        <ul aria-label={t.selectedProvinces} className="db-chips">
          {shown.province.map((name) => (
            <li key={name} className="db-tag">
              {name}
              <button type="button" aria-label={t.removeFilter.replace('{x}', name)}
                onClick={() => apply({ province: shown.province.filter((item) => item !== name) })}>
                <X aria-hidden="true" className="size-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {((valid && !accepted(draft)) || badDate) && <p role="alert" className="db-filters-alert">{t.invalidDates}</p>}
    </form>
  )
}

function DateFilter({ resets, draft, applied, onChange, onBadDate }: {
  resets: number; draft: Dates; applied: DashboardCriteria; onChange: Change; onBadDate: (bad: boolean) => void
}) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const box = useRef<HTMLDivElement>(null)
  const value = applied.from || applied.to ? (applied.from ? formatDate(applied.from) : '…') + ' — ' + (applied.to ? formatDate(applied.to) : '…') : t.reset
  return (
    <Disclosure label={`${t.dateRange}: ${value}`} className="db-date" triggerClassName={pill} icon={<>
      <CalendarIcon aria-hidden="true" className="size-4 text-brand" />{value}<span aria-hidden="true" className="ws-chevron" />
    </>} onOpenChange={(open) => onBadDate(!open && box.current?.querySelector('input:invalid') != null)}>
      <div ref={box} className="db-date-popover">
        <DateField key={`from-${resets}`} className="db-date-field" label={t.from} name="from" value={draft.from} calendarLabel={t.openCalendar}
          onChange={(from) => onChange({ from })} />
        <DateField key={`to-${resets}`} className="db-date-field" label={t.to} name="to" value={draft.to} calendarLabel={t.openCalendar}
          onChange={(to) => onChange({ to })} />
      </div>
    </Disclosure>
  )
}

function closeChoicePopover(from: HTMLElement) {
  const details = from.closest('details') as HTMLDetailsElement
  details.querySelector('summary')?.focus()
  details.removeAttribute('open')
}

/** A single radio choice: arrow keys apply with the popover open; a pointer pick, Enter or Escape closes it and focuses the trigger. */
function ChoiceFilter({ name, label, value, options, onChange }: {
  name: string
  label: string
  value: string
  options: readonly string[]
  onChange: (value: string) => void
}) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const triggerLabel = `${t.filterBy} ${label}`
  // Arrow keys and Space send a click too, but no pointerdown before it: only a pick with the pointer closes the popover.
  const pointer = useRef(false)
  return (
    <Disclosure label={value ? `${triggerLabel}: ${value}` : triggerLabel} triggerClassName={pill}
      icon={<>{value || label}<span aria-hidden="true" className="ws-chevron" /></>}>
      <fieldset className="ws-choice-list">
        <legend className="sr-only">{label}</legend>
        {[['', t.all], ...options.map((item) => [item, item])].map(([item, text]) => (
          <label key={item} onPointerDown={() => { pointer.current = true }}>
            <input type="radio" name={name} value={item} checked={value === item} onChange={() => onChange(item as string)}
              onKeyDown={(event) => {
                pointer.current = false
                if (event.key !== 'Enter') return
                event.preventDefault()
                closeChoicePopover(event.currentTarget)
              }}
              onClick={(event) => {
                if (pointer.current) closeChoicePopover(event.currentTarget)
                pointer.current = false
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
