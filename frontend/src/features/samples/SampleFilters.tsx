import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { useLocale } from '../../shared/i18n/locale'
import { foodCopy, sampleCopy, sortCopy, statusCopy } from './copy'
import { formCriteriaFields, parseSampleCriteria, sampleFoodTypes, sampleSorts, sampleStatuses } from './sampleCriteria'

const inputStyle = 'mt-1 min-h-11 w-full rounded-lg border border-brand/20 bg-canvas px-3 text-sm text-body'
const textFields = [
  ['search', 'search'], ['region', 'region'], ['province', 'province'], ['sub_type', 'commodity'],
] as const

function FilterSelect({ name, label, value, options, labels, all }: {
  name: string
  label: string
  value: string | undefined
  options: readonly string[]
  labels: Readonly<Record<string, string>>
  all?: string
}) {
  return (
    <label className="text-sm font-semibold">
      {label}
      <select className={inputStyle} name={name} defaultValue={value}>
        {all && <option value="">{all}</option>}
        {options.map((option) => <option key={option} value={option}>{labels[option]}</option>)}
      </select>
    </label>
  )
}

export function SampleFilters({ criteria, onApply }: {
  criteria: URLSearchParams
  onApply: (criteria: URLSearchParams) => void
}) {
  const { locale } = useLocale()
  const t = sampleCopy[locale]
  const [invalid, setInvalid] = useState(false)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const params = new URLSearchParams()
    for (const field of formCriteriaFields) {
      const value = form.get(field)
      if (typeof value === 'string') params.set(field, value)
    }
    const next = parseSampleCriteria(params)
    setInvalid(!next)
    if (next) onApply(next)
  }

  return (
    <form aria-label={t.apply} onSubmit={submit} className="rounded-2xl border border-brand/15 bg-surface p-4 shadow-card sm:p-6">
      <div className="grid items-end gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {textFields.map(([name, label]) => (
          <label key={name} className="text-sm font-semibold">{t[label]}
            <input className={inputStyle} name={name} defaultValue={criteria.get(name) ?? undefined} />
          </label>
        ))}
        <FilterSelect name="food_feed_type" label={t.food} value={criteria.get('food_feed_type') ?? undefined} options={sampleFoodTypes} labels={foodCopy[locale]} all={t.all} />
        <FilterSelect name="status" label={t.status} value={criteria.get('status') ?? undefined} options={sampleStatuses} labels={statusCopy[locale]} all={t.all} />
        <label className="min-w-0 text-sm font-semibold">{t.from}<input className={inputStyle} type="date" name="from" defaultValue={criteria.get('from') ?? undefined} /></label>
        <label className="min-w-0 text-sm font-semibold">{t.to}<input className={inputStyle} type="date" name="to" defaultValue={criteria.get('to') ?? undefined} /></label>
        <FilterSelect name="sort" label={t.sort} value={criteria.get('sort') ?? undefined} options={sampleSorts} labels={sortCopy[locale]} />
        <label className="text-sm font-semibold">{t.perPage}
          <input className={inputStyle} type="number" min={1} max={100} name="page_size" defaultValue={criteria.get('page_size') ?? '25'} />
        </label>
      </div>
      <div className="mt-5 flex flex-wrap items-center gap-4">
        <button type="submit" className="min-h-11 cursor-pointer rounded-full bg-brand px-5 font-semibold text-canvas">{t.apply}</button>
        <Link to="/samples" onClick={() => setInvalid(false)} className="text-sm font-semibold text-brand underline underline-offset-4">{t.clear}</Link>
      </div>
      {invalid && <p role="alert" className="mt-4">{t.invalidFilters}</p>}
    </form>
  )
}
