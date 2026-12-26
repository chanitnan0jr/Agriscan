import { useEffect, useId, useMemo, useRef, useState, type ComponentProps, type FocusEvent, type FormEvent, type KeyboardEvent, type ReactNode, type Ref } from 'react'
import { Search } from 'lucide-react'
import { Link } from 'react-router'
import type { FieldError } from '../../shared/api/client'
import { fillTemplate, useLocale, type Locale } from '../../shared/i18n/locale'
import { DateField } from '../../shared/ui/DateField'
import { FormField } from '../../shared/ui/FormField'
import { foodCopy, sampleCopy } from './copy'
import { choiceCopy, errorCodeKeys, formCopy, regionNames } from './formCopy'
import {
  clearedToxinCodes, createBody, isDistrictRequired, patchBody, sampleFormTextFields, splitFieldErrors, toxinFieldPrefix, validateSampleValues, withProvince,
  type SampleFormMode, type SampleFormOptions, type SampleFormTextField, type SampleFormValues, type StoredResult, type ToxinState, type WriteFailure,
} from './sampleWrite'
import { toxinFamilies, type ProvinceOption, type SampleWriteBody, type ToxinFamily, type ToxinOption } from './samplesApi'

type Copy = (typeof formCopy)[Locale]
type CopyKey = keyof Copy
type ChoiceField = 'food_feed_type' | 'purpose' | 'sample_type' | 'processing_type' | 'screening_result'

const fieldLabels: Readonly<Record<SampleFormTextField, CopyKey>> = {
  sample_id: 'sampleId', sub_type: 'subType', food_feed_type: 'foodFeed', region: 'region', province: 'province', district: 'district',
  collection_date: 'collectionDate', purpose: 'purpose', sample_type: 'sampleType', processing_type: 'processingType',
  collected_by: 'collectedBy', additional_info: 'notes', screening_result: 'screening',
}
const errorKeys: Readonly<Record<string, CopyKey>> = errorCodeKeys

function errorText(error: FieldError, t: Copy): string {
  const key = errorKeys[error.code]
  return key ? t[key] : error.message
}

type ControlProps = Parameters<ComponentProps<typeof FormField>['children']>[0]

export function Field({ label, required, hint, error, className, aside, children }: {
  label: string; required?: boolean | undefined; hint?: string | undefined; error?: string | undefined; className?: string
  aside?: ReactNode; children: (props: ControlProps) => ReactNode
}) {
  const { locale } = useLocale()
  return (
    <FormField label={label} requiredLabel={formCopy[locale].required} required={required} hint={hint} error={error} aside={aside} {...(className ? { className } : {})}>
      {children}
    </FormField>
  )
}

/** Free text with suggestions: the master lists only contain values already in the database. */
function TextField({ name, label, value, suggestions, required, hint, error, maxLength, onChange }: {
  name: SampleFormTextField; label: string; value: string; suggestions?: readonly string[] | undefined; required?: boolean
  hint?: string; error: string | undefined; maxLength?: number; onChange: (value: string) => void
}) {
  const listId = useId()
  return (
    <Field label={label} required={required} hint={hint} error={error}>
      {(props) => (
        <>
          <input {...props} className="ws-field" name={name} value={value} maxLength={maxLength} autoComplete="off"
            list={suggestions ? listId : undefined} onChange={(event) => onChange(event.currentTarget.value)} />
          {/* oxlint-disable-next-line jsx-a11y/control-has-associated-label -- Datalist options are suggestions; the value is their text. */}
          {suggestions && <datalist id={listId}>{suggestions.map((option) => <option key={option} value={option} />)}</datalist>}
        </>
      )}
    </Field>
  )
}

function ChoiceField({ name, label, value, labels, error, onChange }: {
  name: ChoiceField; label: string; value: string; labels: Readonly<Record<string, string>>; error: string | undefined; onChange: (value: string) => void
}) {
  const { locale } = useLocale()
  return (
    <Field label={label} error={error}>
      {(props) => (
        <select {...props} className="ws-field" name={name} value={value} onChange={(event) => onChange(event.currentTarget.value)}>
          <option value="">{formCopy[locale].notSpecified}</option>
          {Object.entries(labels).map(([option, text]) => <option key={option} value={option}>{text}</option>)}
        </select>
      )}
    </Field>
  )
}

