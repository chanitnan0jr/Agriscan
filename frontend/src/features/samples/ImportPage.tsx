import { useEffect, useRef, useState, type DragEvent, type MouseEvent } from 'react'
import { Link, useLocation, useOutletContext, useSearchParams } from 'react-router'
import { ApiError, isRecord } from '../../shared/api/client'
import { appCopy, useLocale } from '../../shared/i18n/locale'
import { importCopy } from './importCopy'
import { commitImport, importTimeout, maxImportBytes, previewImport, type DuplicatePolicy,
  type ImportMode, type ImportPreview, type ImportResult } from './importApi'
import { ImportCounts, ImportFailures, ImportIDs } from './ImportReport'
import { ImportTemplate } from './ImportTemplate'
import { sampleCopy } from './copy'
import { parseSampleCriteria } from './sampleCriteria'
import type { SamplesOutletContext } from './SamplesBoundary'

type FailureKey = 'invalidFormat' | 'invalidRequest' | 'denied' | 'expired' | 'limited' | 'reportLimit'
  | 'verifyAgain' | 'failedRequest' | 'unsupported' | 'empty' | 'tooBig' | 'oneFile'
type Failure = { key: FailureKey; detail?: string; requestId?: string | null }

type Review = { status: 'review'; file: File; data: ImportPreview; policy: DuplicatePolicy | null; error?: Failure }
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
      {failure.key === 'expired' && <button type="button" className="samples-control" onClick={signInAgain}>{appCopy[locale].signIn}</button>}
    </div>
  )
}

function RequestId({ value }: { value: string | null | undefined }) {
  const { locale } = useLocale()
  return value ? <p>{sampleCopy[locale].requestId} · <code>{value}</code></p> : null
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
        <label><input type="radio" name="duplicate-policy" checked={review.policy === 'skip'} onChange={() => onPolicy('skip')} />{t.skip}</label>
        {canOverwrite && (
          <label><input type="radio" name="duplicate-policy" checked={review.policy === 'overwrite'} onChange={() => onPolicy('overwrite')} />{t.overwrite}</label>
        )}
        {review.policy === 'overwrite' && <p>{t.overwriteHelp}</p>}
      </fieldset>
    </>
  )
}

function ReviewContent({ review, canOverwrite, onPolicy, onSave, signInAgain }: {
  review: Review
  canOverwrite: boolean
  onPolicy: (policy: DuplicatePolicy) => void
  onSave: (policy: DuplicatePolicy) => void
  signInAgain: () => void
}) {
  const { locale } = useLocale()
  const t = importCopy[locale]
  const { data: stats, policy } = review
  return (
    <>
      <ImportCounts counts={[[t.total, stats.total_rows], [t.valid, stats.valid_rows]]} />
      <p>{t.reviewNote}</p>
      <DuplicateChoice review={review} canOverwrite={canOverwrite} onPolicy={onPolicy} />
      <ImportIDs ids={stats.unmatched_sample_ids} label={t.missing} />
      <ImportFailures rows={stats.failed_rows} />
      {review.error && <FailureMessage failure={review.error} signInAgain={signInAgain} />}
      <button type="button" className="import-primary" disabled={stats.valid_rows === 0 || policy === null}
        onClick={policy === null ? undefined : () => onSave(policy)}>{t.save}</button>
    </>
  )
}

function ResultContent({ data }: { data: ImportResult }) {
  const { locale } = useLocale()
  const t = importCopy[locale]
  const written = data.created_count + data.overwritten_count + data.updated_count
  return (
    <>
      <ImportCounts counts={[[t.created, data.created_count], [t.overwritten, data.overwritten_count], [t.updated, data.updated_count], [t.skipped, data.skipped_count]]} />
      {written === 0 && <p>{t.noWrites}</p>}
      {written > 0 && (data.failed_rows.length > 0 || data.unmatched_sample_ids.length > 0) && <p>{t.partial}</p>}
      {data.failed_rows.some(row => row.code === 'DUPLICATE_REQUIRES_CONFIRMATION') && <p>{t.newDuplicates}</p>}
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
    <fieldset className="import-step import-modes" disabled={disabled}>
      <legend>{t.mode}</legend>
      <div className="import-controls">
        {canCreate && <label><input name="mode" type="radio" checked={mode === 'create'} onChange={() => onChange('create')} />{t.create}</label>}
        {canUpdate && <label><input name="mode" type="radio" checked={mode === 'update'} onChange={() => onChange('update')} />{t.update}</label>}
      </div>
      <p>{mode === 'create' ? t.createHelp : t.updateHelp}</p>
    </fieldset>
  )
}

