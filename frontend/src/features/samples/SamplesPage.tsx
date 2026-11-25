import { useQuery } from '@tanstack/react-query'
import { Link, Navigate, useOutletContext, useSearchParams } from 'react-router'
import { useLocale } from '../../shared/i18n/locale'
import { sampleCopy, statusCopy } from './copy'
import { parseSampleCriteria, sampleDetailUrl, samplesUrl } from './sampleCriteria'
import { SampleError } from './SampleError'
import { SampleFilters } from './SampleFilters'
import type { SamplesOutletContext } from './SamplesBoundary'
import { listSamples, type SampleSummary } from './samplesApi'

function SamplesTable({ rows, criteria }: { rows: SampleSummary[]; criteria: URLSearchParams }) {
  const { locale } = useLocale()
  const t = sampleCopy[locale]
  const headers = [t.id, t.commodity, t.province, t.collected, t.status, t.tested, t.positive]

  return (
    <div className="overflow-x-auto rounded-2xl border border-brand/15 bg-surface shadow-card">
      <table className="w-full min-w-[48rem] text-left text-sm">
        <caption className="sr-only">{t.title}</caption>
        <thead className="border-b border-brand/15 bg-brand/5 text-editorial">
          <tr>{headers.map((name) => <th key={name} scope="col" className="px-4 py-3">{name}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-brand/10">
          {rows.map((row) => <SampleRow key={row.sample_id} row={row} criteria={criteria} />)}
        </tbody>
      </table>
    </div>
  )
}

function SampleRow({ row, criteria }: { row: SampleSummary; criteria: URLSearchParams }) {
  const { locale } = useLocale()
  const t = sampleCopy[locale]
  const status = statusCopy[locale][row.status]
  return (
    <tr>
      <th scope="row" className="max-w-56 px-4 py-4 font-semibold break-words">
        <Link to={sampleDetailUrl(row.sample_id, criteria)} className="text-brand underline underline-offset-4">{row.sample_id}</Link>
      </th>
      <td className="px-4 py-4">{row.sub_type}</td>
      <td className="px-4 py-4">{row.province}</td>
      <td className="px-4 py-4 whitespace-nowrap">{row.collection_date ?? t.unspecified}</td>
      <td className="px-4 py-4"><span className="rounded-full bg-brand/8 px-3 py-1 whitespace-nowrap">{status}</span></td>
      <td className="px-4 py-4 tabular-nums">{row.tested_toxin_count}</td>
      <td className="px-4 py-4 tabular-nums">{row.positive_toxin_count}</td>
    </tr>
  )
}

function pageUrl(criteria: URLSearchParams, page: number) {
  const next = new URLSearchParams(criteria)
  if (page === 1) next.delete('page')
  else next.set('page', String(page))
  return samplesUrl(next)
}

function ListResults({ criteria }: { criteria: URLSearchParams }) {
  const { locale } = useLocale()
  const t = sampleCopy[locale]
  const { token, signInAgain, scope } = useOutletContext<SamplesOutletContext>()
  const query = criteria.toString()
  const result = useQuery({
    queryKey: ['sample-list', scope, query],
    queryFn: ({ signal }) => listSamples(query, token, signal),
  })
  if (result.isPending) return <output>{t.loading}</output>
  if (result.isError) return <SampleError error={result.error} onRetry={() => { void result.refetch() }} onSignIn={signInAgain} />

  const { data, total, page, page_size } = result.data
  const pages = Math.max(1, Math.ceil(total / page_size))
  if (total !== 0 && page > pages) return <Navigate to={pageUrl(criteria, pages)} replace />

  const filtered = Array.from(criteria.keys()).some((key) => key !== 'page' && key !== 'page_size' && key !== 'sort')
  if (total === 0) return <output className="block rounded-2xl border border-brand/15 bg-surface p-6">{filtered ? t.noMatches : t.empty}</output>

  return (
    <>
      <output className="text-sm text-muted">{t.count} <strong className="text-editorial">{total}</strong></output>
      <SamplesTable rows={data} criteria={criteria} />
      <nav aria-label={t.page} className="flex flex-wrap items-center justify-between gap-4 text-sm">
        {page > 1 && <Link to={pageUrl(criteria, page - 1)} className="font-semibold text-brand underline underline-offset-4">{t.previous}</Link>}
        <span>{t.page} {page} / {pages}</span>
        {page < pages && <Link to={pageUrl(criteria, page + 1)} className="font-semibold text-brand underline underline-offset-4">{t.next}</Link>}
      </nav>
    </>
  )
}

export default function SamplesPage() {
  const { locale } = useLocale()
  const t = sampleCopy[locale]
  const [current, setCurrent] = useSearchParams()
  const criteria = parseSampleCriteria(current)

  return (
    <section className="mx-auto max-w-[1280px] space-y-6 px-4 pt-32 pb-20 sm:px-8">
      <h1 className="text-4xl font-bold tracking-tight text-editorial">{t.title}</h1>
      <SampleFilters key={current.toString()} criteria={criteria ?? new URLSearchParams()} onApply={setCurrent} />
      {criteria ? <ListResults criteria={criteria} /> : <p role="alert">{t.invalidFilters}</p>}
    </section>
  )
}
