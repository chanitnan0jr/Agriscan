import { twMerge as cn } from 'tailwind-merge'
import { useLocale } from '../../shared/i18n/locale'
import type { DashboardSections } from './dashboardApi'
import { dashboardCopy } from './copy'

const columnHeading = 'text-base font-bold tracking-tight text-gfs-maroon dark:text-white'
type Commodity = DashboardSections['commodities']['distribution'][number]

export default function PublicHealthSummary({ sections }: { sections: DashboardSections }) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const number = new Intl.NumberFormat(locale)
  const { kpis, regional, commodities } = sections
  const detectionSignals = [
    [t.positive_samples, number.format(kpis.positive_samples)],
    [t.positive_pct, number.format(kpis.positive_pct) + '%'],
    [t.active_toxins_detected, number.format(kpis.active_toxins_detected)],
  ]
  const affectedCommodities = commodities.distribution
    .toSorted((a, b) => b.positive_pct - a.positive_pct || b.positive_count - a.positive_count)
    .slice(0, 3)

  return (
    <section aria-label={t.healthSummary} className="overflow-hidden rounded-gfs-card border border-gfs-maroon/15 bg-white font-sans shadow-gfs-card dark:border-white/10 dark:bg-slate-900/80">
      <header className="flex flex-col justify-between gap-4 border-b border-gfs-maroon/10 bg-white p-5 md:flex-row md:items-center md:p-6 dark:border-white/10 dark:bg-slate-900">
        <div className="flex items-center gap-3">
          <span className="h-6 w-1.5 shrink-0 rounded-full bg-gfs-gold" />
          <div className="space-y-0.5">
            <h2 className="text-xl font-bold tracking-tight text-gfs-maroon dark:text-white">{t.healthSummary}</h2>
            <p className="text-xs font-medium text-gfs-text-muted">{t.healthSubtitle}</p>
          </div>
        </div>
        <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-gfs-gold/40 bg-gfs-gold/20 px-3.5 py-1 text-xs font-bold text-gfs-maroon dark:text-gfs-gold">
          <span className="size-1.5 rounded-full bg-gfs-maroon dark:bg-gfs-gold" />
          {t.localSummary}
        </span>
      </header>

      <div className="grid grid-cols-1 divide-y divide-gfs-maroon/10 p-6 lg:grid-cols-3 lg:divide-x lg:divide-y-0">
        <div className="space-y-5 pb-6 lg:pr-8 lg:pb-0">
          <h3 className={columnHeading}>{t.detectionSignals}</h3>
          <ul className="space-y-3.5">
            {detectionSignals.map(([label, value]) => <li key={label} className="flex items-start gap-3 text-sm leading-relaxed font-medium dark:text-slate-200">
              <span className="mt-1.5 size-2 shrink-0 rounded-full border border-gfs-maroon/40 bg-gfs-gold" />
              {label} · {value}
            </li>)}
          </ul>
        </div>

        <div className="space-y-5 py-6 lg:px-8 lg:py-0">
          <h3 className={columnHeading}>{t.affectedCommodities}</h3>
          <div className="space-y-4">
            {affectedCommodities.map((row) => <CommodityBar key={row.commodity} row={row} number={number} />)}
          </div>
        </div>

        <div className="space-y-5 pt-6 lg:pt-0 lg:pl-8">
          <h3 className={columnHeading}>{t.regionTotals}</h3>
          <dl className="divide-y divide-gfs-maroon/10">
            {regional.regions.slice(0, 5).map((region) => (
              <div key={region.region} className="flex items-center justify-between py-2.5 first:pt-0 last:pb-0">
                <dt className="text-sm font-semibold dark:text-slate-200">{region.region}</dt>
                <dd className="shrink-0 rounded-full border border-amber-300/40 bg-amber-50 px-3 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                  {number.format(region.positive_count)} / {number.format(region.sample_count)}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </section>
  )
}

function CommodityBar({ row, number }: { row: Commodity; number: Intl.NumberFormat }) {
  const rate = row.positive_pct
  const gradient = rate > 60 ? 'from-gfs-maroon to-gfs-maroon-active' : 'from-gfs-gold to-amber-500'
  return (
    <div>
      <div className="mb-1.5 flex items-end justify-between text-xs">
        <span className="font-bold dark:text-white">{row.commodity}</span>
        <span className="font-extrabold text-gfs-maroon dark:text-gfs-gold">{number.format(rate)}%</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full border border-gfs-maroon/10 bg-gfs-thumb/40 dark:bg-slate-800">
        <div className={cn('h-full rounded-full bg-linear-to-r', gradient)} style={{ width: rate + '%' }} />
      </div>
    </div>
  )
}
