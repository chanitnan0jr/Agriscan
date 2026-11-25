import { useQuery } from '@tanstack/react-query'
import { Link, useOutletContext, useSearchParams } from 'react-router'
import { useLocale } from '../../shared/i18n/locale'
import { sampleCopy, statusCopy } from './copy'
import { parseSampleCriteria, samplesUrl } from './sampleCriteria'
import { SampleError } from './SampleError'
import type { SamplesOutletContext } from './SamplesBoundary'
import { getSample, type SampleDetail } from './samplesApi'

function ResultsTable({ detail }: { detail: SampleDetail }) {
  const { locale } = useLocale()
  const t = sampleCopy[locale]
  if (detail.mycotoxin_results.length === 0) return <p>{t.noResults}</p>

  return (
    <div className="overflow-x-auto rounded-2xl border border-brand/15 bg-surface">
      <table className="w-full min-w-[32rem] text-left text-sm">
        <caption className="sr-only">{t.results}</caption>
        <thead className="border-b border-brand/15 bg-brand/5">
          <tr>{[t.toxin, t.value, t.unit, t.updated].map((name) => <th key={name} scope="col" className="p-4">{name}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-brand/10">
          {detail.mycotoxin_results.map((result) => (
            <ResultRow key={result.toxin_code} result={result} />
          ))}
        </tbody>
      </table>
    </div>
  )
}

function ResultRow({ result }: { result: SampleDetail['mycotoxin_results'][number] }) {
  return (
    <tr>
      <th scope="row" className="p-4 font-semibold">{result.label} <span className="text-muted">({result.toxin_code})</span></th>
      <td className="p-4 font-mono">{result.is_below_lod ? '<LOD' : result.value}</td>
      <td className="p-4">{result.unit}</td>
      <td className="p-4"><time dateTime={result.updated_at}>{result.updated_at}</time></td>
    </tr>
  )
}

function formatScreening(value: string | null, detected: string, notDetected: string, unspecified: string): string {
  if (value === 'positive') return detected
  if (value === 'negative') return notDetected
  return unspecified
}

function DetailContent({ id }: { id: string }) {
  const { locale } = useLocale()
  const t = sampleCopy[locale]
  const { token, signInAgain, scope } = useOutletContext<SamplesOutletContext>()
  const query = useQuery({ queryKey: ['sample-detail', scope, id], queryFn: ({ signal }) => getSample(id, token, signal) })

  if (query.isPending) return <output>{t.loading}</output>
  if (query.isError) return <SampleError error={query.error} onRetry={() => { void query.refetch() }} onSignIn={signInAgain} />
  const detail = query.data
  const screeningLabel = formatScreening(detail.screening_result, t.detected, t.notDetected, t.unspecified)
  const fields = [
    [t.commodity, detail.sub_type], [t.region, detail.region], [t.province, detail.province],
    [t.district, detail.district], [t.collected, detail.collection_date], [t.received, detail.received_at],
    [t.status, statusCopy[locale][detail.status]], [t.screening, screeningLabel], [t.notes, detail.additional_info],
  ]

  return (
    <>
      <dl className="grid gap-5 rounded-2xl border border-brand/15 bg-surface p-6 sm:grid-cols-2 lg:grid-cols-3">
        {fields.map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs font-semibold text-muted">{label}</dt>
            <dd className="mt-1 break-words">{value || t.unspecified}</dd>
          </div>
        ))}
      </dl>
      <h2 className="text-xl font-bold text-editorial">{t.results}</h2>
      <ResultsTable detail={detail} />
    </>
  )
}

export default function SampleDetailPage() {
  const { locale } = useLocale()
  const t = sampleCopy[locale]
  const [params] = useSearchParams()
  const ids = params.getAll('sample_id')
  const id = ids.length === 1 ? ids[0]?.trim() : undefined
  const back = samplesUrl(parseSampleCriteria(params) ?? new URLSearchParams())

  return (
    <section className="mx-auto max-w-[1280px] space-y-6 px-4 pt-32 pb-20 sm:px-8">
      <Link to={back} className="text-sm font-semibold text-brand underline underline-offset-4">{t.back}</Link>
      <div>
        <p className="font-semibold text-muted">{t.detail}</p>
        <h1 className="text-4xl font-bold break-words text-editorial">{id || t.detail}</h1>
      </div>
      {id ? <DetailContent id={id} /> : <p role="alert">{t.invalidId}</p>}
    </section>
  )
}
