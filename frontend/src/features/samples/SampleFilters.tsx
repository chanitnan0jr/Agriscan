import { useId, useLayoutEffect, useMemo, useRef, useState, type FocusEvent, type KeyboardEvent } from 'react'
import { Search } from 'lucide-react'
import { Link, useLocation, useNavigationType } from 'react-router'
import { isRecord } from '../../shared/api/client'
import { formatDate } from '../../shared/i18n/date'
import { useLocale } from '../../shared/i18n/locale'
import { choiceCopy } from '../../shared/i18n/sampleLabels'
import { DateField } from '../../shared/ui/DateField'
import { Disclosure } from '../../shared/ui/Disclosure'
import { MultiChoice } from '../../shared/ui/MultiChoice'
import { foodCopy, sampleCopy, sampleFilterChips, type SampleFilterField } from './copy'
import { clearedSampleFilters, parseSampleCriteria, sampleFoodTypes, sampleFilterFields, sampleTypes, samplesUrl } from './sampleCriteria'
import type { SampleLocation } from './samplesApi'

const TEXT_DELAY = 350
const emptyLocations: readonly SampleLocation[] = []
const emptyVarieties: readonly string[] = []
type DateFieldName = 'from' | 'to'
type ChoiceFieldName = 'region' | 'province' | 'sub_type' | 'sample_type'
type LocationOptions =
  | { status: 'pending' }
  | { status: 'error'; retry: () => void }
  | { status: 'ready'; locations: readonly SampleLocation[]; subTypes: readonly string[] }

/** Focus heading to a reset control must not validate: the error would shift the layout and swallow the click. */
function movesToReset(target: EventTarget | null) {
  return target instanceof Element && target.closest('.samples-clear-filters, .ws-chip-remove') !== null
}

function readDraft(criteria: URLSearchParams) {
  return {
    search: criteria.get('search') ?? '',
    from: criteria.get('from') ?? '',
    to: criteria.get('to') ?? '',
  }
}

type ChipField = SampleFilterField

function FilterSelect({ name, label, value, options, labels, all, onChange }: {
  name: string; label: string; value: string; options: readonly string[]; labels: Readonly<Record<string, string>>
  all: string; onChange: (value: string) => void
}) {
  return (
    <label className="samples-filter-field">
      <span className="sr-only">{label}</span>
      <select className="ws-field" name={name} value={value}
        onChange={(event) => onChange(event.currentTarget.value)}>
        <option value="">{all}</option>
        {value && !options.includes(value) && <option value={value}>{value}</option>}
        {options.map((option) => <option key={option} value={option}>{labels[option]}</option>)}
      </select>
    </label>
  )
}

function FilterChoice({ name, label, all, value, options, labels, disabled, onChange }: {
  name: ChoiceFieldName; label: string; all: string; value: readonly string[]; options: readonly string[]
  labels?: Readonly<Record<string, string>>; disabled: boolean
  onChange: (field: ChoiceFieldName, update: (current: readonly string[]) => string[]) => void
}) {
  const { locale } = useLocale()
  const t = sampleCopy[locale]
  return (
    <div className="samples-filter-field">
      <MultiChoice name={name} label={label} triggerLabel={label} placeholder={all}
        allLabel={all} limitNote={t.choiceLimit} searchLabel={t.choiceSearch} noMatch={t.choiceNoMatch} value={value} options={options}
        labels={labels} disabled={disabled} triggerClassName="ws-field"
        onChange={(update) => onChange(name, update)} />
    </div>
  )
}

function ActiveFilterChips({ criteria, onRemove }: { criteria: URLSearchParams; onRemove: (field: ChipField, value: string) => void }) {
  const { locale } = useLocale()
  const t = sampleCopy[locale]
  const chips = sampleFilterChips(criteria, locale)
  if (chips.length === 0) return null

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-xs font-bold tracking-wider text-muted uppercase">{t.activeFilters}:</span>
      {chips.map((chip) => (
        <span key={`${chip.field}:${chip.raw}`} className="ws-chip">
          <span>{chip.label}: {chip.value}</span>
          <button
            type="button"
            aria-label={`${t.removeFilter}: ${chip.label} ${chip.value}`}
            onClick={() => onRemove(chip.field, chip.raw)}
            className="ws-chip-remove"
          >
            <span aria-hidden="true">×</span>
          </button>
        </span>
      ))}
    </div>
  )
}

type Draft = ReturnType<typeof readDraft>

