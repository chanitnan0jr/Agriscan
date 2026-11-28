import { useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Calendar as CalendarIcon, ChevronDown, Filter, X } from 'lucide-react'
import { Link } from 'react-router'
import { useLocale } from '../../shared/i18n/locale'
import { dashboardCopy } from './copy'
import type { DashboardSections } from './dashboardApi'
import { parseDashboardCriteria, type DashboardCriteria } from './dashboardCriteria'

type FilterOptions = DashboardSections['filter_options']
const selects = [
  ['sub_type', 'commodities'], ['region', 'regions'], ['province', 'provinces'],
] as const
const emptyOptions: readonly string[] = []
const control = 'flex min-h-11 cursor-pointer items-center gap-2 rounded-full border border-gfs-maroon/20 bg-white/80 px-4 py-2 text-xs font-bold sm:px-5 text-gfs-text-primary hover:bg-gfs-maroon/5 dark:bg-slate-900/80 dark:text-white'
const quarterEnds = ['03-31', '06-30', '09-30', '12-31']

export function DashboardFilters({ criteria, options, onApply, actions }: {
  criteria: DashboardCriteria
  options?: FilterOptions | undefined
  actions?: ReactNode
  onApply: (query: string) => void
}) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const [invalid, setInvalid] = useState(false)
  const [datesOpen, setDatesOpen] = useState(false)

  function apply(changes: Partial<DashboardCriteria>) {
    const next = parseDashboardCriteria(new URLSearchParams({ ...criteria, ...changes }))
    setInvalid(!next.valid)
    if (!next.valid) return false
    onApply(next.query)
    setDatesOpen(false)
    return true
  }

  return (
    <section aria-label={t.filterTitle} className="dashboard-filter-bar relative z-10 w-full rounded-2xl border border-gfs-maroon/15 bg-white/90 px-4 py-4 font-sans shadow-gfs-card backdrop-blur-xl sm:px-6 dark:border-white/10 dark:bg-slate-900/90">
      <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
        <div className="flex shrink-0 items-center gap-3">
          <span className="rounded-xl bg-gfs-maroon/10 p-2 text-gfs-maroon dark:bg-gfs-gold/15 dark:text-gfs-gold"><Filter className="size-4" /></span>
          <span className="text-base font-bold tracking-tight text-gfs-maroon dark:text-white">{t.filterTitle}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <DateFilter criteria={criteria} open={datesOpen} invalid={invalid} onToggle={(open) => { setInvalid(false); setDatesOpen(open) }} onApply={apply} />
          {selects.map(([field, list]) => <FilterSelect key={field} label={t[field]} value={criteria[field]}
            options={options?.[list] ?? emptyOptions} onChange={(value) => apply({ [field]: value })} />)}
          <QuarterFilter range={options?.date_range} criteria={criteria} onApply={apply} />
          {actions}
          {Object.values(criteria).some(Boolean) && (
            <Link to="/dashboard" aria-label={t.clear} title={t.clear} className={control}
              onClick={() => { setDatesOpen(false); setInvalid(false) }}>
              <X className="size-4 text-gfs-maroon dark:text-gfs-gold" />{t.clear}
            </Link>
          )}
        </div>
      </div>
    </section>
  )
}

function DateFilter({ criteria, open, invalid, onToggle, onApply }: {
  criteria: DashboardCriteria
  open: boolean
  invalid: boolean
  onToggle: (open: boolean) => void
  onApply: (changes: Partial<DashboardCriteria>) => boolean
}) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const button = useRef<HTMLButtonElement>(null)
  const value = criteria.from || criteria.to ? (criteria.from || '…') + ' – ' + (criteria.to || '…') : t.reset

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const from = data.get('from')
    const to = data.get('to')
    if (typeof from === 'string' && typeof to === 'string' && onApply({ from, to })) button.current?.focus()
  }

  return (
    <div role="presentation" className="relative"
      onBlur={({ currentTarget, relatedTarget }) => {
        if (open && !currentTarget.contains(relatedTarget)) onToggle(false)
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !open) return
        onToggle(false)
        button.current?.focus()
      }}>
      <button ref={button} type="button" className={control} aria-label={t.dateRange}
        aria-describedby="dashboard-date-value" aria-controls="dashboard-date-options"
        aria-expanded={open} onClick={() => onToggle(!open)}>
        <CalendarIcon className="size-3.5 text-gfs-maroon dark:text-gfs-gold" />
        <span id="dashboard-date-value">{value}</span>
      </button>
      {open && (
        <form key={criteria.from + '/' + criteria.to} id="dashboard-date-options" aria-label={t.dateRange} onSubmit={submit}
          className="absolute start-0 top-full z-10 mt-2 grid w-56 gap-2 rounded-gfs-card border border-gfs-maroon/20 bg-surface p-3 shadow-gfs-card">
          <label className="grid gap-1 text-xs font-bold">{t.from}<input ref={focusDateInput} type="date" name="from" defaultValue={criteria.from} className="dash-control" /></label>
          <label className="grid gap-1 text-xs font-bold">{t.to}<input type="date" name="to" defaultValue={criteria.to} className="dash-control" /></label>
          {invalid && <p role="alert" className="text-xs text-danger">{t.invalidDates}</p>}
          <button type="submit" className="dash-control dash-primary">{t.apply}</button>
        </form>
      )}
    </div>
  )
}

function focusDateInput(input: HTMLInputElement | null) {
  input?.focus()
}

function FilterSelect({ label, value, options, onChange }: {
  label: string
  value: string
  options: readonly string[]
  onChange: (value: string) => void
}) {
  const choices = value && !options.includes(value) ? [value, ...options] : options
  return (
    <div className="relative min-w-0">
      <select aria-label={label} className={control + ' max-w-44 appearance-none pe-9'} value={value} onChange={(event) => onChange(event.currentTarget.value)}>
        <option value="">{label}</option>
        {choices.map((item) => <option key={item} value={item}>{item}</option>)}
      </select>
      <ChevronDown aria-hidden="true" className="pointer-events-none absolute end-4 top-1/2 size-3 -translate-y-1/2 text-gfs-maroon dark:text-gfs-gold" />
    </div>
  )
}

function QuarterFilter({ range, criteria, onApply }: {
  range: FilterOptions['date_range'] | undefined
  criteria: DashboardCriteria
  onApply: (changes: Partial<DashboardCriteria>) => boolean
}) {
  const { locale } = useLocale()
  const quarters = useMemo(() => availableQuarters(range), [range])
  if (quarters.length === 0) return null
  const selected = quarters.find(({ from, to }) => criteria.from === from && criteria.to === to)
  return <FilterSelect label={dashboardCopy[locale].quarter} value={selected?.label ?? ''} options={quarters.map(({ label }) => label)}
    onChange={(label) => {
      const quarter = quarters.find((item) => item.label === label)
      onApply({ from: quarter?.from ?? '', to: quarter?.to ?? '' })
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
