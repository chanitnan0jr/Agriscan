import { useId, useLayoutEffect, useMemo, useRef, useState, type FocusEvent, type KeyboardEvent, type ReactNode } from 'react'
import { Link, useLocation, useNavigationType } from 'react-router'
import { isRecord } from '../../shared/api/client'
import { useLocale } from '../../shared/i18n/locale'
import { foodCopy, sampleCopy, statusCopy } from './copy'
import { clearedSampleFilters, parseSampleCriteria, sampleFoodTypes, sampleFilterFields, sampleFilterStatuses, samplesUrl } from './sampleCriteria'
import type { SampleLocation } from './samplesApi'
import { SampleDisclosure } from './SampleDisclosure'

const TEXT_DELAY = 350
const emptyLocations: readonly SampleLocation[] = []
type TextField = 'search' | 'sub_type'
type DateField = 'from' | 'to'
type LocationFieldName = 'region' | 'province'
type LocationOptions =
  | { status: 'pending' }
  | { status: 'error'; retry: () => void }
  | { status: 'ready'; locations: readonly SampleLocation[] }

function readDraft(criteria: URLSearchParams) {
  return {
    search: criteria.get('search') ?? '',
    sub_type: criteria.get('sub_type') ?? '',
    from: criteria.get('from') ?? '',
    to: criteria.get('to') ?? '',
  }
}

const CHIP_FIELDS = [
  ['search', 'search'], ['region', 'region'], ['province', 'province'], ['sub_type', 'commodity'],
  ['food_feed_type', 'food'], ['status', 'status'], ['from', 'from'], ['to', 'to'],
] as const

type ChipField = (typeof CHIP_FIELDS)[number][0]

function lookupLabel(labels: Readonly<Record<string, string>>, key: string): string {
  return labels[key] ?? key
}

function FilterSelect({ name, label, value, options, labels, all, onChange }: {
  name: string; label: string; value: string; options: readonly string[]; labels: Readonly<Record<string, string>>; all: string; onChange: (value: string) => void
}) {
  return (
    <label className="flex flex-col gap-1.5 text-xs font-bold tracking-wider text-muted uppercase">
      <span className="pl-2">{label}</span>
      <select className="sample-field cursor-pointer" name={name} value={value} onChange={(event) => onChange(event.currentTarget.value)}>
        <option value="">{all}</option>
        {options.map((option) => <option key={option} value={option}>{labels[option]}</option>)}
      </select>
    </label>
  )
}

function ActiveFilterChips({ criteria, onRemove }: { criteria: URLSearchParams; onRemove: (field: ChipField) => void }) {
  const { locale } = useLocale()
  const t = sampleCopy[locale]
  const chips: { field: ChipField; label: string; value: string }[] = []
  for (const [field, copyKey] of CHIP_FIELDS) {
    const raw = criteria.get(field)
    if (!raw) continue
    let display = raw
    if (field === 'status') display = lookupLabel({ ...statusCopy[locale], in_analysis: t.statInQueue }, raw)
    if (field === 'food_feed_type') display = lookupLabel(foodCopy[locale], raw)
    chips.push({ field, label: t[copyKey], value: display })
  }
  if (chips.length === 0) return null

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-xs font-bold tracking-wider text-muted uppercase">{t.activeFilters}:</span>
      {chips.map((chip) => (
        <span key={chip.field} className="inline-flex items-center gap-1.5 rounded-full border border-brand/20 bg-brand/8 py-1 pr-1.5 pl-3 text-xs font-bold text-brand">
          <span>{chip.label}: {chip.value}</span>
          <button
            type="button"
            aria-label={`${t.removeFilter}: ${chip.label}`}
            onClick={() => onRemove(chip.field)}
            className="inline-flex size-5 cursor-pointer items-center justify-center rounded-full transition-colors hover:bg-brand/20"
          >
            <span aria-hidden="true">×</span>
          </button>
        </span>
      ))}
    </div>
  )
}

function LocationField({ name, label, value, options, all, disabled, revision, onChange }: {
  name: LocationFieldName
  label: string
  value: string
  options: readonly string[]
  all: string
  disabled: boolean
  revision: string
  onChange: (value: string) => void
}) {
  const list = useId()
  const [draft, setDraft] = useState({ revision, value })
  if (draft.revision !== revision) setDraft({ revision, value })

  function finish() {
    const selected = draft.value.trim()
    if (selected === value) return
    if (selected === '' || options.includes(selected)) onChange(selected)
    else setDraft({ revision, value })
  }

  return (
    <label className="flex flex-col gap-1.5 text-xs font-bold tracking-wider text-muted uppercase">
      <span className="pl-2">{label}</span>
      <input
        className="sample-field disabled:opacity-60"
        name={name}
        list={list}
        autoComplete="off"
        placeholder={all}
        value={draft.value}
        disabled={disabled}
        onChange={(event) => {
          const next = event.currentTarget.value
          setDraft({ revision, value: next })
          if (options.includes(next)) onChange(next)
        }}
        onBlur={finish}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            finish()
          }
        }}
      />
      <datalist id={list}>
        {options.map((option) => <option key={option} value={option}>{option}</option>)}
      </datalist>
    </label>
  )
}

