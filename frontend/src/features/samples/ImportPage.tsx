import { useEffect, useId, useRef, useState, type DragEvent, type MouseEvent } from 'react'
import { Link, useLocation, useOutletContext, useSearchParams } from 'react-router'
import { ApiError, isRecord } from '../../shared/api/client'
import { appCopy, useLocale } from '../../shared/i18n/locale'
import { importCopy, maxImportBytes } from './importCopy'
import { commitImport, importTimeout, previewImport, type DuplicatePolicy,
  type ImportMode, type ImportPreview, type ImportResult } from './importApi'
import { ImportFailures, ImportIDs } from './ImportReport'
import { ImportTemplate } from './ImportTemplate'
import { sampleCopy } from './copy'
import { parseSampleCriteria } from './sampleCriteria'
import type { SamplesOutletContext } from './SamplesBoundary'
import { PageHeading } from '../../shared/ui/PageHeading'
import { StatStrip } from '../../shared/ui/StatStrip'

type FailureKey = 'invalidFormat' | 'invalidRequest' | 'denied' | 'expired' | 'limited' | 'reportLimit'
  | 'verifyAgain' | 'failedRequest' | 'unsupported' | 'empty' | 'tooBig' | 'oneFile'
type Failure = { key: FailureKey; detail?: string; requestId?: string | null }

type Review = { status: 'review'; file: File; data: ImportPreview; policy: DuplicatePolicy | null; blanksConfirmed: boolean; error?: Failure }
type Flow =
  | { status: 'ready'; file: File | null; error?: Failure }
  | { status: 'previewing'; file: File }
  | Review
  | { status: 'committing' }
  | { status: 'result'; data: ImportResult }
  | { status: 'uncertain'; requestId: string | null }

function fileProblem(file: File, count: number): FailureKey | null {
  if (count !== 1) return 'oneFile'
  if (!/\.(csv|xlsx)$/i.test(file.name)) return 'unsupported'
  if (!file.size) return 'empty'
  return file.size > maxImportBytes ? 'tooBig' : null
}

const reportedProblems = new Map<string, FailureKey>([
  ['VALIDATION_ERROR', 'invalidRequest'], ['INVALID_FILE_FORMAT', 'invalidFormat'],
  ['FILE_TOO_LARGE', 'reportLimit'], ['RATE_LIMIT_EXCEEDED', 'limited'], ['PREVIEW_INVALID', 'verifyAgain'],
])

function requestProblem(error: unknown): Failure | null {
  if (!(error instanceof ApiError)) return null
  const { requestId } = error
  if (error.status === 401) return { key: 'expired', requestId }
  if (error.status === 403) return { key: 'denied', requestId }
  const key = reportedProblems.get(error.code)
  if (!key) return null
  return key === 'invalidFormat' || key === 'invalidRequest'
    ? { key, requestId, detail: error.detail }
    : { key, requestId }
}

function FailureMessage({ failure, signInAgain }: { failure: Failure; signInAgain: () => void }) {
  const { locale } = useLocale()
  return (
    <div role="alert" className="import-error">
      <p>{importCopy[locale][failure.key]}</p>
      {failure.detail && <p>{failure.detail}</p>}
      <RequestId value={failure.requestId} />
      {failure.key === 'expired' && <button type="button" className="ws-control" onClick={signInAgain}>{appCopy[locale].signIn}</button>}
    </div>
  )
}

function RequestId({ value }: { value: string | null | undefined }) {
  const { locale } = useLocale()
  return value ? <p>{sampleCopy[locale].requestId} · <code>{value}</code></p> : null
}

function PolicyOption({ checked, title, note, onSelect }: { checked: boolean; title: string; note: string; onSelect: () => void }) {
  const id = useId()
  return (
    <label className="ws-option">
      <input type="radio" name="duplicate-policy" checked={checked} onChange={onSelect} aria-labelledby={`${id}-title`} aria-describedby={`${id}-note`} />
      <span id={`${id}-title`} className="ws-option-title">{title}</span>
      <span id={`${id}-note`} className="ws-option-note">{note}</span>
    </label>
  )
}

function DuplicateChoice({ review, canOverwrite, onPolicy }: {
  review: Review; canOverwrite: boolean; onPolicy: (policy: DuplicatePolicy) => void
}) {
  const { locale } = useLocale()
  const t = importCopy[locale]
  if (!review.data.duplicate_sample_ids.length) return null
  return (
    <>
      <ImportIDs ids={review.data.duplicate_sample_ids} label={t.duplicates} />
      <fieldset className="import-policy">
        <legend>{t.duplicatePolicy}</legend>
        <div className="ws-options">
          <PolicyOption checked={review.policy === 'skip'} title={t.skip} note={t.skipSummary} onSelect={() => onPolicy('skip')} />
          {canOverwrite && (
            <PolicyOption checked={review.policy === 'overwrite'} title={t.overwrite} note={t.overwriteSummary} onSelect={() => onPolicy('overwrite')} />
          )}
        </div>
        {review.policy === 'overwrite' && <p>{t.overwriteHelp}</p>}
      </fieldset>
    </>
  )
}

