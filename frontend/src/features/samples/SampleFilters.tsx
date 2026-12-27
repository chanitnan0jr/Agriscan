import { useEffect, useEffectEvent, useId, useMemo, useState, type FocusEvent, type KeyboardEvent, type MouseEvent } from 'react'
import { Search } from 'lucide-react'
import { Link } from 'react-router'
import { formatDate } from '../../shared/i18n/date'
import { useLocale } from '../../shared/i18n/locale'
import { choiceCopy } from '../../shared/i18n/sampleLabels'
import { DateField } from '../../shared/ui/DateField'
import { Disclosure } from '../../shared/ui/Disclosure'
import { MultiChoice } from '../../shared/ui/MultiChoice'
import { useSentFilters } from '../../shared/ui/useSentFilters'
import { foodCopy, sampleCopy, sampleFilterChips, type SampleFilterField } from './copy'
import { clearedSampleFilters, parseSampleCriteria, sampleFoodTypes, sampleFilterFields, sampleTypes, samplesUrl } from './sampleCriteria'
import type { SampleLocation } from './samplesApi'

const recordedByChoices = ['me'] as const
const recordedByCopy = {
  en: { me: sampleCopy.en.recordedByMe },
  th: { me: sampleCopy.th.recordedByMe },
} as const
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
  const headingId = useId()
  const dateErrorId = useId()
  const [draft, setDraft] = useState(() => readDraft(criteria))
  const [composing, setComposing] = useState(false)
  const [dateError, setDateError] = useState(false)
  const [datesOpen, setDatesOpen] = useState(false)
  const [resets, setResets] = useState(0)
  const [provinceCleared, setProvinceCleared] = useState(false)
  const [shown, send] = useSentFilters(criteria, startFrom)
  const locations = options.status === 'ready' ? options.locations : emptyLocations
  const subTypes = options.status === 'ready' ? options.subTypes : emptyVarieties
  const varieties = useMemo(() => [...subTypes].sort((a, b) => a.localeCompare(b, locale, { sensitivity: 'base' })), [subTypes, locale])
  const regions = useMemo(() => [...new Set(locations.map((location) => location.region).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, locale)), [locations, locale])
  const provinces = useMemo(() => {
    const chosen = shown.getAll('region')
    return [...new Set(locations
      .filter((location) => chosen.length === 0 || chosen.includes(location.region))
      .map((location) => location.province).filter(Boolean))].sort((a, b) => a.localeCompare(b, locale))
  }, [locations, locale, shown])

  const unavailable = options.status !== 'ready'

  /** Drops what was typed but not sent, and every notice about it. */
  function startFrom(filters: URLSearchParams) {
    setDraft(readDraft(filters))
    setComposing(false)
    setDateError(false)
    setProvinceCleared(false)
    setResets(resets + 1)
  }

  function clear(event: MouseEvent) {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return // opens elsewhere; this page keeps its filters
    event.preventDefault()
    const cleared = clearedSampleFilters(shown)
    startFrom(cleared)
    send(cleared, () => onChange(cleared, false))
  }

  function commit(changes: Partial<Record<ChipField, string | readonly string[]>>, replace = false) {
    const params = new URLSearchParams(shown)
    for (const [field, raw] of Object.entries(changes)) {
      params.delete(field)
      for (const value of [raw].flat()) if (value) params.append(field, value)
    }
    const next = parseSampleCriteria(params)
    if (!next || next.toString() === shown.toString()) return
    next.delete('page')
    send(next, () => onChange(next, replace))
  }

  const search = useEffectEvent(() => commit({ search: draft.search }, true))
  // The filters hold the trimmed text, so a space at the end is no change.
  const unsent = !composing && draft.search.trim() !== readDraft(shown).search
  useEffect(() => {
    if (!unsent) return
    const timer = window.setTimeout(search, TEXT_DELAY)
    return () => window.clearTimeout(timer)
  }, [draft.search, unsent])

  function searchKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== 'Enter' || composing || event.nativeEvent.isComposing) return
    event.preventDefault()
    commit({ search: draft.search }, true)
  }

  function finishComposition(value: string) {
    setComposing(false)
    setDraft({ ...draft, search: value })
  }

  function draftText() {
    return composing ? {} : { search: draft.search }
  }

  /** Commits one field. A change of regions also drops the chosen provinces that no longer fit. */
  function change(field: ChipField, value: string | readonly string[]) {
    const chosen = shown.getAll('province')
    let kept = chosen
    if (field === 'region' && value.length > 0 && !unavailable) {
      kept = chosen.filter((province) => locations.some((location) => location.province === province && value.includes(location.region)))
    }
    const pruned = kept.length < chosen.length
    setProvinceCleared(pruned)
    commit({ ...draftText(), [field]: value, ...(pruned ? { province: kept } : {}) })
  }

  function choose(field: ChoiceFieldName, update: (current: readonly string[]) => string[]) {
    change(field, update(shown.getAll(field)))
  }

  function remove(field: ChipField, value: string) {
    if (field === 'from' || field === 'to') {
      // The other box can hold a text that was not applied: it goes back to the date that is.
      setDateError(false)
      setDraft({ ...draft, from: shown.get('from') ?? '', to: shown.get('to') ?? '', [field]: '' })
      setResets(resets + 1)
    } else if (field in draft) setDraft({ ...draft, [field]: '' })
    change(field, shown.getAll(field).filter((item) => item !== value))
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

  const hasFilters = sampleFilterFields.some((field) => shown.has(field))

  return (
    <section aria-labelledby={headingId} className="samples-filters">
      <h2 id={headingId} className="sr-only">{t.filtersHeading}</h2>
      <div className="samples-filter-bar">
        <label className="samples-search">
          <span className="sr-only">{t.search}</span>
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" aria-hidden="true" />
          <input className="ws-field ws-field-search" name="search" placeholder={t.searchPlaceholder} value={draft.search}
            onChange={(event) => setDraft({ ...draft, search: event.currentTarget.value })} onKeyDown={searchKey}
            onCompositionStart={() => setComposing(true)} onCompositionEnd={(event) => finishComposition(event.currentTarget.value)} />
        </label>
        <Disclosure label={dateSummary(shown, t.dateRange)} className="samples-date-disclosure" onOpenChange={setDatesOpen}>
          <DateFields draft={draft} resets={resets} error={dateError} open={datesOpen} errorId={dateErrorId} onKey={dateKey} onBlur={leaveDates}
            onChange={(field, value) => setDraft({ ...draft, [field]: value })} />
        </Disclosure>
        <FilterChoice name="region" label={t.region} value={shown.getAll('region')} options={regions} all={t.allRegions}
          disabled={unavailable} onChange={choose} />
        <FilterChoice name="province" label={t.province} value={shown.getAll('province')} options={provinces} all={t.allProvinces}
          disabled={unavailable} onChange={choose} />
        <FilterChoice name="sub_type" label={t.variety} value={shown.getAll('sub_type')} options={varieties} all={t.allVarieties}
          disabled={unavailable} onChange={choose} />
        <FilterChoice name="sample_type" label={t.sampleType} value={shown.getAll('sample_type')} options={sampleTypes}
          labels={choiceCopy[locale].sample_type} all={t.allSampleTypes} disabled={false} onChange={choose} />
        <FilterSelect name="food_feed_type" label={t.food} value={shown.get('food_feed_type') ?? ''}
          options={sampleFoodTypes} labels={foodCopy[locale]} all={t.allFood} onChange={(value) => change('food_feed_type', value)} />
        <FilterSelect name="recorded_by" label={t.recordedBy} value={shown.get('recorded_by') ?? ''}
          options={recordedByChoices} labels={recordedByCopy[locale]} all={t.allRecorded} onChange={(value) => change('recorded_by', value)} />
      </div>
      {dateError && !datesOpen && <DateError id={dateErrorId} />}
      <OptionsNotice options={options} />
      {provinceCleared && <output className="mt-2 block text-sm text-muted">{t.provinceCleared}</output>}
      <div className="samples-filter-chips">
        <ActiveFilterChips criteria={shown} onRemove={remove} />
        {hasFilters && <Link to={samplesUrl(clearedSampleFilters(shown))} onClick={clear} className="samples-clear-filters">{t.clear}</Link>}
      </div>
    </section>
  )
}
