import { useQuery } from '@tanstack/react-query'
import { Link, useOutletContext, useSearchParams } from 'react-router'
import { useLocale } from '../../shared/i18n/locale'
import { sampleCopy, statusCopy } from './copy'
import { parseSampleCriteria, readSampleID, sampleExportUrl, samplesUrl } from './sampleCriteria'
import { SampleError } from './SampleError'
import type { SamplesOutletContext } from './SamplesBoundary'
import { getSample, type SampleDetail } from './samplesApi'
import './Samples.css'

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

function concentrationTone(result: SampleDetail['mycotoxin_results'][number]): 'lod' | 'zero' | 'positive' {
  if (result.is_below_lod) return 'lod'
  return /[1-9]/.test(result.value) ? 'positive' : 'zero'
}

function ResultRow({ result }: { result: SampleDetail['mycotoxin_results'][number] }) {
  const tone = concentrationTone(result)

  return (
    <tr className="sample-row-accent" data-detected={tone === 'positive' ? 'true' : undefined}>
      <th scope="row" className="px-5 py-4 font-semibold text-editorial">
        <span>{result.label}</span>
        <span className="ml-2 inline-block rounded-md border border-brand/15 bg-brand/8 px-2 py-0.5 font-mono text-xs font-bold text-brand">
          ({result.toxin_code})
        </span>
      </th>
      <td className="px-4 py-4">
        <span className="sample-badge font-mono" data-tone={tone}>
          {result.is_below_lod ? '<LOD' : result.value}
        </span>
      </td>
      <td className="px-4 py-4 font-mono text-xs font-semibold text-muted">{result.unit}</td>
      <td className="px-4 py-4 whitespace-nowrap text-xs font-medium text-muted tabular-nums">
        <time dateTime={result.updated_at}>{result.updated_at}</time>
      </td>
    </tr>
  )
}