function regionLabel(locale: Locale, region: string): string {
  const names: Readonly<Record<string, string>> = regionNames[locale]
  return names[region] ?? region
}

function provinceLabel(locale: Locale, { province, province_th }: ProvinceOption): string {
  return locale === 'th' ? `${province_th} (${province})` : province
}

/** Keeps the backend's region order and sorts each region's provinces by the label shown, so Thai names follow the Thai alphabet. */
function groupByRegion(provinces: readonly ProvinceOption[], locale: Locale): [string, ProvinceOption[]][] {
  const groups = new Map<string, ProvinceOption[]>()
  for (const item of provinces) {
    const group = groups.get(item.region)
    if (group) group.push(item)
    else groups.set(item.region, [item])
  }
  for (const group of groups.values()) group.sort((a, b) => provinceLabel(locale, a).localeCompare(provinceLabel(locale, b), locale))
  return [...groups]
}

/** Province is chosen from the canonical catalog. A stored province outside it stays selectable, marked, so the row can still be saved. */
function ProvinceField({ value, storedProvince, region, provinces, ready, error, onChange }: {
  value: string; storedProvince: string; region: string; provinces: readonly ProvinceOption[]; ready: boolean; error: string | undefined; onChange: (value: string) => void
}) {
  const { locale } = useLocale()
  const t = formCopy[locale]
  const groups = useMemo(() => groupByRegion(provinces, locale), [provinces, locale])
  const orphan = storedProvince !== '' && !provinces.some((item) => item.province === storedProvince)
  const marked = orphan && ready
  // The <output> live region stays mounted even when empty so screen readers announce the new region.
  const badge = (
    <output className="sample-region-output">
      {region === '' ? null : <span className="ws-badge">{`${t.region}: ${regionLabel(locale, region)}`}</span>}
    </output>
  )
  return (
    <Field label={t.province} required hint={marked && value === storedProvince ? t.provinceNotInListHint : t.regionHint} error={error} aside={badge}>
      {(props) => (
        <select {...props} className="ws-field" name="province" value={value} onChange={(event) => onChange(event.currentTarget.value)}>
          <option value="">{t.chooseProvince}</option>
          {orphan && <option value={storedProvince}>{marked ? `${storedProvince} (${t.notInList})` : storedProvince}</option>}
          {groups.map(([regionName, items]) => (
            <optgroup key={regionName} label={regionLabel(locale, regionName)}>
              {items.map((item) => <option key={item.province} value={item.province}>{provinceLabel(locale, item)}</option>)}
            </optgroup>
          ))}
        </select>
      )}
    </Field>
  )
}

/** "Flag for review" replaces the old status select: only a checkbox, because process steps now drive the status. */
function FlagField({ checked, onChange }: { checked: boolean; onChange: (flagged: boolean) => void }) {
  const { locale } = useLocale()
  const t = formCopy[locale]
  const id = useId()
  return (
    <div className="ws-form-field sample-field-check">
      <label htmlFor={id}>
        <input id={id} type="checkbox" name="flagged" checked={checked} aria-describedby={`${id}-hint`} onChange={(event) => onChange(event.currentTarget.checked)} />
        {t.flag}
      </label>
      <p id={`${id}-hint`} className="ws-section-note">{t.flagHint}</p>
    </div>
  )
}

/** Marks a saved result to be deleted on save, or takes the mark back. One button does both, so the focus stays on it. */
function RemoveResultButton({ name, removed, onToggle }: { name: string; removed: boolean; onToggle: () => void }) {
  const { locale } = useLocale()
  const text = removed ? formCopy[locale].keepResult : formCopy[locale].removeResult
  return <button type="button" className={removed ? 'ws-control' : 'ws-control text-danger'} aria-label={`${text}: ${name}`} onClick={onToggle}>{text}</button>
}

