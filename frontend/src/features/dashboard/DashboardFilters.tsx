import { useMemo, useState, type FormEvent } from 'react'
import { Calendar as CalendarIcon, X } from 'lucide-react'
import { Link } from 'react-router'
import { useLocale } from '../../shared/i18n/locale'
import { formatDate } from '../../shared/i18n/date'
import { DateField } from '../../shared/ui/DateField'
import { Disclosure } from '../../shared/ui/Disclosure'
import { dashboardCopy } from './copy'
import type { DashboardSections } from './dashboardApi'
import { parseDashboardCriteria, type DashboardCriteria } from './dashboardCriteria'

type FilterOptions = DashboardSections['filter_options']
const selects = [
  ['sub_type', 'commodities'], ['region', 'regions'], ['province', 'provinces'],
] as const
const emptyOptions: readonly string[] = []
const quarterEnds = ['03-31', '06-30', '09-30', '12-31']

/** Applied criteria come from the URL; the draft is remounted whenever they change (map, ranking, clear). */
export function DashboardFilters({ criteria, options, onApply }: {
  criteria: DashboardCriteria
  options?: FilterOptions | undefined
  onApply: (query: string) => void
}) {
  return <FilterBar key={JSON.stringify(criteria)} criteria={criteria} options={options} onApply={onApply} />
}

function FilterBar({ criteria, options, onApply }: {
  criteria: DashboardCriteria
  options?: FilterOptions | undefined
  onApply: (query: string) => void
}) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const [draft, setDraft] = useState(criteria)
  const [invalid, setInvalid] = useState(false)
  const change = (changes: Partial<DashboardCriteria>) => { setInvalid(false); setDraft((current) => ({ ...current, ...changes })) }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const next = parseDashboardCriteria(new URLSearchParams(draft))
    setInvalid(!next.valid)
    if (next.valid) onApply(next.query)
  }

  return (
    <form aria-label={t.filterTitle} onSubmit={submit} className="ws-surface ws-toolbar dash-filters">
      <DateFilter draft={draft} applied={criteria} onChange={change} />
      {selects.map(([field, list]) => <FilterSelect key={field} label={t[field]} value={draft[field]}
        options={options?.[list] ?? emptyOptions} onChange={(value) => change({ [field]: value })} />)}
      <QuarterFilter range={options?.date_range} draft={draft} onChange={change} />
      <button type="submit" className="ws-control ws-primary">{t.apply}</button>
      {Object.values(criteria).some(Boolean) && (
        <Link to="/dashboard" className="ws-control"><X aria-hidden="true" className="size-4" />{t.clear}</Link>
      )}
      {invalid && <p role="alert" className="w-full px-1 text-danger">{t.invalidDates}</p>}
    </form>
  )
}

function DateFilter({ draft, applied, onChange }: {
  draft: DashboardCriteria
  applied: DashboardCriteria
  onChange: (changes: Partial<DashboardCriteria>) => void
}) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const value = applied.from || applied.to ? (applied.from ? formatDate(applied.from) : '…') + ' – ' + (applied.to ? formatDate(applied.to) : '…') : t.reset
  return (
    <Disclosure label={t.dateRange} className="dash-date" icon={<>
      <CalendarIcon aria-hidden="true" className="size-4" />{value}<span aria-hidden="true" className="ws-chevron" />
    </>}>
      <div className="dash-date-popover">
        <DateField className="dash-date-field" label={t.from} name="from" value={draft.from} calendarLabel={t.openCalendar}
          onChange={(from) => onChange({ from })} />
        <DateField className="dash-date-field" label={t.to} name="to" value={draft.to} calendarLabel={t.openCalendar}
          onChange={(to) => onChange({ to })} />
      </div>
    </Disclosure>
  )
}

function FilterSelect({ label, value, options, onChange }: {
  label: string
  value: string
  options: readonly string[]
  onChange: (value: string) => void
}) {
  const choices = value && !options.includes(value) ? [value, ...options] : options
  return (
    <select aria-label={label} className="ws-control" value={value} onChange={(event) => onChange(event.currentTarget.value)}>
      <option value="">{label}</option>
      {choices.map((item) => <option key={item} value={item}>{item}</option>)}
    </select>
  )
}

function QuarterFilter({ range, draft, onChange }: {
  range: FilterOptions['date_range'] | undefined
  draft: DashboardCriteria
  onChange: (changes: Partial<DashboardCriteria>) => void
}) {
  const { locale } = useLocale()
  const quarters = useMemo(() => availableQuarters(range), [range])
  if (quarters.length === 0) return null
  const selected = quarters.find(({ from, to }) => draft.from === from && draft.to === to)
  return <FilterSelect label={dashboardCopy[locale].quarter} value={selected?.label ?? ''} options={quarters.map(({ label }) => label)}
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