function ToxinColumnChecks({ review, onConfirmBlanks }: { review: Review; onConfirmBlanks: (confirmed: boolean) => void }) {
  const { locale } = useLocale()
  const t = importCopy[locale]
  const id = useId()
  const { blank_toxin_cells, ignored_columns } = review.data
  return (
    <>
      {ignored_columns.length > 0 && (
        <>
          <ImportIDs ids={[...new Set(ignored_columns)]} label={t.ignoredColumns} />
          <p className="ws-section-note">{t.ignoredColumnsHelp}</p>
        </>
      )}
      {blank_toxin_cells > 0 && (
        <div className="ws-options">
          <label className="ws-option">
            <input type="checkbox" checked={review.blanksConfirmed} onChange={event => onConfirmBlanks(event.currentTarget.checked)}
              aria-labelledby={`${id}-title`} aria-describedby={`${id}-note`} />
            <span id={`${id}-title`} className="ws-option-title">
              {t.blankCells.replace('{count}', new Intl.NumberFormat(locale).format(blank_toxin_cells))}
            </span>
            <span id={`${id}-note`} className="ws-option-note">{t.blankCellsNote}</span>
          </label>
        </div>
      )}
    </>
  )
}

function ReviewContent({ review, canOverwrite, onPolicy, onConfirmBlanks, onSave, signInAgain }: {
  review: Review
  canOverwrite: boolean
  onPolicy: (policy: DuplicatePolicy) => void
  onConfirmBlanks: (confirmed: boolean) => void
  onSave: (policy: DuplicatePolicy) => void
  signInAgain: () => void
}) {
  const { locale } = useLocale()
  const t = importCopy[locale]
  const { data: stats, policy, blanksConfirmed } = review
  const blanksPending = stats.blank_toxin_cells > 0 && !blanksConfirmed
  return (
    <>
      <StatStrip stats={[
        { label: t.total, value: stats.total_rows }, { label: t.valid, value: stats.valid_rows },
        { label: t.duplicates, value: stats.duplicate_sample_ids.length }, { label: t.invalid, value: stats.failed_rows.length },
      ]} note={t.reviewNote} />
      <DuplicateChoice review={review} canOverwrite={canOverwrite} onPolicy={onPolicy} />
      <ToxinColumnChecks review={review} onConfirmBlanks={onConfirmBlanks} />
      {review.error && <FailureMessage failure={review.error} signInAgain={signInAgain} />}
      <button type="button" className="ws-control ws-primary import-submit" disabled={stats.valid_rows === 0 || policy === null || blanksPending}
        onClick={policy === null ? undefined : () => onSave(policy)}>{t.save}</button>
      <ImportIDs ids={stats.unmatched_sample_ids} label={t.missing} />
      <ImportFailures rows={stats.failed_rows} />
    </>
  )
}

function ResultContent({ data }: { data: ImportResult }) {
  const { locale } = useLocale()
  const t = importCopy[locale]
  const written = data.created_count + data.overwritten_count + data.updated_count
  return (
    <>
      <StatStrip stats={[
        { label: t.created, value: data.created_count }, { label: t.overwritten, value: data.overwritten_count },
        { label: t.updated, value: data.updated_count }, { label: t.skipped, value: data.skipped_count },
      ]} />
      {written === 0 && <p className="ws-section-note">{t.noWrites}</p>}
      {written > 0 && (data.failed_rows.length > 0 || data.unmatched_sample_ids.length > 0) && <p className="ws-section-note">{t.partial}</p>}
      {data.failed_rows.some(row => row.code === 'DUPLICATE_REQUIRES_CONFIRMATION') && <p className="ws-section-note">{t.newDuplicates}</p>}
      <ImportIDs ids={data.unmatched_sample_ids} label={t.missing} />
      <ImportFailures rows={data.failed_rows} />
    </>
  )
}