function ResultsTable({ detail }: { detail: SampleDetail }) {
  const { locale } = useLocale()
  const t = sampleCopy[locale]

  return (
    <section className="overflow-hidden rounded-2xl border border-brand/15 bg-surface shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-brand/10 px-5 py-4 sm:px-6">
        <h2 className="text-lg font-extrabold text-editorial">{t.results}</h2>
        <div className="flex flex-wrap items-center gap-2">
          <span className="sample-badge tabular-nums">{t.tested}: {detail.tested_toxin_count}</span>
          <span className="sample-badge tabular-nums" data-tone={detail.positive_toxin_count > 0 ? 'positive' : 'neutral'}>
            {t.positive}: {detail.positive_toxin_count}
          </span>
        </div>
      </div>

      {detail.mycotoxin_results.length === 0 ? (
        <p className="m-5 rounded-xl border border-dashed border-brand/20 bg-canvas/60 px-6 py-10 text-center text-sm font-semibold text-muted sm:m-6">
          {t.noResults}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[36rem] text-left text-sm">
            <caption className="sr-only">{t.results}</caption>
            <thead className="border-b border-brand/15 bg-canvas/70 text-xs font-bold tracking-wider text-muted uppercase">
              <tr>{[t.toxin, t.value, t.unit, t.updated].map((name) => <th key={name} scope="col" className="px-4 py-3.5 first:pl-5">{name}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-brand/10">
              {detail.mycotoxin_results.map((result) => <ResultRow key={result.toxin_code} result={result} />)}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

function DetailContent({ id, criteria }: { id: string; criteria: URLSearchParams }) {
  const { locale } = useLocale()
  const t = sampleCopy[locale]
  const { token, signInAgain, scope, canExport } = useOutletContext<SamplesOutletContext>()
  const query = useQuery({ queryKey: ['sample-detail', scope, id], queryFn: ({ signal }) => getSample(id, token, signal) })

  if (query.isPending) {
    return (
      <div className="flex items-center justify-center gap-3 rounded-2xl border border-brand/15 bg-surface px-6 py-12 shadow-card">
        <svg viewBox="0 0 24 24" className="sample-spinner size-5 text-brand" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
          <path d="M21 12a9 9 0 1 1-6.2-8.56" />
        </svg>
        <output className="text-sm font-semibold text-muted">{t.loading}</output>
      </div>
    )
  }
  if (query.isError) return <SampleError error={query.error} onRetry={() => { void query.refetch() }} onSignIn={signInAgain} />

  const detail = query.data
  const screeningLabel = formatScreening(detail.screening_result, t.detected, t.notDetected, t.unspecified)
  const fields = [
    [t.commodity, detail.sub_type], [t.region, detail.region], [t.province, detail.province],
    [t.district, detail.district], [t.collected, detail.collection_date], [t.received, detail.received_at],
  ] as const

  return (
    <>
      <section className="rounded-2xl border border-brand/15 bg-surface p-5 shadow-card sm:p-6">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xs font-extrabold tracking-[0.16em] text-brand uppercase">{t.keyInfo}</h2>
          {canExport && (
            <Link to={sampleExportUrl(detail.sample_id, criteria)}
              className="inline-flex min-h-10 items-center rounded-md border border-brand/20 bg-surface px-4 text-sm font-semibold text-brand hover:bg-brand/8">
              {t.exportThisSample}
            </Link>
          )}
        </header>
        <dl className="mt-4 grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
          {fields.map(([label, value]) => (
            <div key={label} className="rounded-xl border border-brand/12 bg-canvas/60 p-4">
              <dt className="text-[11px] font-bold tracking-wider text-muted uppercase">{label}</dt>
              <dd className="mt-1.5 text-sm font-bold break-words text-editorial">{value || t.unspecified}</dd>
            </div>
          ))}
          <div className="rounded-xl border border-brand/12 bg-canvas/60 p-4">
            <dt className="text-[11px] font-bold tracking-wider text-muted uppercase">{t.status}</dt>
            <dd className="mt-1.5">
              <span className="sample-badge" data-tone={detail.status}>
                <span className="sample-dot" data-tone={detail.status} aria-hidden="true" />
                {statusCopy[locale][detail.status]}
              </span>
            </dd>
          </div>
          <div className="rounded-xl border border-brand/12 bg-canvas/60 p-4">
            <dt className="text-[11px] font-bold tracking-wider text-muted uppercase">{t.screening}</dt>
            <dd className="mt-1.5">
              <span className="sample-badge" data-tone={screeningTone(detail.screening_result)}>{screeningLabel}</span>
            </dd>
          </div>
          <div className="rounded-xl border border-brand/12 bg-canvas/60 p-4 sm:col-span-2 lg:col-span-3">
            <dt className="text-[11px] font-bold tracking-wider text-muted uppercase">{t.notes}</dt>
            <dd className="mt-1.5 text-sm font-medium break-words text-editorial">{detail.additional_info || t.unspecified}</dd>
          </div>
        </dl>
      </section>
      <ResultsTable detail={detail} />
    </>
  )
}

export default function SampleDetailPage() {
  const { locale } = useLocale()
  const t = sampleCopy[locale]
  const [params] = useSearchParams()
  const id = readSampleID(params)
  const criteria = parseSampleCriteria(params) ?? new URLSearchParams()
  const back = samplesUrl(criteria)

  return (
    <section className="mx-auto max-w-[1440px] space-y-6 px-4 pt-24 pb-20 sm:px-10 lg:px-12">
      <div>
        <Link to={back} className="inline-flex min-h-11 items-center gap-2 rounded-full border border-brand/20 bg-surface px-4 text-sm font-semibold text-brand shadow-2xs transition-colors hover:border-brand hover:bg-brand/8">
          <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m15 18-6-6 6-6" />
          </svg>
          {t.back}
        </Link>
      </div>
      <header className="space-y-1.5">
        <p className="text-xs font-extrabold tracking-[0.18em] text-brand uppercase">{t.detail}</p>
        <h1 className="samples-heading text-3xl font-extrabold tracking-tight break-words sm:text-4xl">{id || t.detail}</h1>
      </header>
      {id ? <DetailContent id={id} criteria={criteria} /> : (
        <p role="alert" className="rounded-2xl border border-danger/25 bg-danger/8 p-5 text-sm font-semibold text-danger shadow-card">
          {t.invalidId}
        </p>
      )}
    </section>
  )
}
