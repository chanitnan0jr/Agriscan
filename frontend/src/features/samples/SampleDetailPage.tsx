import { useState } from 'react'
import { useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query'
import { Link, useOutletContext, useSearchParams } from 'react-router'
import { classifyFailure, isAccessRejected } from '../../shared/api/client'
import { formatDate, formatDateTime } from '../../shared/i18n/date'
import { useLocale } from '../../shared/i18n/locale'
import { choiceCopy } from '../../shared/i18n/sampleLabels'
import { PageHeading } from '../../shared/ui/PageHeading'
import { StatStrip } from '../../shared/ui/StatStrip'
import { foodCopy, sampleCopy, statusCopy, unitLabel } from './copy'
import { formCopy } from './formCopy'
import { ProcessApproval } from './ProcessApproval'
import { ProcessTimeline } from './ProcessTimeline'
import { parseSampleCriteria, readSampleID, sampleEditUrl, samplesUrl } from './sampleCriteria'
import { SampleDeleteButton } from './SampleDeleteButton'
import { SampleError } from './SampleError'
import { SampleExportDialog } from './SampleExportDialog'
import { SampleNotice } from './SampleNotice'
import { canEditSample, invalidateSampleQueries } from './sampleWrite'
import type { SamplesOutletContext } from './SamplesBoundary'
import { getSample, type SampleDetail } from './samplesApi'
import './Samples.css'

type ToxinResult = SampleDetail['mycotoxin_results'][number]
type ResultFilter = 'all' | 'positive' | 'zero' | 'lod'

const resultColumns = ['toxin', 'value', 'unit', 'updated'] as const

function formatScreening(value: string | null, detected: string, notDetected: string, unspecified: string): string {
  if (value === 'positive') return detected
  if (value === 'negative') return notDetected
  return unspecified
}

function screeningTone(value: string | null): 'positive' | 'negative' | 'neutral' {
  if (value === 'positive') return 'positive'
  if (value === 'negative') return 'negative'
  return 'neutral'
}

function concentrationTone(result: ToxinResult): 'lod' | 'zero' | 'positive' {
  if (result.is_below_lod) return 'lod'
  return /[1-9]/.test(result.value) ? 'positive' : 'zero'
}

function ResultRow({ result }: { result: ToxinResult }) {
  return (
    <tr>
      <th scope="row">
        <span>{result.label}</span>
        <span className="ms-1.5 font-mono text-xs text-muted">({result.toxin_code})</span>
      </th>
      <td>
        <span className="ws-badge font-mono" data-tone={concentrationTone(result)}>
          {result.is_below_lod ? '<LOD' : result.value}
        </span>
      </td>
      <td className="text-muted">{unitLabel(result.unit)}</td>
      <td className="text-muted tabular-nums">
        <time dateTime={result.updated_at}>{formatDateTime(result.updated_at)}</time>
      </td>
    </tr>
  )
}

type ToneCounts = { readonly positive: number; readonly zero: number; readonly lod: number }

function countResultTones(results: readonly ToxinResult[]): ToneCounts {
  let positive = 0
  let zero = 0
  let lod = 0
  for (const item of results) {
    const tone = concentrationTone(item)
    if (tone === 'positive') positive++
    else if (tone === 'zero') zero++
    else lod++
  }
  return { positive, zero, lod }
}

function ResultsTable({ detail, tones, criteria, editable }: {
  detail: SampleDetail; tones: ToneCounts; criteria: URLSearchParams; editable: boolean
}) {
  const { locale } = useLocale()
  const t = sampleCopy[locale]
  const [filter, setFilter] = useState<ResultFilter>('all')
  const all = detail.mycotoxin_results
  const visible = filter === 'all' ? all : all.filter((item) => concentrationTone(item) === filter)
  const pills: readonly { key: ResultFilter; label: string; count: number }[] = [
    { key: 'all', label: t.filterAll, count: all.length },
    { key: 'positive', label: t.filterDetected, count: tones.positive },
    { key: 'zero', label: t.filterZero, count: tones.zero },
    { key: 'lod', label: t.filterLod, count: tones.lod },
  ]

  return (
    <section className="ws-surface" aria-labelledby="sample-results">
      <div className="ws-surface-body sample-results-head">
        <h2 id="sample-results" className="ws-section-title">{t.results}</h2>
        {all.length > 0 && (
          <fieldset className="sample-result-pills">
            <legend className="sr-only">{t.results}</legend>
            {pills.map(({ key, label, count }) => (
              <button
                key={key}
                type="button"
                aria-pressed={filter === key}
                onClick={() => setFilter(key)}
                className="sample-result-pill"
              >
                {label} ({count})
              </button>
            ))}
          </fieldset>
        )}
      </div>
      {all.length === 0 ? (
        <div className="ws-surface-body">
          <div className="ws-state">
            <output>{t.noResults}</output>
            {editable && (
              <Link to={sampleEditUrl(detail.sample_id, criteria) + '#results'} className="ws-control">{t.recordResults}</Link>
            )}
          </div>
        </div>
      ) : visible.length === 0 ? (
        <div className="ws-surface-body">
          <output className="ws-state">{t.noFilterResults}</output>
        </div>
      ) : (
        <div className="ws-table-frame mt-0">
          {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex, jsx-a11y/prefer-tag-over-role -- Keyboard users scroll the table; a group here avoids a second region with the card's name. */}
          <div className="ws-table-scroll" role="group" aria-label={t.results} tabIndex={0}>
            <table className="ws-table">
              <caption className="sr-only">{t.results}</caption>
              <thead>
                <tr>{resultColumns.map((column) => <th key={column} scope="col">{t[column]}</th>)}</tr>
              </thead>
              <tbody>
                {visible.map((result) => <ResultRow key={result.toxin_code} result={result} />)}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  )
}

function day(iso: string | null) {
  return iso ? <time dateTime={iso}>{formatDate(iso)}</time> : null
}

/** The form's word for a stored choice; a code the form does not know is shown as sent. */
function choiceLabel(labels: Readonly<Record<string, string>>, value: string | null) {
  return value && (labels[value] ?? value)
}

function KeyInfo({ detail }: { detail: SampleDetail }) {
  const { locale } = useLocale()
  const t = sampleCopy[locale]
  const f = formCopy[locale]
  const choices = choiceCopy[locale]
  const commodity = detail.food_feed_type ? (
    <span className="samples-food-feed">
      <span>{detail.sub_type}</span>
      <span className="ws-badge" data-tone="neutral">{foodCopy[locale][detail.food_feed_type]}</span>
    </span>
  ) : detail.sub_type
  const fields = [
    [t.commodity, commodity], [t.region, detail.region], [t.province, detail.province],
    [t.district, detail.district], [t.collected, day(detail.collection_date)], [t.received, day(detail.received_at)],
    [f.purpose, choiceLabel(choices.purpose, detail.purpose)],
    [f.sampleType, choiceLabel(choices.sample_type, detail.sample_type)],
    [f.processingType, choiceLabel(choices.processing_type, detail.processing_type)],
    [f.collectedBy, detail.collected_by], [t.recordedBy, detail.recorded_by_name],
  ] as const

  return (
    <section className="ws-surface" aria-labelledby="sample-key-info">
      <div className="ws-surface-body">
        <h2 id="sample-key-info" className="ws-section-title">{t.keyInfo}</h2>
        <dl className="sample-detail-fields">
          {fields.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value || t.unspecified}</dd>
            </div>
          ))}
          <div className="sample-detail-notes">
            <dt>{t.notes}</dt>
            <dd>{detail.additional_info || t.unspecified}</dd>
          </div>
        </dl>
      </div>
    </section>
  )
}

function DetailStats({ detail, tones }: { detail: SampleDetail; tones: ToneCounts }) {
  const { locale } = useLocale()
  const t = sampleCopy[locale]

  return (
    <StatStrip stats={[
      { label: t.tested, value: detail.tested_toxin_count },
      { label: t.positive, value: <span className={detail.positive_toxin_count > 0 ? 'font-semibold text-danger' : undefined}>{detail.positive_toxin_count}</span> },
      { label: t.statZero, value: <span className={tones.zero > 0 ? 'text-info' : undefined}>{tones.zero}</span> },
      { label: t.statBelowLod, value: <span className={tones.lod > 0 ? 'text-muted' : undefined}>{tones.lod}</span> },
    ]} />
  )
}

function DetailContent({ query, detail, criteria, onApproved }: {
  query: UseQueryResult<SampleDetail>; detail: SampleDetail | undefined; criteria: URLSearchParams; onApproved: (saved: SampleDetail) => void
}) {
  const { locale } = useLocale()
  const t = sampleCopy[locale]
  const { signInAgain, canAdvanceProcess, canReverseProcess, editScope, userId } = useOutletContext<SamplesOutletContext>()

  if (query.isPending) {
    return (
      <div className="ws-state ws-state-inline">
        <svg viewBox="0 0 24 24" className="ws-spinner size-5 text-brand" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
          <path d="M21 12a9 9 0 1 1-6.2-8.56" />
        </svg>
        <output className="text-sm font-semibold text-muted">{t.loading}</output>
      </div>
    )
  }
  const failure = query.error && <SampleError error={query.error} onRetry={() => { void query.refetch() }} onSignIn={signInAgain} />
  if (!detail) return failure

  const tones = countResultTones(detail.mycotoxin_results)

  return (
    <div className="ws-stack">
      {failure}
      <DetailStats detail={detail} tones={tones} />
      <div className="sample-detail-grid">
        <div className="sample-detail-main">
          <KeyInfo detail={detail} />
          <ResultsTable
            detail={detail}
            tones={tones}
            criteria={criteria}
            editable={canEditSample(editScope, userId, detail.recorded_by_id)}
          />
        </div>
        <aside className="sample-detail-aside">
          {(canAdvanceProcess || canReverseProcess) && <ProcessApproval detail={detail} onSaved={onApproved} onReload={() => { void query.refetch() }} />}
          <ProcessTimeline logs={detail.process_logs} flagged={detail.status === 'flagged'} />
        </aside>
      </div>
    </div>
  )
}

function DetailExport({ id, criteria }: { id: string; criteria: URLSearchParams }) {
  const { locale } = useLocale()
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className="ws-control" onClick={() => setOpen(true)}>{sampleCopy[locale].exportThisSample}</button>
      {open && <SampleExportDialog criteria={criteria} sampleId={id} onClose={() => setOpen(false)} />}
    </>
  )
}

