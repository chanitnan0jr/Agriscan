import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState, type ComponentProps, type DragEvent, type MouseEvent, type Ref } from 'react'
import { Link, useOutletContext, useSearchParams } from 'react-router'
import { ApiError } from '../../shared/api/client'
import { appCopy, useLocale } from '../../shared/i18n/locale'
import { importCopy, maxImportBytes } from './importCopy'
import { commitImport, importListKey, importTimeout, isRunning, previewImport, type DuplicatePolicy,
  type ImportJob as ImportJobRecord, type ImportMode, type ImportPreview } from './importApi'
import { ImportHistory } from './ImportHistory'
import { ImportJob } from './ImportJob'
import { ImportFailures, ImportIDs } from './ImportReport'
import { ImportTemplate } from './ImportTemplate'
import { sampleCopy } from './copy'
import { parseSampleCriteria } from './sampleCriteria'
import type { SamplesOutletContext } from './SamplesBoundary'
import { ModalDialog } from '../../shared/ui/ModalDialog'
import { StatStrip } from '../../shared/ui/StatStrip'

type FailureKey = 'invalidFormat' | 'invalidRequest' | 'denied' | 'expired' | 'limited' | 'reportLimit'
  | 'verifyAgain' | 'busy' | 'tooSlow' | 'failedRequest' | 'unsupported' | 'empty' | 'tooBig' | 'oneFile'
type Failure =
  | { key: FailureKey; detail?: string; requestId?: string | null }
  | { key: 'missingColumns'; missing: readonly string[]; requestId?: string | null }

type Review = { status: 'review'; file: File; data: ImportPreview; policy: DuplicatePolicy | null; blanksConfirmed: boolean; error?: Failure }
type Choosing =
  | { status: 'ready'; file: File | null; error?: Failure }
  | { status: 'previewing'; file: File }
type Flow =
  | Choosing
  | Review
  | { status: 'committing'; file: File }
  | { status: 'job'; id: number }
  | { status: 'uncertain'; requestId: string | null }

const uploadIcon = 'M12 15V3m-4 4 4-4 4 4M5 14v6h14v-6'

function fileProblem(file: File, count: number): FailureKey | null {
  if (count !== 1) return 'oneFile'
  if (!/\.(csv|xlsx)$/i.test(file.name)) return 'unsupported'
  if (!file.size) return 'empty'
  return file.size > maxImportBytes ? 'tooBig' : null
}

const reportedProblems = new Map<string, FailureKey>([
  ['VALIDATION_ERROR', 'invalidRequest'], ['INVALID_FILE_FORMAT', 'invalidFormat'],
  ['FILE_TOO_LARGE', 'reportLimit'], ['RATE_LIMIT_EXCEEDED', 'limited'], ['PREVIEW_INVALID', 'verifyAgain'],
  ['IMPORT_IN_PROGRESS', 'busy'], ['UPLOAD_TIMEOUT', 'tooSlow'],
])

function requestProblem(error: unknown): Failure | null {
  if (!(error instanceof ApiError)) return null
  const { requestId } = error
  if (error.status === 401) return { key: 'expired', requestId }
  if (error.status === 403) return { key: 'denied', requestId }
  const key = reportedProblems.get(error.code)
  if (!key) return null
  if (key === 'invalidFormat' && error.missingColumns.length) {
    return { key: 'missingColumns', requestId, missing: error.missingColumns }
  }
  return key === 'invalidFormat' || key === 'invalidRequest'
    ? { key, requestId, detail: error.detail }
    : { key, requestId }
}