type ToxinInputsProps = {
  values: Readonly<Record<string, string>>; saved: Readonly<Record<string, string>>; removed: readonly string[]
  errors: Readonly<Record<string, FieldError>>; onChange: (code: string, text: string) => void; onToggleRemoved: (code: string, saved: string) => void
}

function ToxinInputs({ toxins, wide, values, saved, removed, errors, onChange, onToggleRemoved }: ToxinInputsProps & { toxins: readonly ToxinOption[]; wide: boolean }) {
  const { locale } = useLocale()
  const t = formCopy[locale]
  const cleared = clearedToxinCodes(saved, values)
  return (
    <div className={wide ? 'sample-toxin-grid sample-toxin-grid-saved' : 'sample-toxin-grid'}>
      {toxins.map(({ code, label }) => {
        const error = errors[toxinFieldPrefix + code]
        const name = `${label} (${code})`
        const savedValue = saved[code]
        const gone = removed.includes(code)
        const text = values[code] ?? ''
        const lodPressed = text === '<LOD'
        const blankHint = cleared.has(code) ? t.toxinClearedHint : undefined
        return (
          <Field key={code} label={name} hint={gone ? t.toxinRemovedHint : blankHint} error={error ? errorText(error, t) : undefined}>
            {(props) => (
              <span className="sample-toxin-input">
                <input {...props} className={gone ? 'ws-field ws-field-readonly sample-toxin-removed font-mono' : 'ws-field font-mono'} name={`toxin-${code}`}
                  value={text} inputMode="decimal" autoComplete="off" spellCheck={false} placeholder={t.toxinPlaceholder} readOnly={gone}
                  onChange={(event) => onChange(code, event.currentTarget.value)} />
                <span className="sample-toxin-unit">{t.toxinUnit}</span>
                {/* Out of Tab order: people type 40 values with Tab, and can type <LOD or ND. Mouse focus stays on the button. */}
                <button type="button" tabIndex={-1} className="ws-control sample-lod-button" aria-label={`${t.lodMarker}: ${name}`}
                  aria-pressed={lodPressed} disabled={gone} onClick={() => onChange(code, lodPressed ? '' : '<LOD')}>
                  {t.lodMarker}
                </button>
                {savedValue !== undefined && <RemoveResultButton name={name} removed={gone} onToggle={() => onToggleRemoved(code, savedValue)} />}
              </span>
            )}
          </Field>
        )
      })}
    </div>
  )
}

/** Results saved with the sample whose code is not writable (for example UNKNOWN from an import): shown, never silently hidden, and removable. */
function StoredOnlyResults({ results, removed, onToggleRemoved }: { results: readonly StoredResult[] } & Pick<ToxinInputsProps, 'removed' | 'onToggleRemoved'>) {
  const { locale } = useLocale()
  const t = formCopy[locale]
  if (results.length === 0) return null
  return (
    <div className="sample-toxin-stored">
      <p className="ws-section-note">{t.toxinsStoredNote}</p>
      <dl>
        {results.map(({ code, label, value }) => {
          const name = `${label} (${code})`
          const gone = removed.includes(code)
          return (
            <div key={code}>
              <dt>{name}</dt>
              <dd className="sample-toxin-input">
                <span className={gone ? 'sample-toxin-removed font-mono' : 'font-mono'}>{`${value} ${t.toxinUnit}`}</span>
                <RemoveResultButton name={name} removed={gone} onToggle={() => onToggleRemoved(code, value)} />
              </dd>
              {gone && <dd className="ws-section-note">{t.toxinRemovedHint}</dd>}
            </div>
          )
        })}
      </dl>
    </div>
  )
}

type ToxinFilter = 'all' | 'entered' | ToxinFamily

const familyCopyKeys: Readonly<Record<ToxinFamily, CopyKey>> = {
  aflatoxin: 'familyAflatoxin', trichothecene: 'familyTrichothecene', fumonisin: 'familyFumonisin',
  ochratoxin: 'familyOchratoxin', other: 'familyOther',
}
const searchStripPattern = /[\s-]/g