function ModePicker({ mode, canCreate, canUpdate, disabled, onChange }: {
  mode: ImportMode; canCreate: boolean; canUpdate: boolean; disabled: boolean; onChange: (mode: ImportMode) => void
}) {
  const { locale } = useLocale()
  const t = importCopy[locale]
  return (
    <fieldset className="import-modes" disabled={disabled}>
      <legend className="ws-section-title">{t.mode}</legend>
      <div className="ws-options">
        {canCreate && <label className="ws-option"><input name="mode" type="radio" checked={mode === 'create'} onChange={() => onChange('create')} /><span className="ws-option-title">{t.create}</span></label>}
        {canUpdate && <label className="ws-option"><input name="mode" type="radio" checked={mode === 'update'} onChange={() => onChange('update')} /><span className="ws-option-title">{t.update}</span></label>}
      </div>
      <p className="ws-section-note">{mode === 'create' ? t.createHelp : t.updateHelp}</p>
    </fieldset>
  )
}

function FilePicker({ file, flow, onPick, onPreview, signInAgain }: {
  file: File | null; flow: Flow; onPick: (files: FileList | null) => void; onPreview: (file: File) => void; signInAgain: () => void
}) {
  const { locale } = useLocale()
  const t = importCopy[locale]
  const locked = flow.status === 'committing'
  function drop(event: DragEvent<HTMLInputElement>) {
    event.preventDefault()
    if (locked) return
    onPick(event.dataTransfer.files)
  }
  return (
    <div className="import-file">
      <h2 className="ws-section-title">{t.stepFile}</h2>
      <label className="import-drop">
        <span className="import-drop-label" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 16V4m0 0L7 9m5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" />
          </svg>
          {t.file}
        </span>
        <span className="import-filename" id="import-filename" aria-live="polite">{file?.name}</span>
        <input type="file" accept=".csv,.xlsx" disabled={locked} aria-label={t.file} aria-describedby="import-formats import-filename"
          onDrop={drop} onDragOver={event => event.preventDefault()} onChange={({ currentTarget }) => {
            onPick(currentTarget.files)
            // ponytail: keep the native input mounted and let the user select the same file again.
            currentTarget.value = ''
          }} />
      </label>
      <p id="import-formats" className="ws-section-note">{t.formats}</p>
      {flow.status === 'ready' && flow.error && <FailureMessage failure={flow.error} signInAgain={signInAgain} />}
      {flow.status === 'ready' && <button type="button" className="ws-control ws-primary import-submit" disabled={!file}
        onClick={file ? () => onPreview(file) : undefined}>{t.preview}</button>}
      {flow.status === 'previewing' && <output className="ws-section-note">{t.previewing}</output>}
    </div>
  )
}

