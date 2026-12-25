import { useState } from 'react'
import { useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query'
import { Link, useOutletContext, useSearchParams } from 'react-router'
import { formatDate, formatDateTime } from '../../shared/i18n/date'
import { useLocale } from '../../shared/i18n/locale'
import { PageHeading } from '../../shared/ui/PageHeading'
import { StatStrip } from '../../shared/ui/StatStrip'
import { sampleCopy, statusCopy, unitLabel } from './copy'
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

function ResultsTable({ detail }: { detail: SampleDetail }) {
  const { locale } = useLocale()
  const t = sampleCopy[locale]

  return (
    <section className="ws-surface" aria-labelledby="sample-results">
      <div className="ws-surface-body">
        <h2 id="sample-results" className="ws-section-title">{t.results}</h2>
      </div>
      {detail.mycotoxin_results.length === 0 ? (
        <div className="ws-surface-body">
          <output className="ws-state">{t.noResults}</output>
        </div>
      ) : (
        <div className="ws-table-frame">
          {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Keyboard users can scroll the table. */}
          <section className="ws-table-scroll" aria-label={t.results} tabIndex={0}>
            <table className="ws-table">
              <caption className="sr-only">{t.results}</caption>
              <thead>
                <tr>{resultColumns.map((column) => <th key={column} scope="col">{t[column]}</th>)}</tr>
              </thead>
              <tbody>
                {detail.mycotoxin_results.map((result) => <ResultRow key={result.toxin_code} result={result} />)}
              </tbody>
            </table>
          </section>
        </div>
      )}
    </section>
  )
}

function day(iso: string | null) {
  return iso ? <time dateTime={iso}>{formatDate(iso)}</time> : null
}

function KeyInfo({ detail }: { detail: SampleDetail }) {
  const { locale } = useLocale()
  const t = sampleCopy[locale]
  const fields = [
    [t.commodity, detail.sub_type], [t.region, detail.region], [t.province, detail.province],
    [t.district, detail.district], [t.collected, day(detail.collection_date)], [t.received, day(detail.received_at)],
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

function DetailStats({ detail }: { detail: SampleDetail }) {
  const { locale } = useLocale()
  const t = sampleCopy[locale]
  const screening = formatScreening(detail.screening_result, t.detected, t.notDetected, t.unspecified)

  return (
    <StatStrip stats={[
      { label: t.tested, value: detail.tested_toxin_count },
      { label: t.positive, value: <span className={detail.positive_toxin_count > 0 ? 'font-semibold text-danger' : undefined}>{detail.positive_toxin_count}</span> },
      {
        label: t.status,
        value: (
          <span className="ws-badge" data-tone={detail.status}>
            <span className="ws-dot" data-tone={detail.status} aria-hidden="true" />
            {statusCopy[locale][detail.status]}
          </span>
        ),
      },
      { label: t.screening, value: <span className="ws-badge" data-tone={screeningTone(detail.screening_result)}>{screening}</span> },
    ]} />
  )
}

function DetailContent({ query, onApproved }: { query: UseQueryResult<SampleDetail>; onApproved: (saved: SampleDetail) => void }) {
  const { locale } = useLocale()
  const t = sampleCopy[locale]
  const { signInAgain, canAdvanceProcess } = useOutletContext<SamplesOutletContext>()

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
  if (query.isError) return <SampleError error={query.error} onRetry={() => { void query.refetch() }} onSignIn={signInAgain} />

  return (
    <div className="ws-stack">
      <DetailStats detail={query.data} />
      <KeyInfo detail={query.data} />
      <ResultsTable detail={query.data} />
      <ProcessTimeline logs={query.data.process_logs} flagged={query.data.status === 'flagged'} />
      {canAdvanceProcess && <ProcessApproval detail={query.data} onSaved={onApproved} onReload={() => { void query.refetch() }} />}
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
  const { token, scope } = useOutletContext<SamplesOutletContext>()
  const client = useQueryClient()
  const queryKey = ['sample-detail', scope, id]
  const query = useQuery({ queryKey, queryFn: ({ signal }) => getSample(id, token, signal) })
  // The approval answers with the refreshed detail: show it now and mark the list and counts stale.
  function approved(saved: SampleDetail) {
    invalidateSampleQueries(client)
    client.setQueryData(queryKey, saved)
  }
  return (
    <>
      <PageHeading title={id} actions={<DetailActions id={id} criteria={criteria} detail={query.data} />} />
      <SampleNotice />
      <DetailContent query={query} onApproved={approved} />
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
      {id ? <LoadedDetail id={id} criteria={criteria} /> : (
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