function normalizeToxinSearch(text: string): string {
  return text.toLowerCase().replace(searchStripPattern, '')
}

function matchesToxinSearch(toxin: ToxinOption, needle: string): boolean {
  return normalizeToxinSearch(toxin.code).includes(needle) || normalizeToxinSearch(toxin.label).includes(needle)
}

function isToxinEntered(code: string, values: Readonly<Record<string, string>>, removed: readonly string[]): boolean {
  return (values[code] ?? '').trim() !== '' && !removed.includes(code)
}

function matchesToxinFilter(toxin: ToxinOption, filter: ToxinFilter, entered: ReadonlySet<string>): boolean {
  if (filter === 'all') return true
  if (filter === 'entered') return entered.has(toxin.code)
  return toxin.family === filter
}

function ToxinSearch({ ref, value, total, onChange }: { ref: Ref<HTMLInputElement>; value: string; total: number; onChange: (text: string) => void }) {
  const { locale } = useLocale()
  const t = formCopy[locale]
  const id = useId()
  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') event.preventDefault()
  }
  return (
    <label className="sample-toxin-search" htmlFor={id}>
      <span className="sr-only">{t.toxinSearchLabel}</span>
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" aria-hidden="true" />
      <input ref={ref} id={id} type="search" className="ws-field ws-field-search" value={value} autoComplete="off"
        placeholder={fillTemplate(t.toxinSearchPlaceholder, { count: String(total) })}
        onChange={(event) => onChange(event.currentTarget.value)} onKeyDown={onKeyDown} />
    </label>
  )
}

function ToxinPills({ pills, active, onSelect }: {
  pills: readonly { key: ToxinFilter; label: string; count: number }[]; active: ToxinFilter; onSelect: (key: ToxinFilter) => void
}) {
  const { locale } = useLocale()
  return (
    <fieldset className="sample-result-pills">
      <legend className="sr-only">{formCopy[locale].toxinFilterLegend}</legend>
      {pills.map(({ key, label, count }) => (
        <button key={key} type="button" aria-pressed={active === key} className="sample-result-pill" onClick={() => onSelect(key)}>
          {`${label} (${count})`}
        </button>
      ))}
    </fieldset>
  )
}

function ToxinCatalog({ toxins, values, saved, removed, errors, stored, hint, enteredCount, onChange, onToggleRemoved }: ToxinInputsProps & {
  toxins: readonly ToxinOption[]; stored: readonly StoredResult[]; hint: string; enteredCount: number
}) {
  const { locale } = useLocale()
  const t = formCopy[locale]
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<ToxinFilter>('all')
  const [enteredSnapshot, setEnteredSnapshot] = useState<ReadonlySet<string>>(noToxinCodes)
  const searchRef = useRef<HTMLInputElement>(null)
  const counts: Record<ToxinFamily, number> = { aflatoxin: 0, trichothecene: 0, fumonisin: 0, ochratoxin: 0, other: 0 }
  for (const { family } of toxins) counts[family] += 1
  const pills: readonly { key: ToxinFilter; label: string; count: number }[] = [
    { key: 'all', label: t.filterAll, count: toxins.length },
    ...toxinFamilies.filter((family) => counts[family] > 0).map((family) => ({ key: family, label: t[familyCopyKeys[family]], count: counts[family] })),
    { key: 'entered', label: t.filterEntered, count: enteredCount },
  ]
  const needle = normalizeToxinSearch(search)
  // A toxin with an error is always shown: the focus goes to it after a refused save.
  const visible = toxins.filter((toxin) => errors[toxinFieldPrefix + toxin.code] !== undefined
    || (matchesToxinSearch(toxin, needle) && matchesToxinFilter(toxin, filter, enteredSnapshot)))
  const known = new Set(toxins.map(({ code }) => code))
  // Read from the whole list, so the columns keep their width while filtering.
  const wide = toxins.some(({ code }) => saved[code] !== undefined)

  // Every pill press refreshes the snapshot, so "Entered" always filters by what was entered when it was pressed.
  function chooseFilter(next: ToxinFilter) {
    setFilter(next)
    setEnteredSnapshot(new Set(toxins.filter(({ code }) => isToxinEntered(code, values, removed)).map(({ code }) => code)))
  }
  /** The button goes away with the message, so the focus moves to the search field. */
  function clearFilters() {
    setSearch('')
    setFilter('all')
    searchRef.current?.focus()
  }

  return (
    <>
      <p className="ws-section-note">{hint}</p>
      <div className="sample-toxin-toolbar">
        <ToxinSearch ref={searchRef} value={search} total={toxins.length} onChange={setSearch} />
        <ToxinPills pills={pills} active={filter} onSelect={chooseFilter} />
      </div>
      {visible.length === 0 ? (
        <div className="ws-state sample-toxin-empty">
          <output>{t.toxinNoMatches}</output>
          <button type="button" className="ws-control" onClick={clearFilters}>{t.toxinClearFilters}</button>
        </div>
      ) : (
        <ToxinInputs toxins={visible} wide={wide} values={values} saved={saved} removed={removed} errors={errors} onChange={onChange} onToggleRemoved={onToggleRemoved} />
      )}
      <StoredOnlyResults results={stored.filter(({ code }) => !known.has(code))} removed={removed} onToggleRemoved={onToggleRemoved} />
    </>
  )
}

