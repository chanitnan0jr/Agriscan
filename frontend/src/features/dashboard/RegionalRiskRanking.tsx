import { Link } from 'react-router'
import { useLocale } from '../../shared/i18n/locale'
import { dashboardCopy } from './copy'
import type { DashboardSections } from './dashboardApi'
import { dashboardProvinceQuery } from './dashboardCriteria'
import { isSmallGroup, riskLevel, smallGroupLast } from './riskSummary'

type RegionalData = DashboardSections['regional']
type Province = RegionalData['provinces'][number]

export default function RegionalRiskRanking({ regional, province, query, byCount }: {
  regional: RegionalData
  province: readonly string[]
  query: string
  byCount: boolean
}) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const number = new Intl.NumberFormat(locale)
  const sortKey = byCount ? 'positive_count' : 'positive_pct'
  const byMeasure = (a: Province, b: Province) =>
    b[sortKey] - a[sortKey] || a.province.localeCompare(b.province, locale)
  const displayList = regional.provinces.toSorted((a, b) =>
    byCount ? byMeasure(a, b) : smallGroupLast(a.sample_count, b.sample_count) || byMeasure(a, b))
  const hasSmallGroup = displayList.some((row) => isSmallGroup(row.sample_count))
    || regional.regions.some((region) => isSmallGroup(region.sample_count))

  return (
    <section className="db-card dash-ranking" aria-label={t.ranking}>
      <header className="dash-ranking-head">
        <h2 className="db-card-title">{t.ranking}</h2>
        <p className="db-card-sub">{byCount ? t.rankingSortedCount : t.rankingSorted}</p>
        <p className="dash-rank-legend">
          <span><b>{t.rate}:</b> {t.rankFormula}</span>
          <span><b>{t.posSamples}:</b> {t.posSamplesNote}</span>
        </p>
      </header>
      {displayList.length === 0 && <p className="db-card-body text-muted">{t.unavailableSection}</p>}
      <ol className="dash-rank">
        {displayList.map((row, index) => (
          <li key={row.province}>
            <RankingRow row={row} rank={index + 1} byCount={byCount} query={query} selected={province.includes(row.province)} number={number} />
          </li>
        ))}
      </ol>
      <details className="dash-rank-totals">
        <summary>{t.regionTotals}<span aria-hidden="true" className="ws-chevron" /></summary>
        <dl>
          {regional.regions.map((region) => {
            const small = isSmallGroup(region.sample_count)
            return <div key={region.region}>
              <dt>{region.region}{small && <> <span className="dash-rank-hint">{t.smallGroupHint}</span></>}</dt>
              <dd>{number.format(region.sample_count)} · {number.format(region.positive_pct)}%</dd>
            </div>
          })}
        </dl>
      </details>
      {hasSmallGroup && <p className="db-sub-note px-5 pb-3">{t.smallGroupNote}</p>}
    </section>
  )
}

const noToxin = (toxin: string | null) => !toxin || toxin.trim() === '' || toxin.trim().toLowerCase() === 'none'

function RankingRow({ row, rank, byCount, query, selected, number }: {
  row: Province
  rank: number
  byCount: boolean
  query: string
  selected: boolean
  number: Intl.NumberFormat
}) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const level = riskLevel(row.positive_pct)
  const small = isSmallGroup(row.sample_count)
  const unranked = !byCount && small
  return (
    <Link to={dashboardProvinceQuery(query, row.province)} aria-current={selected ? 'true' : undefined}>
      <span className="dash-rank-n" aria-hidden={unranked || undefined}>{unranked ? '—' : rank}</span>
      <span className="dash-rank-main">
        <span className="dash-rank-top">
          <strong>{row.province}</strong>
          <span className="inline-flex items-center gap-1">
            <span className="db-level" data-level={level} data-small={small ? '' : undefined}>{t[`levelName_${level}`]}</span>
            {small && <span className="dash-rank-hint">{t.smallGroupHint}</span>}
          </span>
        </span>
        <dl className="dash-rank-stats">
          <div><dt>{t.rate}</dt><dd>{number.format(row.positive_pct)}%</dd></div>
          <div><dt>{t.posSamples}</dt><dd>{number.format(row.positive_count)}</dd></div>
        </dl>
        <span className="dash-rank-foot"><span>{t.dominantToxin}</span><b>{noToxin(row.dominant_toxin) ? t.noneDetected : row.dominant_toxin}</b></span>
      </span>
    </Link>
  )
}
