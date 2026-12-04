import { useId, useLayoutEffect, useMemo, useRef, useState, type FocusEvent, type KeyboardEvent } from 'react'
import { Link, useLocation, useNavigationType } from 'react-router'
import { isRecord } from '../../shared/api/client'
import { useLocale } from '../../shared/i18n/locale'
import { foodCopy, sampleCopy, sampleFilterChips, statusCopy, type SampleFilterField } from './copy'
import { clearedSampleFilters, parseSampleCriteria, sampleFoodTypes, sampleFilterFields, sampleFilterStatuses, samplesUrl } from './sampleCriteria'
import type { SampleLocation } from './samplesApi'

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

type ChipField = SampleFilterField

function FilterSelect({ name, label, value, options, labels, all, disabled, onChange }: {
  name: string; label: string; value: string; options: readonly string[]; labels?: Readonly<Record<string, string>>
  all: string; disabled?: boolean; onChange: (value: string) => void
}) {
  return (
    <label className="samples-filter-field">
      <span>{label}</span>
      <select className="sample-field" name={name} value={value} disabled={disabled}
        onChange={(event) => onChange(event.currentTarget.value)}>
        <option value="">{all}</option>
        {value && !options.includes(value) && <option value={value}>{value}</option>}
        {options.map((option) => <option key={option} value={option}>{labels?.[option] ?? option}</option>)}
      </select>
    </label>
  )
}

function ActiveFilterChips({ criteria, onRemove }: { criteria: URLSearchParams; onRemove: (field: ChipField) => void }) {
  const { locale } = useLocale()
  const t = sampleCopy[locale]
  const chips = sampleFilterChips(criteria, locale)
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
            className="samples-chip-remove"
          >
            <span aria-hidden="true">×</span>
          </button>
        </span>
      ))}
    </div>
  )
}

export function SampleFilters({ criteria, options, onChange }: {
  criteria: URLSearchParams
  options: LocationOptions
  onChange: (next: URLSearchParams, replace: boolean) => void
}) {
  const { locale } = useLocale()
  const t = sampleCopy[locale]
  const { key, state } = useLocation()
  const navigation = useNavigationType()
  const ownNavigation = navigation !== 'POP' && isRecord(state) && state['sampleFilterUpdate'] === true
  const panelId = useId()
  const dateErrorId = useId()
  const [expanded, setExpanded] = useState(false)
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

  function draftText() {
    return composing.current ? {} : { search: draft.search, sub_type: draft.sub_type }
  }

  function choose(field: 'food_feed_type' | 'status' | LocationFieldName, value: string) {
    const removeProvince = field === 'region' && value !== '' && value !== region && province !== '' &&
      !locations.some((location) => location.region === value && location.province === province)
    setProvinceCleared(removeProvince)
    commit({ ...draftText(), [field]: value, ...(removeProvince ? { province: '' } : {}) })
  }

  function remove(field: ChipField) {
    if (field === 'from' || field === 'to') setDateError(false)
    if (field in draft) setDraft({ ...draft, [field]: '' })
    setProvinceCleared(false)
    commit({ ...draftText(), [field]: '' })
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
  const filterCount = sampleFilterFields.filter((field) => field !== 'search' && criteria.has(field)).length
  const hasFilters = filterCount > 0 || criteria.has('search')

  return (
    <section aria-label={t.filtersHeading} className="samples-filters">
      <div className="samples-filter-surface">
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
          <button type="button" className="samples-control samples-filter-button" aria-expanded={expanded}
            aria-controls={panelId} onClick={() => setExpanded(value => !value)}>
            <svg viewBox="0 0 24 24" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 6h16M7 12h10m-7 6h4" />
            </svg>
            {t.filters}{filterCount > 0 && <> <span className="samples-filter-count">{filterCount}</span></>}
          </button>
        </div>
        <div id={panelId} className="samples-filter-fields" hidden={!expanded}>
          <FilterSelect name="region" label={t.region} value={region} options={regions} all={t.all}
            disabled={unavailable} onChange={(value) => choose('region', value)} />
          <FilterSelect name="province" label={t.province} value={province} options={provinces} all={t.all}
            disabled={unavailable} onChange={(value) => choose('province', value)} />
          <label className="samples-filter-field">
            <span>{t.commodity}</span>
            <input className="sample-field" name="sub_type" value={draft.sub_type}
              onChange={(event) => textChanged('sub_type', event.currentTarget.value)} onKeyDown={textKey}
              onCompositionStart={startComposition} onCompositionEnd={(event) => finishComposition('sub_type', event.currentTarget.value)} />
          </label>
          <FilterSelect name="status" label={t.status} value={criteria.get('status') ?? ''} options={sampleFilterStatuses}
            labels={{ ...statusCopy[locale], in_analysis: t.statInQueue }} all={t.all} onChange={(value) => choose('status', value)} />
          <FilterSelect name="food_feed_type" label={t.food} value={criteria.get('food_feed_type') ?? ''}
            options={sampleFoodTypes} labels={foodCopy[locale]} all={t.all} onChange={(value) => choose('food_feed_type', value)} />
          <fieldset className="samples-date-fields">
            <legend className="sr-only">{t.dateRange}</legend>
            {(['from', 'to'] as const).map((field: DateField) => (
              <label key={field} className="samples-filter-field">
                <span>{t[field]}</span>
                <input className="sample-field" type="date" name={field} value={draft[field]}
                  aria-invalid={dateError} aria-describedby={dateError ? dateErrorId : undefined}
                  onChange={(event) => setDraft({ ...draft, [field]: event.currentTarget.value })} onKeyDown={dateKey} onBlur={leaveDates} />
              </label>
            ))}
            {dateError && <p id={dateErrorId} role="alert" className="col-span-full text-sm text-danger">{t.invalidDates}</p>}
          </fieldset>
          {options.status === 'pending' && <p className="col-span-full text-sm text-muted">{t.loadingLocations}</p>}
          {options.status === 'error' && (
            <div role="alert" className="col-span-full flex flex-wrap items-center gap-2 text-sm text-muted">
              {t.locationsFailed}
              <button type="button" className="samples-control" onClick={options.retry}>{t.retryLocations}</button>
            </div>
          )}
        </div>
      </div>
      {provinceCleared && <output className="mt-3 block text-sm text-muted">{t.provinceCleared}</output>}
      <div className="samples-filter-chips">
        <ActiveFilterChips criteria={criteria} onRemove={remove} />
        {hasFilters && <Link to={samplesUrl(clearedSampleFilters(criteria))} onClick={() => window.clearTimeout(timer.current)} className="samples-clear-filters">{t.clear}</Link>}
      </div>
    </section>
  )
}