function DetailActions({ id, criteria, detail }: { id: string; criteria: URLSearchParams; detail: SampleDetail | undefined }) {
  const { locale } = useLocale()
  const t = sampleCopy[locale]
  const f = formCopy[locale]
  const { canExport, canDelete, editScope, userId, token, signInAgain } = useOutletContext<SamplesOutletContext>()
  const editable = detail !== undefined && canEditSample(editScope, userId, detail.recorded_by_id)
  return (
    <>
      <Link to={samplesUrl(criteria)} className="ws-control">{t.back}</Link>
      {canExport && <DetailExport id={id} criteria={criteria} />}
      {editable && <Link to={sampleEditUrl(id, criteria)} className="ws-control ws-primary">{f.edit}</Link>}
      {canDelete && <SampleDeleteButton id={id} token={token} criteria={criteria} onSignIn={signInAgain} />}
    </>
  )
}

function LoadedDetail({ id, criteria }: { id: string; criteria: URLSearchParams }) {
  const { locale } = useLocale()
  const t = sampleCopy[locale]
  const { token, scope } = useOutletContext<SamplesOutletContext>()
  const client = useQueryClient()
  const queryKey = ['sample-detail', scope, id]
  const query = useQuery({ queryKey, queryFn: ({ signal }) => getSample(id, token, signal) })
  // A failed reload keeps the sample on screen, unless the access is gone or the sample itself is.
  const gone = isAccessRejected(query.error) || classifyFailure(query.error).kind === 'missing'
  const detail = gone ? undefined : query.data
  const meta = detail ? (
    <>
      <span className="ws-status" data-tone={detail.status}>
        <i aria-hidden="true" />
        {statusCopy[locale][detail.status]}
      </span>
      <span className="ws-badge" data-tone={screeningTone(detail.screening_result)}>
        {formatScreening(detail.screening_result, t.detected, t.notDetected, t.unspecified)}
      </span>
    </>
  ) : undefined
  const description = detail ? `${detail.sub_type} · ${detail.province}, ${detail.region}` : undefined

  // The approval answers with the refreshed detail: show it now and mark the list and counts stale.
  function approved(saved: SampleDetail) {
    invalidateSampleQueries(client)
    client.setQueryData(queryKey, saved)
  }
  return (
    <>
      <PageHeading
        title={id}
        meta={meta}
        description={description}
        className="sample-detail-heading"
        actions={<DetailActions id={id} criteria={criteria} detail={detail} />}
      />
      <SampleNotice />
      <DetailContent query={query} detail={detail} criteria={criteria} onApproved={approved} />
    </>
  )
}

export default function SampleDetailPage() {
  const { locale } = useLocale()
  const t = sampleCopy[locale]
  const [params] = useSearchParams()
  const id = readSampleID(params)
  const criteria = parseSampleCriteria(params) ?? new URLSearchParams()

  return (
    <section className="ws-page">
      {id ? <LoadedDetail key={id} id={id} criteria={criteria} /> : (
        <>
          <PageHeading title={t.detail} actions={<Link to={samplesUrl(criteria)} className="ws-control">{t.back}</Link>} />
          <p role="alert" className="ws-alert ws-alert-title">
            {t.invalidId}
          </p>
        </>
      )}
    </section>
  )
}
