import { useState } from 'react'
import { Activity, ChevronDown } from 'lucide-react'
import { twMerge as cn } from 'tailwind-merge'
import { useLocale } from '../../shared/i18n/locale'
import { dashboardCopy } from './copy'
import type { DashboardSections } from './dashboardApi'
import CoOccurrenceNetwork from './CoOccurrenceNetwork'
import ToxinDistributionChart from './ToxinDistributionChart'

type CoContamination = DashboardSections['co_contamination']

export default function CoContaminationAnalysis({ data }: { data: CoContamination }) {
  const [expanded, setExpanded] = useState(true)
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  return (
    <section className="space-y-8 border-t border-gfs-maroon/10 pt-8">
      <header className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="rounded-xl bg-gfs-maroon/10 p-2 text-gfs-maroon dark:bg-gfs-gold/15 dark:text-gfs-gold"><Activity className="size-5" /></span>
          <h3 className="text-xl font-bold tracking-tight text-gfs-maroon dark:text-white">{t.coContamination}</h3>
        </div>
        <button type="button" aria-label={t.coContamination} aria-controls="co-contamination-content" aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)} className="rounded-xl border border-gfs-maroon/20 bg-gfs-canvas p-2 text-gfs-maroon hover:bg-gfs-maroon hover:text-white dark:bg-white/10 dark:text-gfs-gold">
          <ChevronDown className={cn('size-4', !expanded && 'rotate-180')} />
        </button>
      </header>
      {expanded && <CoContaminationBody data={data} />}
    </section>
  )
}

function CoContaminationBody({ data }: { data: CoContamination }) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const number = new Intl.NumberFormat(locale)
  const { summary, intersections, toxins_per_sample, network } = data
  const maxCount = intersections.reduce((max, row) => Math.max(max, row.sample_count), 1)
  return (
    <div id="co-contamination-content" className="min-w-0 space-y-8">
      {/* 1. Quick Analytics Summary */}
      <div className="space-y-6">
        {/* Key Metrics Strip */}
        <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-gfs-maroon/10 pb-6 border-b border-gfs-maroon/10">
          {[
            { label: t.average, value: number.format(summary.avg_toxins_per_sample) },
            { label: t.two, value: number.format(summary.pct_two_plus) + '%' },
            { label: t.three, value: number.format(summary.pct_three_plus) + '%' },
          ].map((tile, idx) => (
            <div key={tile.label} className={cn("py-3 md:py-0", idx > 0 && "md:pl-6", idx < 2 && "md:pr-6")}>
              <p className="text-3xl font-extrabold tracking-tight mb-1 text-gfs-maroon dark:text-gfs-gold">{tile.value}</p>
              <p className="text-xs font-medium text-gfs-text-muted">
                {tile.label}
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* 2. Top Common Patterns Row */}
      <div className="space-y-4">
        <div className="space-y-1">
          <h3 className="text-sm font-bold tracking-tight text-gfs-maroon dark:text-white">{t.intersections}</h3>
          <p className="text-xs text-gfs-text-secondary leading-relaxed max-w-4xl font-medium">
            {t.pair} · {summary.most_common_pair === 'None' ? t.none : summary.most_common_pair}
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
          {intersections.slice(0, 10).map((co, i) => (
            <div
              key={`${co.toxins.join('+')}-${co.sample_count}`}
              className="bg-gfs-canvas/40 dark:bg-white/5 border border-gfs-maroon/10 rounded-xl p-3.5 space-y-2.5 transition-colors hover:border-gfs-maroon/25"
            >
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold text-gfs-maroon dark:text-gfs-gold px-2 py-0.5 rounded-full bg-gfs-maroon/10 dark:bg-gfs-gold/20 border border-gfs-maroon/15">#{i + 1}</span>
                <span className="text-xs font-extrabold text-gfs-maroon dark:text-gfs-gold">{number.format(co.pct)}%</span>
              </div>
              <div className="text-xs font-semibold text-gfs-text-primary dark:text-white truncate">
                {co.toxins.join(' + ')}
              </div>
              <div className="h-1.5 w-full bg-gfs-thumb/40 dark:bg-white/5 rounded-full overflow-hidden">
                <div className="h-full bg-gfs-maroon dark:bg-gfs-gold rounded-full transition-all duration-1000" style={{ width: `${(co.sample_count / maxCount) * 100}%` }} />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 3. Core Analytical Row (Network & Distribution) */}
      <div className="grid min-w-0 grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Network Strength */}
        <div className="min-w-0 space-y-3">
          <div className="flex items-center">
            <h3 className="text-sm font-bold tracking-tight text-gfs-maroon dark:text-white">{t.network}</h3>
          </div>
          <div className="h-[420px] bg-white dark:bg-slate-900/60 rounded-gfs-card border border-gfs-maroon/15 dark:border-white/10 overflow-hidden shadow-sm">
            <CoOccurrenceNetwork networkData={network} />
          </div>
        </div>

        {/* Toxin Distribution */}
        <div className="min-w-0 space-y-3">
          <div className="flex items-center">
            <h3 className="text-sm font-bold tracking-tight text-gfs-maroon dark:text-white">{t.toxinCount}</h3>
          </div>
          <div className="h-[420px] bg-white dark:bg-slate-900/60 p-6 rounded-gfs-card border border-gfs-maroon/15 dark:border-white/10 shadow-sm">
            <ToxinDistributionChart data={toxins_per_sample} />
          </div>
        </div>
      </div>
    </div>
  )
}
