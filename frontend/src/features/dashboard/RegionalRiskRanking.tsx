import { Link } from 'react-router'
import { twMerge as cn } from 'tailwind-merge'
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
    <section className="relative flex h-full min-w-0 flex-col overflow-hidden rounded-gfs-card border border-gfs-maroon/15 bg-white shadow-gfs-card dark:border-white/10 dark:bg-slate-900/80" aria-labelledby="dashboard-ranking-title">
      <header className="space-y-2 border-b border-gfs-maroon/10 px-5 pt-5 pb-3 dark:border-white/10">
        <h2 id="dashboard-ranking-title" className="text-xl font-bold tracking-tight text-gfs-maroon dark:text-white">{t.ranking}</h2>
        <p className="text-xs font-medium text-gfs-text-muted">{byCount ? t.positive_samples : t.rate}</p>
      </header>
      <div className="flex-1 px-3 pt-2 pb-3">
        {displayList.length === 0 && <p className="flex min-h-60 items-center justify-center rounded-xl border border-dashed border-gfs-maroon/20 text-sm text-gfs-text-muted">{t.unavailableSection}</p>}
        <ol className="max-h-[380px] space-y-1 overflow-y-auto pr-1.5">
          {displayList.map((row, index) => (
            <li key={row.province}>
              <RankingRow row={row} rank={index + 1} query={query} selected={province === row.province} number={number} />
            </li>
          ))}
        </ol>
        <details className="mt-4 border-t border-gfs-maroon/10 px-2 pt-3">
          <summary className="cursor-pointer text-sm font-bold text-gfs-maroon dark:text-gfs-gold">{t.regionTotals}</summary>
          <dl className="mt-2 space-y-2 text-sm">
            {regional.regions.map((region) => <div key={region.region} className="flex justify-between gap-2">
              <dt>{region.region}</dt><dd>{number.format(region.sample_count)} · {number.format(region.positive_pct)}%</dd>
            </div>)}
          </dl>
        </details>
      </div>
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
    <Link to={dashboardProvinceQuery(query, row.province)} aria-current={selected ? 'true' : undefined}
      className={cn('relative flex w-full gap-3 rounded-lg border-l-2 px-3 py-2 text-left transition-colors',
        selected ? 'border-gfs-maroon bg-gfs-maroon/10 dark:border-gfs-gold dark:bg-gfs-gold/10' : 'border-transparent hover:bg-gfs-canvas/70 dark:hover:bg-white/5')}>
      <span className={cn('mt-0.5 grid size-5 shrink-0 place-items-center rounded-full text-[10px] font-bold',
        selected ? 'bg-gfs-maroon text-white dark:bg-gfs-gold dark:text-gfs-maroon' : 'bg-gfs-thumb/50 text-gfs-text-muted dark:bg-slate-800')}>{rank}</span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-start justify-between gap-x-2">
          <strong className="text-sm tracking-tight text-gfs-text-primary dark:text-white">{row.province}</strong>
          <span className="text-[10px] font-bold text-gfs-text-muted">{row.region} · {number.format(row.sample_count)} {t.samples}</span>
        </div>
        <div className="mt-1.5 grid grid-cols-2 gap-3">
          <RankingMetric label={t.rate} value={number.format(row.positive_pct) + '%'} />
          <RankingMetric label={t.positive_samples} value={number.format(row.positive_count)} />
        </div>
        <div className="mt-2 flex items-center justify-between gap-2 border-t border-gfs-maroon/10 pt-2 text-[10px] dark:border-white/10">
          <span className="font-medium text-gfs-text-muted">{t.dominantToxin}</span>
          <span className="text-right font-bold text-gfs-maroon dark:text-gfs-gold">{row.dominant_toxin || '—'}</span>
        </div>
      </div>
      {selected && <span className="absolute top-2 bottom-2 left-0 w-1 rounded-r-full bg-gfs-gold" />}
    </Link>
  )
}

function RankingMetric({ label, value }: { label: string; value: string }) {
  return <div className="space-y-0.5">
    <p className="text-[9px] font-bold tracking-wider text-gfs-text-muted uppercase">{label}</p>
    <p className="text-sm font-extrabold text-gfs-text-primary dark:text-slate-200">{value}</p>
  </div>
}
