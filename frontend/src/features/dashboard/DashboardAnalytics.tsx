import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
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
    <section className="ws-surface" aria-labelledby="dashboard-analytics-title">
      <header className="ws-surface-body dash-section-head">
        <div>
          <h2 id="dashboard-analytics-title" className="ws-section-title">{t.analytics}</h2>
          <p className="ws-section-note">{t.analyticsSubtitle}</p>
        </div>
        <button type="button" aria-label={t.analytics} aria-expanded={expanded} aria-controls="dashboard-analytics-content"
          onClick={() => setExpanded((value) => !value)} className="ws-control dash-collapse">
          <ChevronDown aria-hidden="true" className="size-4" />
        </button>
      </header>
      {expanded && (
        <div id="dashboard-analytics-content" className="border-t border-(--ws-border)">
          <MycotoxinAnalysis toxins={sections.toxins} commodities={sections.commodities} heatmap={sections.heatmap} />
          <CoContaminationAnalysis data={sections.co_contamination} />
        </div>
      )}
    </section>
  )
}