export function SampleFilters({ criteria, options, onChange, customize }: {
  criteria: URLSearchParams
  options: LocationOptions
  customize?: ReactNode
  onChange: (next: URLSearchParams, replace: boolean) => void
}) {
  const { locale } = useLocale()
  const t = sampleCopy[locale]
  const { key, state } = useLocation()
  const navigation = useNavigationType()
  const ownNavigation = navigation !== 'POP' && isRecord(state) && state['sampleFilterUpdate'] === true
  const dateErrorId = useId()
  const timer = useRef<number | undefined>(undefined)
  const composing = useRef(false)
  const appliedCriteria = useRef(criteria)
  const [revision, setRevision] = useState(key)
  const [draft, setDraft] = useState(() => readDraft(criteria))
  const [dateError, setDateError] = useState(false)
  const [provinceCleared, setProvinceCleared] = useState(false)
  const region = criteria.get('region') ?? ''
  const province = criteria.get('province') ?? ''
  const locations = options.status === 'ready' ? options.locations : emptyLocations
  const regions = useMemo(() => [...new Set(locations.map((location) => location.region).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, locale)), [locations, locale])
  const provinces = useMemo(() => [...new Set(locations
    .filter((location) => !region || location.region === region)
    .map((location) => location.province).filter(Boolean))].sort((a, b) => a.localeCompare(b, locale)), [locations, locale, region])

  if (revision !== key) {
    setRevision(key)
    if (!ownNavigation) {
      setDraft(readDraft(criteria))
      setDateError(false)
      setProvinceCleared(false)
    }
  }
  useLayoutEffect(() => {
    if (!ownNavigation) {
      appliedCriteria.current = criteria
      window.clearTimeout(timer.current)
      composing.current = false
    }
  }, [criteria, key, ownNavigation])
  useLayoutEffect(() => () => window.clearTimeout(timer.current), [])

  function commit(changes: Partial<Record<ChipField, string>>, replace = false) {
    const previous = appliedCriteria.current
    const params = new URLSearchParams(previous)
    for (const [field, raw] of Object.entries(changes)) {
      const value = raw.trim()
      if (value) params.set(field, value)
      else params.delete(field)
    }
    const next = parseSampleCriteria(params)
    if (!next || next.toString() === previous.toString()) return
    window.clearTimeout(timer.current)
    next.delete('page')
    appliedCriteria.current = next
    onChange(next, replace)
  }

  function textChanged(field: TextField, value: string) {
    const next = { ...draft, [field]: value }
    setDraft(next)
    window.clearTimeout(timer.current)
    if (!composing.current) {
      timer.current = window.setTimeout(() => {
        commit({ search: next.search, sub_type: next.sub_type }, true)
      }, TEXT_DELAY)
    }
  }

  function textKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== 'Enter' || composing.current || event.nativeEvent.isComposing) return
    event.preventDefault()
    window.clearTimeout(timer.current)
    commit({ search: draft.search, sub_type: draft.sub_type }, true)
  }

  function startComposition() {
    composing.current = true
    window.clearTimeout(timer.current)
  }

  function finishComposition(field: TextField, value: string) {
    composing.current = false
    textChanged(field, value)
  }

  function choose(field: 'food_feed_type' | 'status' | LocationFieldName, value: string) {
    const removeProvince = field === 'region' && value !== '' && value !== region && province !== '' &&
      !locations.some((location) => location.region === value && location.province === province)
    setProvinceCleared(removeProvince)
    const text = composing.current ? {} : { search: draft.search, sub_type: draft.sub_type }
    commit({ ...text, [field]: value, ...(removeProvince ? { province: '' } : {}) })
  }

  function remove(field: ChipField) {
    if (field === 'from' || field === 'to') setDateError(false)
    if (field in draft) setDraft({ ...draft, [field]: '' })
    setProvinceCleared(false)
    commit({ [field]: '' })
  }

  function finishDates(invalidInput: boolean) {
    const { from, to } = draft
    if (invalidInput || !parseSampleCriteria(new URLSearchParams({ from, to }))) {
      setDateError(true)
      return
    }
    setDateError(false)
    commit({ search: draft.search, sub_type: draft.sub_type, from, to })
  }

  function leaveDates(event: FocusEvent<HTMLInputElement>) {
    const group = event.currentTarget.closest('fieldset')
    if (group && !group.contains(event.relatedTarget)) finishDates(group.querySelector('input:invalid') !== null)
  }

  function dateKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== 'Enter') return
    event.preventDefault()
    finishDates(Boolean(event.currentTarget.closest('fieldset')?.querySelector('input:invalid')))
  }

  const unavailable = options.status !== 'ready'
  const hasFilters = sampleFilterFields.some((field) => criteria.has(field))

  return (
    <section aria-label={t.filtersHeading} className="samples-filters">
      <div className="samples-toolbar">
        <label className="samples-search">
          <span className="sr-only">{t.search}</span>
          <svg viewBox="0 0 24 24" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" />
          </svg>
          <input className="sample-field sample-field-search" name="search" placeholder={t.searchPlaceholder} value={draft.search}
            onChange={(event) => textChanged('search', event.currentTarget.value)} onKeyDown={textKey}
            onCompositionStart={startComposition} onCompositionEnd={(event) => finishComposition('search', event.currentTarget.value)} />
        </label>
        <SampleDisclosure label={t.dateRange}>
          <fieldset className="grid min-w-0 gap-3">
            <legend className="sr-only">{t.collected}</legend>
            {(['from', 'to'] as const).map((field: DateField) => (
              <label key={field} className="grid gap-1.5 text-xs font-medium text-muted">
                <span>{t[field]}</span>
                <input className="sample-field" type="date" name={field} value={draft[field]}
                  aria-invalid={dateError} aria-describedby={dateError ? dateErrorId : undefined}
                  onChange={(event) => setDraft({ ...draft, [field]: event.currentTarget.value })} onKeyDown={dateKey} onBlur={leaveDates} />
              </label>
            ))}
            {dateError && <p id={dateErrorId} role="alert" className="text-sm text-danger">{t.invalidDates}</p>}
          </fieldset>
        </SampleDisclosure>
        <SampleDisclosure label={t.region}>
          <LocationField name="region" label={t.region} value={region} options={regions} all={t.all}
            revision={key} disabled={unavailable} onChange={(value) => choose('region', value)} />
        </SampleDisclosure>
        <SampleDisclosure label={t.commodity}>
          <label className="grid gap-1.5 text-xs font-medium text-muted">
            <span>{t.commodity}</span>
            <input className="sample-field" name="sub_type" value={draft.sub_type}
              onChange={(event) => textChanged('sub_type', event.currentTarget.value)} onKeyDown={textKey}
              onCompositionStart={startComposition} onCompositionEnd={(event) => finishComposition('sub_type', event.currentTarget.value)} />
          </label>
        </SampleDisclosure>
        <SampleDisclosure label={t.status}>
          <FilterSelect name="status" label={t.status} value={criteria.get('status') ?? ''} options={sampleFilterStatuses} labels={{ ...statusCopy[locale], in_analysis: t.statInQueue }} all={t.all} onChange={(value) => choose('status', value)} />
        </SampleDisclosure>
        <SampleDisclosure label={t.moreFilters}>
          <div className="grid gap-3">
            <LocationField name="province" label={t.province} value={province} options={provinces} all={t.all}
              revision={key} disabled={unavailable} onChange={(value) => choose('province', value)} />
            <FilterSelect name="food_feed_type" label={t.food} value={criteria.get('food_feed_type') ?? ''} options={sampleFoodTypes} labels={foodCopy[locale]} all={t.all} onChange={(value) => choose('food_feed_type', value)} />
          </div>
        </SampleDisclosure>
        {customize}
      </div>

      {options.status === 'pending' && <p className="mt-3 text-sm text-muted">{t.loadingLocations}</p>}
      {options.status === 'error' && (
        <p role="alert" className="mt-3 flex flex-wrap items-center gap-3 text-sm text-muted">
          {t.locationsFailed}
          <button type="button" className="font-semibold text-brand underline" onClick={options.retry}>{t.retryLocations}</button>
        </p>
      )}
      {provinceCleared && <output className="mt-3 block text-sm text-muted">{t.provinceCleared}</output>}
      <div className="samples-filter-chips">
        <ActiveFilterChips criteria={criteria} onRemove={remove} />
        {hasFilters && <Link to={samplesUrl(clearedSampleFilters(criteria))} onClick={() => window.clearTimeout(timer.current)} className="text-xs font-medium text-brand hover:underline">{t.clear}</Link>}
      </div>
    </section>
  )
}