function ToxinFields({ state, stored, hint, onRetry, ...inputs }: ToxinInputsProps & {
  state: ToxinState; stored: readonly StoredResult[]; hint: string; enteredCount: number; onRetry: () => void
}) {
  const { locale } = useLocale()
  const t = formCopy[locale]
  if (state.kind === 'loading') return <output className="ws-state ws-state-inline text-sm font-semibold text-muted">{t.toxinsLoading}</output>
  if (state.kind === 'error') {
    return (
      <section role="alert" className="ws-alert sample-form-alert">
        <p className="ws-alert-title">{t.toxinsFailed}</p>
        <button type="button" className="ws-control" onClick={onRetry}>{t.toxinsRetry}</button>
      </section>
    )
  }
  return <ToxinCatalog toxins={state.toxins} hint={hint} stored={stored} {...inputs} />
}

function FieldErrorsSummary({ rows }: { rows: readonly { key: string; text: string }[] }) {
  const { locale } = useLocale()
  if (rows.length === 0) return null
  return (
    <section role="alert" tabIndex={-1} data-error-summary="" className="ws-alert sample-form-alert">
      <p className="ws-alert-title">{formCopy[locale].summaryTitle}</p>
      <ul className="sample-error-list">{rows.map(({ key, text }) => <li key={key}>{text}</li>)}</ul>
    </section>
  )
}

export type FormFailure = WriteFailure | { readonly kind: 'reloadFailed' }

function SaveFailureAlert({ failure, onReload, onSignIn }: {
  failure: FormFailure | null; onReload: () => void; onSignIn: () => void
}) {
  const { locale } = useLocale()
  const t = formCopy[locale]
  if (failure?.kind === 'conflict') {
    return (
      <section role="alert" className="ws-alert sample-form-alert">
        <p className="ws-alert-title">{t.conflictTitle}</p>
        <p>{t.conflictBody}</p>
        <button type="button" className="ws-control" onClick={onReload}>{t.reload}</button>
      </section>
    )
  }
  if (failure?.kind === 'reloadFailed') {
    return (
      <section role="alert" className="ws-alert sample-form-alert">
        <p className="ws-alert-title">{t.reloadFailed}</p>
        <button type="button" className="ws-control" onClick={onReload}>{t.reload}</button>
      </section>
    )
  }
  if (failure === null || failure.kind === 'invalid') return null
  const messages = { expired: t.expired, denied: t.denied, missing: t.missing, failed: t.failed } as const
  return (
    <section role="alert" className="ws-alert sample-form-alert">
      <p className="ws-alert-title">{messages[failure.kind]}</p>
      {failure.kind === 'expired' && <button type="button" className="ws-control ws-primary" onClick={onSignIn}>{t.signIn}</button>}
    </section>
  )
}

