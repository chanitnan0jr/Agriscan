import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router'
import type { FieldError } from '../../shared/api/client'
import { useLocale, type Locale } from '../../shared/i18n/locale'
import { DateField } from '../../shared/ui/DateField'
import { foodCopy, sampleCopy } from './copy'
import { choiceCopy, errorCodeKeys, formCopy, regionNames } from './formCopy'
import {
  clearedToxinCodes, createBody, isDistrictRequired, patchBody, sampleFormTextFields, splitFieldErrors, toxinFieldPrefix, validateSampleValues, withProvince,
  type SampleFormMode, type SampleFormOptions, type SampleFormTextField, type SampleFormValues, type StoredResult, type ToxinState, type WriteFailure,
} from './sampleWrite'
import type { ProvinceOption, SampleWriteBody, ToxinOption } from './samplesApi'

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

type ControlProps = { id: string; 'aria-describedby': string | undefined; 'aria-invalid': true | undefined; 'aria-required': true | undefined }

export function Field({ label, required, hint, error, className, children }: {
  label: string; required?: boolean | undefined; hint?: string | undefined; error?: string | undefined; className?: string
  children: (props: ControlProps) => ReactNode
}) {
  const { locale } = useLocale()
  const id = useId()
  const hintId = `${id}-hint`
  const errorId = `${id}-error`
  const describedBy = [hint ? hintId : '', error ? errorId : ''].filter(Boolean).join(' ')
  return (
    <div className={className ? `sample-field ${className}` : 'sample-field'}>
      <label htmlFor={id}>
        {label}
        {required && <span aria-hidden="true"> *</span>}
        {required && <span className="sr-only"> ({formCopy[locale].required})</span>}
      </label>
      {children({ id, 'aria-describedby': describedBy || undefined, 'aria-invalid': error ? true : undefined, 'aria-required': required ? true : undefined })}
      {hint && <p id={hintId} className="ws-section-note">{hint}</p>}
      {error && <p id={errorId} className="sample-field-error">{error}</p>}
    </div>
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
function ProvinceField({ value, storedProvince, provinces, ready, error, onChange }: {
  value: string; storedProvince: string; provinces: readonly ProvinceOption[]; ready: boolean; error: string | undefined; onChange: (value: string) => void
}) {
  const { locale } = useLocale()
  const t = formCopy[locale]
  const groups = useMemo(() => groupByRegion(provinces, locale), [provinces, locale])
  const orphan = storedProvince !== '' && !provinces.some((item) => item.province === storedProvince)
  const marked = orphan && ready
  return (
    <Field label={t.province} required hint={marked && value === storedProvince ? t.provinceNotInListHint : undefined} error={error}>
      {(props) => (
        <select {...props} className="ws-field" name="province" value={value} onChange={(event) => onChange(event.currentTarget.value)}>
          <option value="">{t.chooseProvince}</option>
          {orphan && <option value={storedProvince}>{marked ? `${storedProvince} (${t.notInList})` : storedProvince}</option>}
          {groups.map(([region, items]) => (
            <optgroup key={region} label={regionLabel(locale, region)}>
              {items.map((item) => <option key={item.province} value={item.province}>{provinceLabel(locale, item)}</option>)}
            </optgroup>
          ))}
        </select>
      )}
    </Field>
  )
}

/** Read-only mirror of the province's region. A readonly input keeps the label, the grid cell and the "read only" announcement of its siblings. */
function RegionField({ value }: { value: string }) {
  const { locale } = useLocale()
  const t = formCopy[locale]
  return (
    <Field label={t.region} hint={t.regionHint}>
      {(props) => <input {...props} className="ws-field sample-field-derived" name="region" value={value === '' ? '' : regionLabel(locale, value)} readOnly />}
    </Field>
  )
}

/** "Flag for review" replaces the old status select: only a checkbox, because process steps now drive the status. */
function FlagField({ checked, onChange }: { checked: boolean; onChange: (flagged: boolean) => void }) {
  const { locale } = useLocale()
  const t = formCopy[locale]
  const id = useId()
  return (
    <div className="sample-field sample-field-check">
      <label htmlFor={id}>
        <input id={id} type="checkbox" name="flagged" checked={checked} aria-describedby={`${id}-hint`} onChange={(event) => onChange(event.currentTarget.checked)} />
        {t.flag}
      </label>
      <p id={`${id}-hint`} className="ws-section-note">{t.flagHint}</p>
    </div>
  )
}

function ToxinInputs({ toxins, values, cleared, errors, onChange }: {
  toxins: readonly ToxinOption[]; values: Readonly<Record<string, string>>; cleared: ReadonlySet<string>
  errors: Readonly<Record<string, FieldError>>; onChange: (code: string, text: string) => void
}) {
  const { locale } = useLocale()
  const t = formCopy[locale]
  return (
    <div className="sample-toxin-grid">
      {toxins.map(({ code, label }) => {
        const error = errors[toxinFieldPrefix + code]
        return (
          <Field key={code} label={`${label} (${code})`} hint={cleared.has(code) ? t.toxinClearedHint : undefined} error={error ? errorText(error, t) : undefined}>
            {(props) => (
              <span className="sample-toxin-input">
                <input {...props} className="ws-field font-mono" name={`toxin-${code}`} value={values[code] ?? ''} inputMode="decimal"
                  autoComplete="off" spellCheck={false} placeholder={t.toxinPlaceholder} onChange={(event) => onChange(code, event.currentTarget.value)} />
                <span className="sample-toxin-unit">{t.toxinUnit}</span>
              </span>
            )}
          </Field>
        )
      })}
    </div>
  )
}

/** Results saved with the sample whose code is not writable (for example UNKNOWN from an import): shown, never silently hidden. */
function StoredOnlyResults({ results }: { results: readonly StoredResult[] }) {
  const { locale } = useLocale()
  if (results.length === 0) return null
  return (
    <div className="sample-toxin-stored">
      <p className="ws-section-note">{formCopy[locale].toxinsStoredNote}</p>
      <dl>
        {results.map(({ code, label, value }) => (
          <div key={code}>
            <dt>{`${label} (${code})`}</dt>
            <dd className="font-mono">{`${value} ${formCopy[locale].toxinUnit}`}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

function ToxinFields({ state, values, cleared, errors, stored, hint, onChange, onRetry }: {
  state: ToxinState; values: Readonly<Record<string, string>>; cleared: ReadonlySet<string>; errors: Readonly<Record<string, FieldError>>
  stored: readonly StoredResult[]; hint: string; onChange: (code: string, text: string) => void; onRetry: () => void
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
  const known = new Set(state.toxins.map(({ code }) => code))
  return (
    <>
      <p className="ws-section-note">{hint}</p>
      <ToxinInputs toxins={state.toxins} values={values} cleared={cleared} errors={errors} onChange={onChange} />
      <StoredOnlyResults results={stored.filter(({ code }) => !known.has(code))} />
    </>
  )
}

function FailureAlert({ failure, rows, onReload, onSignIn }: {
  failure: WriteFailure | null; rows: readonly { key: string; text: string }[]; onReload: () => void; onSignIn: () => void
}) {
  const { locale } = useLocale()
  const t = formCopy[locale]
  if (rows.length > 0) {
    return (
      <section role="alert" tabIndex={-1} data-error-summary="" className="ws-alert sample-form-alert">
        <p className="ws-alert-title">{t.summaryTitle}</p>
        <ul className="sample-error-list">{rows.map(({ key, text }) => <li key={key}>{text}</li>)}</ul>
      </section>
    )
  }
  if (failure?.kind === 'conflict') {
    return (
      <section role="alert" className="ws-alert sample-form-alert">
        <p className="ws-alert-title">{t.conflictTitle}</p>
        <p>{t.conflictBody}</p>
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

function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = useId()
  return (
    <section className="ws-surface" aria-labelledby={id}>
      <div className="ws-surface-body">
        <h2 id={id} className="ws-section-title">{title}</h2>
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

export function SampleForm({ mode, initial, stored = noStored, updatedAt, options, pending, failure, cancelTo, onSubmit, onReload, onRetryOptions, onSignIn }: {
  mode: SampleFormMode
  initial: SampleFormValues
  /** Results already saved with the sample (edit only); those outside the writable catalog are listed read-only. */
  stored?: readonly StoredResult[]
  /** The updated_at the form was loaded with; sent back by PATCH. Empty when creating. */
  updatedAt: string
  options: SampleFormOptions
  pending: boolean
  failure: WriteFailure | null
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
  const formRef = useRef<HTMLFormElement>(null)
  const editing = mode === 'edit'
  const toxins = options.toxins
  const toxinList = toxins.kind === 'ready' ? toxins.toxins : []
  const toxinCodes = useMemo(() => (toxins.kind === 'ready' ? new Set(toxins.toxins.map(({ code }) => code)) : noToxinCodes), [toxins])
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

  function change(field: SampleFormTextField, value: string) {
    setValues((previous) => ({ ...previous, [field]: value }))
  }
  function changeProvince(province: string) {
    setValues((previous) => withProvince(previous, initial, province, options.provinces))
  }
  function changeToxin(code: string, text: string) {
    setValues((previous) => ({ ...previous, toxins: { ...previous.toxins, [code]: text } }))
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending || body === null || toxins.kind !== 'ready') return
    const problems = validateSampleValues(values, mode, initial)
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
        <div className="sample-form-grid">
          <ProvinceField value={values.province} storedProvince={initial.province} provinces={options.provinces} ready={toxins.kind === 'ready'}
            error={errorFor('province')} onChange={changeProvince} />
          <RegionField value={values.region} />
          {place('district', districts && districts.length > 0 ? districts : undefined, isDistrictRequired(mode, initial))}
        </div>
      </Section>
      <Section title={t.sectionCollection}>
        <div className="sample-form-grid">
          <div className="sample-field">
            <DateField className="sample-field" label={t.collectionDate} name="collection_date" value={values.collection_date} calendarLabel={sample.openCalendar}
              aria-invalid={dateError !== undefined} aria-describedby="sample-date-hint"
              onChange={(value) => change('collection_date', value)} />
            <p id="sample-date-hint" className={dateError ? 'sample-field-error' : 'ws-section-note'}>{dateError ?? t.collectionDateHint}</p>
          </div>
          <TextField name="collected_by" label={t.collectedBy} value={values.collected_by} maxLength={255}
            error={errorFor('collected_by')} onChange={(value) => change('collected_by', value)} />
          <Field label={t.notes} className="sample-field-wide" error={errorFor('additional_info')}>
            {(props) => <textarea {...props} className="ws-field" name="additional_info" rows={3} maxLength={4096} value={values.additional_info}
              onChange={(event) => change('additional_info', event.currentTarget.value)} />}
          </Field>
        </div>
      </Section>
      <Section title={t.sectionResults}>
        <ToxinFields state={toxins} values={values.toxins} cleared={clearedToxinCodes(initial.toxins, values.toxins)} errors={byField} stored={stored}
          hint={editing ? t.toxinsHintEdit : t.toxinsHint} onChange={changeToxin} onRetry={onRetryOptions} />
      </Section>
      <FailureAlert failure={failure} rows={rows} onReload={onReload} onSignIn={onSignIn} />
      <div className="sample-form-actions">
        <Link to={cancelTo} className="ws-control">{t.cancel}</Link>
        <button type="submit" className="ws-control ws-primary" disabled={pending || body === null || toxins.kind !== 'ready'} aria-busy={pending}>
          {submitLabel}
        </button>
        {editing && body === null && <p className="ws-section-note">{t.nothingChanged}</p>}
      </div>
    </form>
  )
}
