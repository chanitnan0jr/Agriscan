import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ApiError } from '../../shared/api/client'
import { appCopy, fillTemplate, useLocale } from '../../shared/i18n/locale'
import { downloadPrefilledTemplate, downloadTemplate, listTemplateColumns, type ImportMode } from './importApi'
import { importCopy } from './importCopy'
import type { SamplesOutletContext } from './SamplesBoundary'
import { canEditSample } from './sampleWrite'
import { listSamples, saveSampleFile } from './samplesApi'

type TemplateProps = {
  mode: ImportMode
  token: string
  listQuery: string
  updateScope: SamplesOutletContext['updateScope']
  userId: number
  signInAgain: () => void
}

type Download = { blob: Blob; filename: string }
type Status = { kind: 'ready' | 'pending' } | { kind: 'error'; error: unknown }

export function ImportTemplate({ mode, token, listQuery, updateScope, userId, signInAgain }: TemplateProps) {
  const { locale } = useLocale()
  const t = importCopy[locale]
  const [prefill, setPrefill] = useState(false)
  const [status, setStatus] = useState<Status>({ kind: 'ready' })
  const active = useRef<AbortController | null>(null)
  useEffect(() => () => active.current?.abort(), [])

  async function download(load: (signal: AbortSignal) => Promise<Download>) {
    if (active.current) return
    const controller = new AbortController()
    active.current = controller
    setStatus({ kind: 'pending' })
    try {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(60_000)])
      const file = await load(signal)
      signal.throwIfAborted()
      saveSampleFile(file.blob, file.filename)
      setStatus({ kind: 'ready' })
    } catch (error) {
      if (!controller.signal.aborted) setStatus({ kind: 'error', error })
    } finally {
      active.current = null
    }
  }

  const pending = status.kind === 'pending'
  return (
    <section className="import-template" aria-labelledby="import-template-title">
      <div className="import-template-row">
        <div>
          <h4 id="import-template-title">{t.template}</h4>
          <p className="ws-section-note">{mode === 'create' ? t.createTemplateNote : t.updateTemplateNote}</p>
        </div>
        <div className="import-controls">
          <button type="button" className="ws-control" disabled={pending} onClick={() => void download(signal => downloadTemplate(mode, 'csv', token, signal))}>CSV</button>
          <button type="button" className="ws-control" disabled={pending} onClick={() => void download(signal => downloadTemplate(mode, 'xlsx', token, signal))}>Excel (.xlsx)</button>
        </div>
      </div>
      {pending && <output className="ws-section-note">{t.downloading}</output>}
      {mode === 'update' && (
        <div className="import-prefill">
          <button type="button" className="ws-control" aria-expanded={prefill}
            onClick={() => setPrefill(value => !value)}>{t.prefilled}</button>
          {prefill && <PrefillOptions token={token} query={listQuery} pending={pending} updateScope={updateScope}
            userId={userId} onDownload={(ids, columns) => {
            void download(signal => downloadPrefilledTemplate(ids, columns, token, signal))
          }} onSignIn={signInAgain} />}
        </div>
      )}
      {status.kind === 'error' && <TemplateError error={status.error} onSignIn={signInAgain} />}
    </section>
  )
}

function TemplateError({ error, onSignIn }: { error: unknown; onSignIn: () => void }) {
  const { locale } = useLocale()
  const expired = error instanceof ApiError && error.status === 401
  const t = importCopy[locale]
  return (
    <div role="alert" className="import-error">
      <p>{expired ? t.expired : t.templateFailed}</p>
      {expired && <button className="ws-control" type="button" onClick={onSignIn}>{appCopy[locale].signIn}</button>}
    </div>
  )
}

function PrefillOptions({ query, token, pending, updateScope, userId, onDownload, onSignIn }: {
  updateScope: TemplateProps['updateScope']
  userId: number
  query: string
  token: string
  pending: boolean
  onDownload: (ids: string[], columns: string[]) => void
  onSignIn: () => void
}) {
  const { locale } = useLocale()
  const t = importCopy[locale]
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set())
  const records = useQuery({
    queryKey: ['import-template-samples', query],
    queryFn: ({ signal }) => listSamples(query, token, signal),
  })
  const layout = useQuery({
    queryKey: ['import-template-columns'],
    queryFn: ({ signal }) => listTemplateColumns(token, signal),
  })
  if (records.isError || layout.isError) return <TemplateError error={records.error ?? layout.error} onSignIn={onSignIn} />
  if (records.isPending || layout.isPending) return <output>{appCopy[locale].loading}</output>
  const { data } = records.data
  if (!data.length) return <p>{t.prefilledEmpty}</p>
  const ids = data
    .filter((row) => canEditSample(updateScope, userId, row.recorded_by_id ?? null))
    .map((row) => row.sample_id)
  if (!ids.length) return <p>{t.prefilledOwnOnly}</p>
  const summary = ids.length === data.length
    ? `${t.prefilledRows} · ${ids.length}`
    : fillTemplate(t.prefilledPartial, { eligible: String(ids.length), total: String(data.length) })

  function select(column: string) {
    setSelected((current) => {
      const next = new Set(current)
      if (!next.delete(column)) next.add(column)
      return next
    })
  }

  return (
    <fieldset className="import-column-picker" disabled={pending}>
      <legend>{t.prefilledFields}</legend>
      <p>{summary}</p>
      <div className="import-column-options">
        {layout.data.map(column => (
          <label key={column}>
            <input type="checkbox" checked={selected.has(column)} onChange={() => select(column)} />
            {column === 'screening_result' ? t.screening : column}
          </label>
        ))}
      </div>
      <button type="button" className="ws-control" disabled={!selected.size}
        onClick={() => onDownload(ids, [...selected])}>{t.prefilledDownload}</button>
    </fieldset>
  )
}
