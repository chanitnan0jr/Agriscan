import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { useLocale } from '../../shared/i18n/locale'
import { dashboardCopy } from './copy'
import type { DashboardSections } from './dashboardApi'
import { DashboardCard } from './DashboardCard'
import MycotoxinAnalysis from './MycotoxinAnalysis'
import CoContaminationAnalysis from './CoContaminationAnalysis'

export function DashboardAnalytics({ sections }: { sections: DashboardSections }) {
  const [expanded, setExpanded] = useState(true)
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const toggle = (
    <button type="button" aria-label={t.analytics} aria-expanded={expanded} aria-controls="dashboard-analytics-content"
      onClick={() => setExpanded((value) => !value)} className="ws-control db-icon-btn dash-collapse">
      <ChevronDown aria-hidden="true" className="size-4" />
    </button>
  )
  return (
    <DashboardCard title={t.analytics} subtitle={t.analyticsSubtitle} actions={toggle} flush>
      {expanded && (
        <div id="dashboard-analytics-content" className="db-analytics">
          <MycotoxinAnalysis toxins={sections.toxins} commodities={sections.commodities} heatmap={sections.heatmap} />
          <CoContaminationAnalysis data={sections.co_contamination} />
        </div>
      )}
    </DashboardCard>
  )
}