function DateFields({ draft, resets, error, open, errorId, onChange, onKey, onBlur }: {
  draft: Draft; resets: number; error: boolean; open: boolean; errorId: string; onChange: (field: DateFieldName, value: string) => void
  onKey: (event: KeyboardEvent<HTMLInputElement>) => void; onBlur: (event: FocusEvent<HTMLElement>) => void
}) {
  const { locale } = useLocale()
  const t = sampleCopy[locale]
  return (
    <fieldset className="samples-date-fields">
      <legend className="sr-only">{t.dateRange}</legend>
      {(['from', 'to'] as const).map((field: DateFieldName) => (
        <DateField key={`${field}-${resets}`} className="samples-filter-field" label={t[field]} name={field} value={draft[field]}
          calendarLabel={t.openCalendar} aria-invalid={error} aria-describedby={error ? errorId : undefined}
          onChange={(value) => onChange(field, value)} onKeyDown={onKey} onBlur={onBlur} />
      ))}
      {error && open && <DateError id={errorId} />}
    </fieldset>
  )
}

/** Beside the dates while their pop-up is open, else under the bar: a closed pop-up would hide it. */
function DateError({ id }: { id: string }) {
  const { locale } = useLocale()
  return <p id={id} role="alert" className="samples-date-error">{sampleCopy[locale].invalidDates}</p>
}

function dateSummary(criteria: URLSearchParams, fallback: string) {
  const from = criteria.get('from')
  const to = criteria.get('to')
  if (!from && !to) return fallback
  return `${from ? formatDate(from) : '…'} – ${to ? formatDate(to) : '…'}`
}