function FilePicker({ file, flow, onPick, onPreview, signInAgain }: {
  file: File | null; flow: Flow; onPick: (files: FileList | null) => void; onPreview: (file: File) => void; signInAgain: () => void
}) {
  const { locale } = useLocale()
  const t = importCopy[locale]
  const locked = flow.status === 'committing' || flow.status === 'result' || flow.status === 'uncertain'
  function drop(event: DragEvent<HTMLInputElement>) {
    event.preventDefault()
    if (locked) return
    event.currentTarget.value = ''
    onPick(event.dataTransfer.files)
  }
  return (
    <div className="import-step">
      <label className="import-drop">
        <span aria-hidden="true">{t.file}</span>
        <span className="import-filename" id="import-filename" aria-live="polite">{file?.name}</span>
        <input type="file" accept=".csv,.xlsx" disabled={locked} aria-label={t.file} aria-describedby="import-formats import-filename"
          onDrop={drop} onDragOver={event => event.preventDefault()} onChange={event => onPick(event.currentTarget.files)} />
      </label>
      <p id="import-formats">{t.formats}</p>
      {flow.status === 'ready' && flow.error && <FailureMessage failure={flow.error} signInAgain={signInAgain} />}
      {flow.status === 'ready' && <button type="button" className="import-primary" disabled={!file}
        onClick={file ? () => onPreview(file) : undefined}>{t.preview}</button>}
      {flow.status === 'previewing' && <output>{t.previewing}</output>}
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
  const [picker, setPicker] = useState(0)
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
    setPicker(value => value + 1)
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
      setPicker(value => value + 1)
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
      setFlow({ status: 'review', file, data, policy: data.duplicate_sample_ids.length ? null : 'skip' })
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
    <section className="samples-workspace samples-import">
      <header className="samples-page-heading">
        <div><h1>{t.title}</h1><p>{t.subtitle}</p></div>
        <Link className="samples-control" to={back} onClick={confirmLeave}>{canView ? t.back : t.home}</Link>
      </header>
      <div className="import-surface">
        <ModePicker mode={mode} canCreate={canCreate} canUpdate={canUpdate} disabled={committing || complete} onChange={choose} />
        <ImportTemplate key={mode} mode={mode} token={token} listQuery={listQuery} signInAgain={signInAgain} />
        {!complete && <FilePicker key={picker} file={file} flow={flow} onPick={pick} signInAgain={signInAgain}
          onPreview={candidate => { void preview(candidate) }} />}
        {committing && <output className="import-step">{t.saving}</output>}
        {flow.status === 'review' && (
          <section className="import-step" aria-labelledby="import-review">
            <h2 id="import-review" ref={heading} tabIndex={-1}>{t.review}</h2>
            <ReviewContent review={flow} canOverwrite={canUpdate} onPolicy={policy => setFlow({ ...flow, policy })}
              onSave={policy => { void save(flow, policy) }} signInAgain={signInAgain} />
          </section>
        )}
        {complete && (
          <section className="import-step" aria-labelledby="import-result">
            <h2 id="import-result" ref={heading} tabIndex={-1}>{t.result}</h2>
            {flow.status === 'result' ? <ResultContent data={flow.data} /> : <UncertainResult text={t.uncertain} requestId={flow.requestId} />}
            <button type="button" className="samples-control" onClick={reset}>{t.again}</button>
          </section>
        )}
      </div>
    </section>
  )
}

function UncertainResult({ text, requestId }: { text: string; requestId: string | null }) {
  return <div role="alert" className="import-error"><p>{text}</p><RequestId value={requestId} /></div>
}
