import { AlertTriangle, CheckCircle2, Clock, FlaskConical, type LucideIcon } from 'lucide-react'
import { useLocale } from '../../shared/i18n/locale'
import { KpiCards, type KpiCardTone } from '../../shared/ui/KpiCards'
import { sampleCopy, statusCopy } from './copy'
import { sampleStatusUrl } from './sampleCriteria'
import type { SampleStatusCounts } from './samplesApi'

export type SampleKpiStats = { readonly total: number; readonly counts: SampleStatusCounts }

type Segment = {
  readonly status: '' | 'completed' | 'in_analysis' | 'flagged'
  readonly tone: KpiCardTone
  readonly Icon: LucideIcon
}

const segments: readonly Segment[] = [
  { status: '', tone: 'brand', Icon: FlaskConical },
  { status: 'completed', tone: 'completed', Icon: CheckCircle2 },
  { status: 'in_analysis', tone: 'in_progress', Icon: Clock },
  { status: 'flagged', tone: 'flagged', Icon: AlertTriangle },
]

function share(count: number, total: number) {
  return total === 0 ? 0 : Math.round(count * 100 / total)
}

/** Four clickable status KPI cards reusing the shared workspace card component. */
export function SampleKpis({ stats, criteria }: { stats: SampleKpiStats | null; criteria: URLSearchParams }) {
  const { locale } = useLocale()
  const t = sampleCopy[locale]
  const st = statusCopy[locale]
  const selected = criteria.get('status') ?? ''
  const total = stats?.total ?? 0
  const counts = stats?.counts ?? null

  const views = {
    '': { label: t.kpiTotal, value: total, pct: share(total, total) },
    completed: { label: st.completed, value: counts?.completed ?? 0, pct: share(counts?.completed ?? 0, total) },
    in_analysis: { label: t.statInQueue, value: counts ? counts.pending + counts.in_progress : 0, pct: share(counts ? counts.pending + counts.in_progress : 0, total) },
    flagged: { label: st.flagged, value: counts?.flagged ?? 0, pct: share(counts?.flagged ?? 0, total) },
  } as const

  return (
    <KpiCards
      label={t.kpiSummary}
      busy={stats === null}
      items={segments.map(({ status, tone, Icon }) => {
        const view = views[status]
        return {
          key: status || 'all',
          label: view.label,
          value: stats ? view.value : null,
          share: stats ? `${view.pct}%` : null,
          to: sampleStatusUrl(criteria, status),
          tone,
          active: selected === status,
          Icon,
        }
      })}
    />
  )
}