function OptionsNotice({ options }: { options: LocationOptions }) {
  const { locale } = useLocale()
  const t = sampleCopy[locale]
  if (options.status === 'pending') return <p className="samples-filter-note">{t.loadingLocations}</p>
  if (options.status !== 'error') return null
  return (
    <div role="alert" className="samples-filter-note">
      {t.locationsFailed}
      <button type="button" className="ws-control" onClick={options.retry}>{t.retryLocations}</button>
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
  const headingId = useId()
  const dateErrorId = useId()
  const timer = useRef<number | undefined>(undefined)
  const composing = useRef(false)
  const appliedCriteria = useRef(criteria)
  const [revision, setRevision] = useState(key)
  const [draft, setDraft] = useState(() => readDraft(criteria))
  const [dateError, setDateError] = useState(false)
  const [datesOpen, setDatesOpen] = useState(false)
  const [resets, setResets] = useState(0)
  const [provinceCleared, setProvinceCleared] = useState(false)
  const locations = options.status === 'ready' ? options.locations : emptyLocations
  const subTypes = options.status === 'ready' ? options.subTypes : emptyVarieties
  const varieties = useMemo(() => [...subTypes].sort((a, b) => a.localeCompare(b, locale, { sensitivity: 'base' })), [subTypes, locale])
  const regions = useMemo(() => [...new Set(locations.map((location) => location.region).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, locale)), [locations, locale])
  const provinces = useMemo(() => {
    const chosen = criteria.getAll('region')
    return [...new Set(locations
      .filter((location) => chosen.length === 0 || chosen.includes(location.region))
      .map((location) => location.province).filter(Boolean))].sort((a, b) => a.localeCompare(b, locale))
  }, [locations, locale, criteria])

  const unavailable = options.status !== 'ready'

  if (revision !== key) {
    setRevision(key)
    if (!ownNavigation) {
      setDraft(readDraft(criteria))
      setDateError(false)
      setProvinceCleared(false)
      setResets(resets + 1)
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

  function commit(changes: Partial<Record<ChipField, string | readonly string[]>>, replace = false) {
    const previous = appliedCriteria.current
    const params = new URLSearchParams(previous)
    for (const [field, raw] of Object.entries(changes)) {
      params.delete(field)
      for (const value of [raw].flat()) if (value) params.append(field, value)
    }
    const next = parseSampleCriteria(params)
    if (!next || next.toString() === previous.toString()) return
    window.clearTimeout(timer.current)
    next.delete('page')
    appliedCriteria.current = next
    onChange(next, replace)
  }

  function searchChanged(value: string) {
    setDraft({ ...draft, search: value })
    window.clearTimeout(timer.current)
    if (!composing.current) {
      timer.current = window.setTimeout(() => commit({ search: value }, true), TEXT_DELAY)
    }
  }

  function searchKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== 'Enter' || composing.current || event.nativeEvent.isComposing) return
    event.preventDefault()
    window.clearTimeout(timer.current)
    commit({ search: draft.search }, true)
  }

  function startComposition() {
    composing.current = true
    window.clearTimeout(timer.current)
  }

  function finishComposition(value: string) {
    composing.current = false
    searchChanged(value)
  }

  function draftText() {
    return composing.current ? {} : { search: draft.search }
  }

  /** Commits one field. A change of regions also drops the chosen provinces that no longer fit. */
  function change(field: ChipField, value: string | readonly string[]) {
    const chosen = appliedCriteria.current.getAll('province')
    let kept = chosen
    if (field === 'region' && value.length > 0 && !unavailable) {
      kept = chosen.filter((province) => locations.some((location) => location.province === province && value.includes(location.region)))
    }
    const pruned = kept.length < chosen.length
    setProvinceCleared(pruned)
    commit({ ...draftText(), [field]: value, ...(pruned ? { province: kept } : {}) })
  }

  function choose(field: ChoiceFieldName, update: (current: readonly string[]) => string[]) {
    change(field, update(appliedCriteria.current.getAll(field)))
  }

  function remove(field: ChipField, value: string) {
    if (field === 'from' || field === 'to') setDateError(false)
    if (field in draft) setDraft({ ...draft, [field]: '' })
    change(field, appliedCriteria.current.getAll(field).filter((item) => item !== value))
  }

  function finishDates(invalidInput: boolean) {
    const { from, to } = draft
    if (invalidInput || !parseSampleCriteria(new URLSearchParams({ from, to }))) {
      setDateError(true)
      return
    }
    setDateError(false)
    commit({ search: draft.search, from, to })
  }

  function leaveDates(event: FocusEvent<HTMLElement>) {
    const group = event.currentTarget.closest('fieldset')
    if (movesToReset(event.relatedTarget)) return
    if (group && !group.contains(event.relatedTarget)) finishDates(group.querySelector('input:invalid') !== null)
  }

  function dateKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== 'Enter') return
    event.preventDefault()
    finishDates(Boolean(event.currentTarget.closest('fieldset')?.querySelector('input:invalid')))
  }

  const hasFilters = sampleFilterFields.some((field) => criteria.has(field))

  return (
    <section aria-labelledby={headingId} className="samples-filters">
      <h2 id={headingId} className="sr-only">{t.filtersHeading}</h2>
      <div className="samples-filter-bar">
        <label className="samples-search">
          <span className="sr-only">{t.search}</span>
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" aria-hidden="true" />
          <input className="ws-field ws-field-search" name="search" placeholder={t.searchPlaceholder} value={draft.search}
            onChange={(event) => searchChanged(event.currentTarget.value)} onKeyDown={searchKey}
            onCompositionStart={startComposition} onCompositionEnd={(event) => finishComposition(event.currentTarget.value)} />
        </label>
        <Disclosure label={dateSummary(criteria, t.dateRange)} className="samples-date-disclosure" onOpenChange={setDatesOpen}>
          <DateFields draft={draft} resets={resets} error={dateError} open={datesOpen} errorId={dateErrorId} onKey={dateKey} onBlur={leaveDates}
            onChange={(field, value) => setDraft({ ...draft, [field]: value })} />
        </Disclosure>
        <FilterChoice name="region" label={t.region} value={criteria.getAll('region')} options={regions} all={t.allRegions}
          disabled={unavailable} onChange={choose} />
        <FilterChoice name="province" label={t.province} value={criteria.getAll('province')} options={provinces} all={t.allProvinces}
          disabled={unavailable} onChange={choose} />
        <FilterChoice name="sub_type" label={t.variety} value={criteria.getAll('sub_type')} options={varieties} all={t.allVarieties}
          disabled={unavailable} onChange={choose} />
        <FilterChoice name="sample_type" label={t.sampleType} value={criteria.getAll('sample_type')} options={sampleTypes}
          labels={choiceCopy[locale].sample_type} all={t.allSampleTypes} disabled={false} onChange={choose} />
        <FilterSelect name="food_feed_type" label={t.food} value={criteria.get('food_feed_type') ?? ''}
          options={sampleFoodTypes} labels={foodCopy[locale]} all={t.allFood} onChange={(value) => change('food_feed_type', value)} />
      </div>
      {dateError && !datesOpen && <DateError id={dateErrorId} />}
      <OptionsNotice options={options} />
      {provinceCleared && <output className="mt-2 block text-sm text-muted">{t.provinceCleared}</output>}
      <div className="samples-filter-chips">
        <ActiveFilterChips criteria={criteria} onRemove={remove} />
        {hasFilters && <Link to={samplesUrl(clearedSampleFilters(criteria))} onClick={() => window.clearTimeout(timer.current)} className="samples-clear-filters">{t.clear}</Link>}
      </div>
    </section>
  )
}