function SaveBar({ ready, enteredCount, totalCount, unchanged, cancelTo, pending, disabled, submitLabel, failure, onReload, onSignIn }: {
  ready: boolean; enteredCount: number; totalCount: number; unchanged: boolean; cancelTo: string; pending: boolean; disabled: boolean
  submitLabel: string; failure: FormFailure | null; onReload: () => void; onSignIn: () => void
}) {
  const { locale } = useLocale()
  const t = formCopy[locale]
  return (
    <section className="sample-save-bar" aria-label={t.saveBarLabel}>
      <SaveFailureAlert failure={failure} onReload={onReload} onSignIn={onSignIn} />
      <div className="sample-save-bar-main">
        <div className="sample-save-bar-status">
          {ready && <p className="sample-save-count">{fillTemplate(t.toxinsEnteredCount, { entered: String(enteredCount), total: String(totalCount) })}</p>}
          {unchanged && <p className="ws-section-note">{t.nothingChanged}</p>}
        </div>
        <div className="sample-save-bar-buttons">
          <Link to={cancelTo} className="ws-control">{t.cancel}</Link>
          <button type="submit" className="ws-control ws-primary" disabled={disabled} aria-busy={pending}>{submitLabel}</button>
        </div>
      </div>
    </section>
  )
}

function Section({ title, id, tabIndex, ref, children }: {
  title: string; id?: string; tabIndex?: number; ref?: Ref<HTMLElement>; children: ReactNode
}) {
  const headingId = useId()
  return (
    <section ref={ref} id={id} tabIndex={tabIndex} className="ws-surface" aria-labelledby={headingId}>
      <div className="ws-surface-body">
        <h2 id={headingId} className="ws-section-title">{title}</h2>
        {children}
      </div>
    </section>
  )
}

const noStored: readonly StoredResult[] = []
const noToxinCodes: ReadonlySet<string> = new Set()

/** Moves focus to the first invalid input, or to the error summary when no single field is to blame. */
function focusFirstProblem(form: HTMLFormElement | null) {
  const target = form?.querySelector<HTMLElement>('[aria-invalid="true"]') ?? form?.querySelector<HTMLElement>('[data-error-summary]')
  target?.focus()
}

/** DateField keeps a text that is no date to itself: `values` still holds the date before it, and only the box is invalid. */
function dateProblems(form: HTMLFormElement): FieldError[] {
  return form.querySelector('[name="collection_date"]:invalid') ? [{ field: 'collection_date', code: 'INVALID_DATE', message: '' }] : []
}

