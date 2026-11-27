import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { useLocale } from '../../shared/i18n/locale'
import { dashboardCopy } from './copy'
import type { DashboardSections } from './dashboardApi'
import { dashboardFields, parseDashboardCriteria, type DashboardCriteria } from './dashboardCriteria'

type DashboardFiltersProps = {
  criteria: DashboardCriteria
  options?: DashboardSections['filter_options'] | undefined
  onApply: (query: string) => void
}

const selects = { region: 'regions', province: 'provinces', sub_type: 'commodities' } as const
const selectFields = ['region', 'province', 'sub_type'] as const
const dateFields = ['from', 'to'] as const
const emptyOptions: readonly string[] = []
const fieldClass = 'w-full min-h-10 rounded-md border border-brand/20 bg-surface px-2.5 text-sm font-normal text-body'

export function DashboardFilters({ criteria, options, onApply }: DashboardFiltersProps) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const [invalid, setInvalid] = useState(false)

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const params = new URLSearchParams()
    for (const field of dashboardFields) {
      const value = form.get(field)
      if (typeof value === 'string') params.set(field, value)
    }
    const next = parseDashboardCriteria(params)
    setInvalid(!next.valid)
    if (next.valid) onApply(next.query)
  }

  return (
    <form aria-label={t.filterTitle} onSubmit={apply} className="dash-panel">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {selectFields.map((field) => (
          <FilterSelect key={field} name={field} label={t[field]} value={criteria[field]}
            options={options?.[selects[field]]} all={t.all} />
        ))}
        {dateFields.map((field) => (
          <label key={field} className="grid gap-1.5 text-xs font-semibold">
            {t[field]}
            <input name={field} type="date" defaultValue={criteria[field]} className={fieldClass} />
          </label>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
        {invalid && <p role="alert" className="me-auto text-sm text-danger">{t.invalidDates}</p>}
        <Link to="/dashboard" className="dash-control" onClick={() => setInvalid(false)}>{t.reset}</Link>
        <button type="submit" className="dash-control dash-primary">{t.apply}</button>
      </div>
    </form>
  )
}

function FilterSelect({ name, label, value, options = emptyOptions, all }: {
  name: string
  label: string
  value: string
  options?: readonly string[] | undefined
  all: string
}) {
  const choices = value && !options.includes(value) ? [value, ...options] : options
  return (
    <label className="grid gap-1.5 text-xs font-semibold">
      {label}
      <select name={name} defaultValue={value} className={fieldClass}>
        <option value="">{all}</option>
        {choices.map((item) => <option key={item} value={item}>{item}</option>)}
      </select>
    </label>
  )
}
