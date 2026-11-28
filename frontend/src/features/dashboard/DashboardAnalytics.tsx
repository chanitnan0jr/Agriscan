import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { twMerge as cn } from 'tailwind-merge'
import { useLocale } from '../../shared/i18n/locale'
import { dashboardCopy } from './copy'
import type { DashboardSections } from './dashboardApi'
import MycotoxinAnalysis from './MycotoxinAnalysis'
import CoContaminationAnalysis from './CoContaminationAnalysis'

export function DashboardAnalytics({ sections }: { sections: DashboardSections }) {
  const [expanded, setExpanded] = useState(true)
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  return (
    <section className="mt-12 min-w-0 overflow-hidden rounded-gfs-card border border-gfs-maroon/15 bg-white font-sans shadow-gfs-card dark:border-white/10 dark:bg-slate-900/80">
      <header className="flex items-center justify-between gap-4 border-b border-gfs-maroon/10 bg-white px-6 pt-5 pb-4 dark:border-white/10 dark:bg-slate-900">
        <div className="flex items-center gap-3">
          <span className="h-6 w-1.5 shrink-0 rounded-full bg-gfs-gold" />
          <div>
            <h2 className="text-xl font-bold tracking-tight text-gfs-maroon dark:text-white">{t.analytics}</h2>
            <p className="text-xs font-medium text-gfs-text-muted">{t.analyticsSubtitle}</p>
          </div>
        </div>
        <button type="button" aria-label={t.analytics} aria-expanded={expanded} aria-controls="dashboard-analytics-content"
          onClick={() => setExpanded((value) => !value)} className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-xl border border-gfs-maroon/20 bg-gfs-canvas text-gfs-maroon hover:bg-gfs-maroon hover:text-white dark:bg-white/10 dark:text-gfs-gold">
          <ChevronDown className={cn('size-4', !expanded && 'rotate-180')} />
        </button>
      </header>
      {expanded && (
        <div id="dashboard-analytics-content" className="min-w-0 space-y-10 px-4 pt-6 pb-8 sm:px-6">
          <MycotoxinAnalysis toxins={sections.toxins} commodities={sections.commodities} heatmap={sections.heatmap} />
          <CoContaminationAnalysis data={sections.co_contamination} />
        </div>
      )}
    </section>
  )
}
