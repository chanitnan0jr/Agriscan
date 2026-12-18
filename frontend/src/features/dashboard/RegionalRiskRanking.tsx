import { Link } from 'react-router'
import { useLocale } from '../../shared/i18n/locale'
import { dashboardCopy } from './copy'
import type { DashboardSections } from './dashboardApi'
import { dashboardProvinceQuery } from './dashboardCriteria'

type RegionalData = DashboardSections['regional']
type Province = RegionalData['provinces'][number]

export default function RegionalRiskRanking({ regional, province, query, byCount }: {
  regional: RegionalData
  province: string
  query: string
  byCount: boolean
}) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const number = new Intl.NumberFormat(locale)
  const sortKey = byCount ? 'positive_count' : 'positive_pct'
  const displayList = regional.provinces.toSorted((a, b) =>
    b[sortKey] - a[sortKey] || a.province.localeCompare(b.province, locale))

  return (
    <section className="ws-surface" aria-labelledby="dashboard-ranking-title">
      <header className="ws-surface-body">
        <h2 id="dashboard-ranking-title" className="ws-section-title">{t.ranking}</h2>
        <p className="ws-section-note">{byCount ? t.positive_samples : t.rate}</p>
      </header>
      {displayList.length === 0 && <p className="ws-surface-body text-muted">{t.unavailableSection}</p>}
      <ol className="dash-rank">
        {displayList.map((row, index) => (
          <li key={row.province}>
            <RankingRow row={row} rank={index + 1} query={query} selected={province === row.province} number={number} />
          </li>
        ))}
      </ol>
      <details className="ws-surface-body">
        <summary className="cursor-pointer font-semibold">{t.regionTotals}</summary>
        <dl className="mt-3 grid gap-2">
          {regional.regions.map((region) => <div key={region.region} className="flex justify-between gap-2">
            <dt>{region.region}</dt><dd className="tabular-nums">{number.format(region.sample_count)} · {number.format(region.positive_pct)}%</dd>
          </div>)}
        </dl>
      </details>
    </section>
  )
}

function RankingRow({ row, rank, query, selected, number }: {
  row: Province
  rank: number
  query: string
  selected: boolean
  number: Intl.NumberFormat
}) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  return (
    <Link to={dashboardProvinceQuery(query, row.province)} aria-current={selected ? 'true' : undefined}>
      <span className="dash-rank-n">{rank}</span>
      <span className="min-w-0">
        <strong className="block truncate font-semibold">{row.province}</strong>
        <span className="dash-rank-meta">{row.region} · {number.format(row.sample_count)} {t.samplesInline}</span>
        <span className="dash-rank-meta block">{t.dominantToxin}<span className="ms-1 font-semibold text-body">{row.dominant_toxin || '—'}</span></span>
      </span>
      <span className="dash-rank-num">
        <b className="block">{number.format(row.positive_pct)}%</b>
        <span className="dash-rank-meta">{number.format(row.positive_count)} {t.detected.toLocaleLowerCase(locale)}</span>
      </span>
    </Link>
  )
}