function FailureMessage({ failure, signInAgain }: { failure: Failure; signInAgain: () => void }) {
  const { locale } = useLocale()
  return (
    <div role="alert" className="import-error">
      <p>{failure.key === 'missingColumns'
        ? importCopy[locale].missingColumns.replace('{columns}', failure.missing.join(', '))
        : importCopy[locale][failure.key]}</p>
      {failure.key !== 'missingColumns' && failure.detail && <p>{failure.detail}</p>}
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

function ModePicker({ mode, onChange }: { mode: ImportMode; onChange: (mode: ImportMode) => void }) {
  const { locale } = useLocale()
  const t = importCopy[locale]
  return (
    <fieldset>
      <legend className="sr-only">{t.mode}</legend>
      <div className="ws-segment">
        <label><input name="mode" type="radio" checked={mode === 'create'} onChange={() => onChange('create')} /><span>{t.create}</span></label>
        <label><input name="mode" type="radio" checked={mode === 'update'} onChange={() => onChange('update')} /><span>{t.update}</span></label>
      </div>
    </fieldset>
  )
}

function FilePicker({ flow, onPick, onPreview, signInAgain }: {
  flow: Choosing; onPick: (files: FileList | null) => void; onPreview: (file: File) => void; signInAgain: () => void
}) {
  const { locale } = useLocale()
  const t = importCopy[locale]
  const { file } = flow
  function drop(event: DragEvent<HTMLInputElement>) {
    event.preventDefault()
    onPick(event.dataTransfer.files)
  }
  return (
    <div className="import-file">
      <label className="import-drop">
        <span className="import-drop-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
            <path d={uploadIcon} />
          </svg>
        </span>
        <span aria-hidden="true">{t.file}</span>
        <span id="import-formats" className="ws-section-note">{t.formats}</span>
        <span className="import-filename" id="import-filename" aria-live="polite">{file?.name}</span>
        <input type="file" accept=".csv,.xlsx" aria-label={t.file} aria-describedby="import-formats import-filename"
          onDrop={drop} onDragOver={event => event.preventDefault()} onChange={({ currentTarget }) => {
            onPick(currentTarget.files)
            // ponytail: keep the native input mounted and let the user select the same file again.
            currentTarget.value = ''
          }} />
      </label>
      {flow.status === 'ready' && flow.error && <FailureMessage failure={flow.error} signInAgain={signInAgain} />}
      {flow.status === 'ready' && <button type="button" className="ws-control ws-primary import-submit" disabled={!file}
        onClick={file ? () => onPreview(file) : undefined}>{t.preview}</button>}
      {flow.status === 'previewing' && <output className="ws-section-note">{t.previewing}</output>}
    </div>
  )
}

function ChooseStep({ heading, mode, showModes, onMode, onRecent, token, listQuery, templateAccess, ...picker }: {
  heading: Ref<HTMLHeadingElement>
  mode: ImportMode
  showModes: boolean
  onMode: (mode: ImportMode) => void
  onRecent: (() => void) | null
  token: string
  listQuery: string
  templateAccess: Pick<ComponentProps<typeof ImportTemplate>, 'updateScope' | 'userId'>
  flow: Choosing
  onPick: (files: FileList | null) => void
  onPreview: (file: File) => void
  signInAgain: () => void
}) {
  const { locale } = useLocale()
  const t = importCopy[locale]
  return (
    <section className="import-stage" aria-labelledby="import-choose">
      <h3 className="ws-section-title" id="import-choose" ref={heading} tabIndex={-1}>{t.chooseTitle}</h3>
      {showModes && <ModePicker mode={mode} onChange={onMode} />}
      <div className="import-when">
        <h4>{showModes ? t.whenToUse : t[mode]}</h4>
        <p>{mode === 'create' ? t.createWhen : t.updateWhen}</p>
        <p className="ws-section-note">{mode === 'create' ? t.createHelp : t.updateHelp}</p>
      </div>
      <ImportTemplate key={mode} mode={mode} token={token} listQuery={listQuery} signInAgain={picker.signInAgain} {...templateAccess} />
      <FilePicker {...picker} />
      {onRecent && <button type="button" className="ws-control" onClick={onRecent}>{t.recent}</button>}
    </section>
  )
}

function ReviewStep({ heading, flow, onBack, onChange, onSave, ...content }: {
  heading: Ref<HTMLHeadingElement>
  flow: Review | Extract<Flow, { status: 'committing' }>
  onBack: () => void
  canOverwrite: boolean
  onChange: (review: Review) => void
  onSave: (review: Review, policy: DuplicatePolicy) => void
  signInAgain: () => void
}) {
  const { locale } = useLocale()
  const t = importCopy[locale]
  return (
    <section className="import-stage" aria-labelledby="import-review">
      <h3 className="ws-section-title" id="import-review" ref={heading} tabIndex={-1}>{t.review}</h3>
      <div className="import-chosen">
        <p className="import-filename">{flow.file.name}</p>
        {flow.status === 'review' && <button type="button" className="ws-control" onClick={onBack}>{t.anotherFile}</button>}
      </div>
      {flow.status === 'review'
        ? <ReviewContent review={flow} {...content} onPolicy={policy => onChange({ ...flow, policy })}
          onConfirmBlanks={blanksConfirmed => onChange({ ...flow, blanksConfirmed })} onSave={policy => onSave(flow, policy)} />
        : <output className="ws-section-note">{t.saving}</output>}
    </section>
  )
}

function UncertainResult({ heading, requestId, onRecent }: {
  heading: Ref<HTMLHeadingElement>; requestId: string | null; onRecent: (() => void) | null
}) {
  const { locale } = useLocale()
  const t = importCopy[locale]
  return (
    <>
      <h3 className="ws-section-title" id="import-result" ref={heading} tabIndex={-1}>{t.result}</h3>
      <div role="alert" className="import-error"><p>{t.uncertain}</p><RequestId value={requestId} /></div>
      {onRecent && <button type="button" className="ws-control import-submit" onClick={onRecent}>{t.recent}</button>}
    </>
  )
}

/** 0 = mode and template, 1 = file, 2 = review, 3 = result. Mode and template stay editable until a file is checked. */
function stepOf(flow: Flow): number {
  if (flow.status === 'review' || flow.status === 'committing') return 2
  if (flow.status === 'job' || flow.status === 'uncertain') return 3
  return flow.status === 'previewing' || flow.file ? 1 : 0
}

function ImportSteps({ flow }: { flow: Flow }) {
  const { locale } = useLocale()
  const t = importCopy[locale]
  const current = stepOf(flow)
  const hasFile = 'file' in flow && flow.file !== null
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

/** Which screen of the pop-up is up; checking a file stays on the choose step. */
function viewOf(flow: Flow, recent: boolean) {
  if (recent) return 'recent'
  return flow.status === 'previewing' ? 'ready' : flow.status
}

/** Focus follows the screen: to the new heading, with the pop-up scrolled back to its top. The first screen keeps the title focus. */
function useViewFocus(view: string) {
  const root = useRef<HTMLDivElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const shown = useRef(view)
  useEffect(() => {
    if (shown.current === view) return
    shown.current = view
    // A recent-imports list or a job focuses its own heading when it mounts.
    heading.current?.focus()
    const body = root.current?.parentElement
    if (body) body.scrollTop = 0
  }, [view])
  return { root, heading }
}

export default function ImportDialog({ jobId, onJob, onClose }: {
  /** The import to show first, or null for the form. */
  jobId: number | null
  /** A running import that the page should keep in view after the pop-up closes. */
  onJob: (id: number) => void
  onClose: () => void
}) {
  const { locale } = useLocale()
  const t = importCopy[locale]
  const { token, canCreate, canUpdate, updateScope, userId, signInAgain } = useOutletContext<SamplesOutletContext>()
  const client = useQueryClient()
  const [params] = useSearchParams()
  const listQuery = parseSampleCriteria(params)?.toString() ?? ''
  const [mode, setMode] = useState<ImportMode>(canCreate ? 'create' : 'update')
  const [flow, setFlow] = useState<Flow>(jobId === null ? { status: 'ready', file: null } : { status: 'job', id: jobId })
  const [recent, setRecent] = useState(false)
  const active = useRef<AbortController | null>(null)
  const { root, heading } = useViewFocus(viewOf(flow, recent))
  const committing = flow.status === 'committing'
  const allowed = canCreate || canUpdate
  useEffect(() => () => active.current?.abort(), [])
  useEffect(() => {
    if (!committing) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [committing])

  function show(next: Flow) {
    active.current?.abort()
    active.current = null
    setFlow(next)
  }

  function clear() {
    show({ status: 'ready', file: null })
  }

  function openJob(job: ImportJobRecord) {
    show({ status: 'job', id: job.id })
    setRecent(false)
    if (isRunning(job)) onJob(job.id)
  }

  function choose(next: ImportMode) {
    clear()
    setMode(next)
  }

  function pick(files: FileList | null) {
    const chosen = files?.[0]
    if (!chosen) return
    const problem = fileProblem(chosen, files.length)
    show(problem ? { status: 'ready', file: null, error: { key: problem } } : { status: 'ready', file: chosen })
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
    setFlow({ status: 'committing', file })
    try {
      const { id } = await commitImport(input, token, signal)
      signal.throwIfAborted()
      setFlow({ status: 'job', id })
      onJob(id)
    } catch (error) {
      if (controller.signal.aborted) return
      const failure = requestProblem(error)
      if (failure?.key === 'limited' || failure?.key === 'busy' || failure?.key === 'tooSlow') {
        setFlow({ ...review, error: failure })
        return
      }
      setFlow(failure
        ? { status: 'ready', file, error: failure }
        : { status: 'uncertain', requestId: error instanceof ApiError ? error.requestId : null })
    } finally {
      active.current = null
      void client.invalidateQueries({ queryKey: importListKey })
    }
  }

  function leaveAllowed() {
    return !committing || window.confirm(t.leave)
  }

  function close() {
    if (leaveAllowed()) onClose()
  }

  function followGuide(event: MouseEvent<HTMLAnchorElement>) {
    if (!leaveAllowed()) event.preventDefault()
  }

  const openRecent = canUpdate ? () => setRecent(true) : null
  const note = allowed && <>{t.subtitle} <Link className="import-guide" to="/guide#import" onClick={followGuide}>{t.guideLink}</Link></>
  return (
    <ModalDialog wide title={t.title} icon={uploadIcon} closeLabel={t.close} note={note} onClose={close}>
      {!allowed && <p>{appCopy[locale].importDenied}</p>}
      {allowed && (
        <div className="import-dialog ws-stack" ref={root}>
          {!recent && <ImportSteps flow={flow} />}
          {recent && (
            <>
              <button type="button" className="ws-control" onClick={() => setRecent(false)}>{t.backToForm}</button>
              <ImportHistory token={token} showPerson={updateScope === 'lab_all_samples'} onOpen={openJob} signInAgain={signInAgain} />
            </>
          )}
          {!recent && (flow.status === 'ready' || flow.status === 'previewing') && (
            <ChooseStep heading={heading} mode={mode} showModes={canCreate && canUpdate} onMode={choose} onRecent={openRecent}
              token={token} listQuery={listQuery} templateAccess={{ updateScope, userId }} flow={flow} onPick={pick} signInAgain={signInAgain}
              onPreview={candidate => { void preview(candidate) }} />
          )}
          {!recent && (flow.status === 'review' || flow.status === 'committing') && (
            <ReviewStep heading={heading} flow={flow} onBack={clear} canOverwrite={canUpdate} signInAgain={signInAgain}
              onChange={setFlow} onSave={(review, policy) => { void save(review, policy) }} />
          )}
          {!recent && (flow.status === 'job' || flow.status === 'uncertain') && (
            <section className="import-stage" aria-labelledby="import-result">
              {flow.status === 'job'
                ? <ImportJob key={flow.id} id={flow.id} token={token} signInAgain={signInAgain} />
                : <UncertainResult heading={heading} requestId={flow.requestId} onRecent={openRecent} />}
              <button type="button" className="ws-control import-submit" onClick={clear}>{t.again}</button>
            </section>
          )}
        </div>
      )}
    </ModalDialog>
  )
}