export default function ImportPage() {
  const { locale } = useLocale()
  const t = importCopy[locale]
  const { token, canCreate, canUpdate, canView, signInAgain } = useOutletContext<SamplesOutletContext>()
  const { state } = useLocation()
  const [params] = useSearchParams()
  const criteria = parseSampleCriteria(params)?.toString() ?? ''
  const listQuery = canView && isRecord(state) && state['fromSamples'] === true ? criteria : null
  const back = canView ? { pathname: '/samples', search: criteria } : '/'
  const [mode, setMode] = useState<ImportMode>(canCreate ? 'create' : 'update')
  const [flow, setFlow] = useState<Flow>({ status: 'ready', file: null })
  const active = useRef<AbortController | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const committing = flow.status === 'committing'
  useEffect(() => () => active.current?.abort(), [])
  useEffect(() => {
    if (flow.status === 'review' || flow.status === 'result' || flow.status === 'uncertain') heading.current?.focus()
  }, [flow.status])
  useEffect(() => {
    if (!committing) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [committing])

  function reset() {
    active.current?.abort()
    active.current = null
    setFlow({ status: 'ready', file: null })
  }

  function choose(next: ImportMode) {
    reset()
    setMode(next)
  }

  function pick(files: FileList | null) {
    const chosen = files?.[0]
    if (!chosen) return
    active.current?.abort()
    active.current = null
    const problem = fileProblem(chosen, files.length)
    if (problem) {
      setFlow({ status: 'ready', file: null, error: { key: problem } })
      return
    }
    setFlow({ status: 'ready', file: chosen })
  }

  function startRequest() {
    if (active.current) return null
    const controller = new AbortController()
    active.current = controller
    return { controller, signal: AbortSignal.any([controller.signal, AbortSignal.timeout(importTimeout)]) }
  }

  async function preview(file: File) {
    const request = startRequest()
    if (!request) return
    const { controller, signal } = request
    setFlow({ status: 'previewing', file })
    try {
      const data = await previewImport(mode, file, token, signal)
      signal.throwIfAborted()
      setFlow({ status: 'review', file, data, policy: data.duplicate_sample_ids.length ? null : 'skip', blanksConfirmed: false })
    } catch (error) {
      if (controller.signal.aborted) return
      const failure = requestProblem(error) ?? { key: 'failedRequest', requestId: error instanceof ApiError ? error.requestId : null }
      setFlow({ status: 'ready', file, error: failure })
    } finally {
      if (active.current === controller) active.current = null
    }
  }

  async function save(review: Review, policy: DuplicatePolicy) {
    const { data, file } = review
    const input = data.preview_token
      ? { mode: 'create' as const, file, token: data.preview_token, ids: data.duplicate_sample_ids, policy }
      : { mode: 'update' as const, file }
    const request = startRequest()
    if (!request) return
    const { controller, signal } = request
    setFlow({ status: 'committing' })
    try {
      const data = await commitImport(input, token, signal)
      signal.throwIfAborted()
      setFlow({ status: 'result', data })
    } catch (error) {
      if (controller.signal.aborted) return
      const failure = requestProblem(error)
      if (failure?.key === 'limited') {
        setFlow({ ...review, error: failure })
        return
      }
      setFlow(failure
        ? { status: 'ready', file, error: failure }
        : { status: 'uncertain', requestId: error instanceof ApiError ? error.requestId : null })
    } finally {
      active.current = null
    }
  }

  function confirmLeave(event: MouseEvent<HTMLAnchorElement>) {
    if (committing && !window.confirm(t.leave)) event.preventDefault()
  }

  const file = 'file' in flow ? flow.file : null
  const complete = flow.status === 'result' || flow.status === 'uncertain'
  return (
    <section className="ws-page samples-import">
      <PageHeading title={t.title} description={t.subtitle}
        actions={<>
          <Link className="ws-control" to="/guide#import" onClick={confirmLeave}>{t.guideLink}</Link>
          <Link className="ws-control" to={back} onClick={confirmLeave}>{canView ? t.back : t.home}</Link>
        </>} />
      <div className="ws-stack">
        <ImportSteps current={stepOf(flow)} hasFile={file !== null} />
        <div className="ws-surface">
          <div className="ws-surface-body">
            <ModePicker mode={mode} canCreate={canCreate} canUpdate={canUpdate} disabled={committing || complete} onChange={choose} />
          </div>
          <div className="ws-surface-body import-intake">
            <ImportTemplate key={mode} mode={mode} token={token} listQuery={listQuery} signInAgain={signInAgain} />
            {!complete && <FilePicker file={file} flow={flow} onPick={pick} signInAgain={signInAgain}
              onPreview={candidate => { void preview(candidate) }} />}
          </div>
        </div>
        {committing && <output className="ws-surface ws-surface-body ws-section-note">{t.saving}</output>}
        {flow.status === 'review' && (
          <section className="ws-surface ws-surface-body import-stage" aria-labelledby="import-review">
            <h2 className="ws-section-title" id="import-review" ref={heading} tabIndex={-1}>{t.review}</h2>
            <ReviewContent review={flow} canOverwrite={canUpdate} onPolicy={policy => setFlow({ ...flow, policy })}
              onConfirmBlanks={blanksConfirmed => setFlow({ ...flow, blanksConfirmed })}
              onSave={policy => { void save(flow, policy) }} signInAgain={signInAgain} />
          </section>
        )}
        {complete && (
          <section className="ws-surface ws-surface-body import-stage" aria-labelledby="import-result">
            <h2 className="ws-section-title" id="import-result" ref={heading} tabIndex={-1}>{t.result}</h2>
            {flow.status === 'result' ? <ResultContent data={flow.data} /> : <UncertainResult text={t.uncertain} requestId={flow.requestId} />}
            <button type="button" className="ws-control import-submit" onClick={reset}>{t.again}</button>
          </section>
        )}
      </div>
    </section>
  )
}

/** 0 = mode and template, 1 = file, 2 = review, 3 = result. Mode and template stay editable until a file is checked. */
function stepOf(flow: Flow): number {
  if (flow.status === 'review' || flow.status === 'committing') return 2
  if (flow.status === 'result' || flow.status === 'uncertain') return 3
  return flow.status === 'previewing' || flow.file ? 1 : 0
}

function ImportSteps({ current, hasFile }: { current: number; hasFile: boolean }) {
  const { locale } = useLocale()
  const t = importCopy[locale]
  const labels = [t.stepMode, t.stepFile, t.stepReview, t.stepResult]
  return (
    <ol className="import-steps" aria-label={t.steps}>
      {labels.map((label, index) => (
        <li key={label} aria-current={index === current ? 'step' : undefined} data-done={index < current || (index === 0 && hasFile)}>
          <span aria-hidden="true">{index === 0 && hasFile || index < current ? '✓' : index + 1}</span>{label}
        </li>
      ))}
    </ol>
  )
}

function UncertainResult({ text, requestId }: { text: string; requestId: string | null }) {
  return <div role="alert" className="import-error"><p>{text}</p><RequestId value={requestId} /></div>
}