export function SampleForm({ mode, initial, stored = noStored, focusResults = false, updatedAt, options, pending, failure, cancelTo, onSubmit, onReload, onRetryOptions, onSignIn }: {
  mode: SampleFormMode
  initial: SampleFormValues
  /** Results already saved with the sample (edit only); those outside the writable catalog are listed read-only. */
  stored?: readonly StoredResult[]
  /** Move the focus to the results once, for an address that ends in #results. */
  focusResults?: boolean
  /** The updated_at the form was loaded with; sent back by PATCH. Empty when creating. */
  updatedAt: string
  options: SampleFormOptions
  pending: boolean
  failure: FormFailure | null
  cancelTo: string
  onSubmit: (body: SampleWriteBody) => void
  onReload: () => void
  onRetryOptions: () => void
  onSignIn: () => void
}) {
  const { locale } = useLocale()
  const t = formCopy[locale]
  const sample = sampleCopy[locale]
  const [values, setValues] = useState(initial)
  const [clientErrors, setClientErrors] = useState<readonly FieldError[]>([])
  const [attempt, setAttempt] = useState(0)
  const [badDate, setBadDate] = useState(false) // the date box was left with a text that is no date
  const formRef = useRef<HTMLFormElement>(null)
  const resultsRef = useRef<HTMLElement>(null)
  const editing = mode === 'edit'
  const toxins = options.toxins
  const toxinList = toxins.kind === 'ready' ? toxins.toxins : []
  const toxinCodes = useMemo(() => (toxins.kind === 'ready' ? new Set(toxins.toxins.map(({ code }) => code)) : noToxinCodes), [toxins])
  const enteredCount = toxinList.filter(({ code }) => isToxinEntered(code, values.toxins, values.removed)).length
  const body = editing ? patchBody(initial, values, updatedAt) : createBody(values)
  const serverErrors = failure?.kind === 'invalid' ? failure.errors : []
  const { byField, general } = splitFieldErrors(clientErrors.length > 0 ? clientErrors : serverErrors, toxinCodes)
  const invalidFromServer = failure?.kind === 'invalid'
  const districts = options.provinces.find((item) => item.province === values.province)?.districts
  const choices: Readonly<Record<ChoiceField, Readonly<Record<string, string>>>> = {
    food_feed_type: foodCopy[locale], ...choiceCopy[locale],
  }

  const rows = [
    ...sampleFormTextFields.flatMap((field) => byField[field] ? [{ key: field, text: `${t[fieldLabels[field]]}: ${errorText(byField[field], t)}` }] : []),
    ...toxinList.flatMap(({ code, label }) => {
      const error = byField[toxinFieldPrefix + code]
      return error ? [{ key: code, text: `${label} (${code}): ${errorText(error, t)}` }] : []
    }),
    ...general.map((error) => ({ key: error.field + error.code, text: errorText(error, t) })),
  ]

  // Runs after the errors are on screen: a failed client check or a 422 from the server.
  useEffect(() => {
    if (attempt > 0 || invalidFromServer) focusFirstProblem(formRef.current)
  }, [attempt, invalidFromServer])

  useEffect(() => {
    if (!focusResults) return
    // A moment later, because `<main>` takes the focus when the page changes.
    const turn = setTimeout(() => {
      resultsRef.current?.focus({ preventScroll: true })
      resultsRef.current?.scrollIntoView()
    })
    return () => clearTimeout(turn)
  }, [focusResults])

  // Again when the toxins arrive: before that the page is too short for the section to reach the top of the window.
  useEffect(() => {
    if (document.activeElement === resultsRef.current) resultsRef.current?.scrollIntoView()
  }, [toxins.kind])

  function change(field: SampleFormTextField, value: string) {
    setValues((previous) => ({ ...previous, [field]: value }))
  }
  function changeProvince(province: string) {
    setValues((previous) => withProvince(previous, initial, province, options.provinces))
  }
  function changeToxin(code: string, text: string) {
    setValues((previous) => ({ ...previous, toxins: { ...previous.toxins, [code]: text } }))
  }
  /** The saved value comes back either way: it is what the mark deletes, and what stays when the mark is taken back. */
  function toggleRemoved(code: string, saved: string) {
    setValues((previous) => ({
      ...previous, toxins: { ...previous.toxins, [code]: saved },
      removed: previous.removed.includes(code) ? previous.removed.filter((item) => item !== code) : [...previous.removed, code],
    }))
  }
  function leaveDate(event: FocusEvent<HTMLElement>) {
    if (event.currentTarget.contains(event.relatedTarget)) return // still in the box or on its calendar button
    setBadDate(event.currentTarget.querySelector('input:invalid') !== null)
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending || body === null || toxins.kind !== 'ready') return
    const problems = [...validateSampleValues(values, mode, initial), ...dateProblems(event.currentTarget)]
    setClientErrors(problems)
    if (problems.length === 0) onSubmit(body)
    else setAttempt((count) => count + 1)
  }

  function errorFor(field: SampleFormTextField) {
    const error = byField[field]
    return error ? errorText(error, t) : undefined
  }
  function place(field: 'sub_type' | 'district', suggestions: readonly string[] | undefined, required = true) {
    return (
      <TextField name={field} label={t[fieldLabels[field]]} value={values[field]} suggestions={suggestions} required={required}
        error={errorFor(field)} onChange={(value) => change(field, value)} />
    )
  }
  function choice(field: ChoiceField) {
    return <ChoiceField name={field} label={t[fieldLabels[field]]} value={values[field]} labels={choices[field]} error={errorFor(field)} onChange={(value) => change(field, value)} />
  }
  let submitLabel = editing ? t.saveChanges : t.create
  if (pending) submitLabel = t.saving
  const dateError = errorFor('collection_date')

  return (
    <form ref={formRef} className="ws-stack sample-form" noValidate aria-label={editing ? t.editTitle : t.addTitle} onSubmit={submit}>
      <Section title={t.sectionDetails}>
        <div className="sample-form-grid">
          {editing ? (
            <Field label={t.sampleId} hint={t.sampleIdLocked}>
              {(props) => <input {...props} className="ws-field font-mono" name="sample_id" value={values.sample_id} readOnly />}
            </Field>
          ) : (
            <TextField name="sample_id" label={t.sampleId} value={values.sample_id} hint={t.sampleIdHint} maxLength={64}
              error={errorFor('sample_id')} onChange={(value) => change('sample_id', value)} />
          )}
          {place('sub_type', options.subTypes)}
          {choice('food_feed_type')}
          {choice('purpose')}
          {choice('sample_type')}
          {choice('processing_type')}
          {choice('screening_result')}
          {editing && <FlagField checked={values.flagged} onChange={(flagged) => setValues((previous) => ({ ...previous, flagged }))} />}
        </div>
      </Section>
      <Section title={t.sectionLocation}>
        <div className="sample-form-grid sample-location-grid">
          <ProvinceField value={values.province} storedProvince={initial.province} region={values.region} provinces={options.provinces} ready={toxins.kind === 'ready'}
            error={errorFor('province')} onChange={changeProvince} />
          {place('district', districts && districts.length > 0 ? districts : undefined, isDistrictRequired(mode, initial))}
        </div>
      </Section>
      <Section title={t.sectionCollection}>
        <div className="sample-form-grid">
          <div className="ws-form-field">
            <DateField className="ws-form-field" label={t.collectionDate} name="collection_date" value={values.collection_date} calendarLabel={sample.openCalendar}
              aria-invalid={dateError ? true : undefined} aria-describedby="sample-date-hint"
              onChange={(value) => { setBadDate(false); change('collection_date', value) }} onBlur={leaveDate} />
            <p id="sample-date-hint" className={dateError ? 'ws-form-error' : 'ws-section-note'}>{dateError ?? t.collectionDateHint}</p>
          </div>
          <TextField name="collected_by" label={t.collectedBy} value={values.collected_by} maxLength={255}
            error={errorFor('collected_by')} onChange={(value) => change('collected_by', value)} />
          <Field label={t.notes} className="sample-field-wide" error={errorFor('additional_info')}>
            {(props) => <textarea {...props} className="ws-field" name="additional_info" rows={3} maxLength={4096} value={values.additional_info}
              onChange={(event) => change('additional_info', event.currentTarget.value)} />}
          </Field>
        </div>
      </Section>
      <Section ref={resultsRef} id="results" tabIndex={-1} title={t.sectionResults}>
        <ToxinFields state={toxins} values={values.toxins} saved={initial.toxins} removed={values.removed} errors={byField} stored={stored}
          hint={editing ? t.toxinsHintEdit : t.toxinsHint} enteredCount={enteredCount} onChange={changeToxin} onToggleRemoved={toggleRemoved} onRetry={onRetryOptions} />
      </Section>
      <FieldErrorsSummary rows={rows} />
      <SaveBar ready={toxins.kind === 'ready'} enteredCount={enteredCount} totalCount={toxinList.length} unchanged={editing && body === null && !badDate}
        cancelTo={cancelTo} pending={pending} disabled={pending || body === null || toxins.kind !== 'ready'} submitLabel={submitLabel}
        failure={rows.length > 0 ? null : failure} onReload={onReload} onSignIn={onSignIn} />
    </form>
  )
}
