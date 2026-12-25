import { Link } from 'react-router'
import { useLocale } from '../../shared/i18n/locale'
import { sampleCopy, statusCopy } from './copy'
import { sampleStatusUrl } from './sampleCriteria'
import type { SampleStatusCounts } from './samplesApi'

export type SampleKpiStats = { readonly total: number; readonly counts: SampleStatusCounts }

type Tone = 'neutral' | 'completed' | 'in_progress' | 'flagged'
type Segment = { readonly status: '' | 'completed' | 'in_analysis' | 'flagged'; readonly tone: Tone }

const segments: readonly Segment[] = [
  { status: '', tone: 'neutral' },
  { status: 'completed', tone: 'completed' },
  { status: 'in_analysis', tone: 'in_progress' },
  { status: 'flagged', tone: 'flagged' },
]

function share(count: number, total: number) {
  return total === 0 ? 0 : Math.round(count * 100 / total)
}

/** Four clickable status KPIs in one compact bordered strip. */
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
    <nav aria-label={t.kpiSummary} aria-busy={stats === null} className="sample-kpis">
      {segments.map(({ status, tone }) => {
        const view = views[status]
        return (
          <Link
            key={status || 'all'}
            to={sampleStatusUrl(criteria, status)}
            data-tone={tone}
            aria-current={selected === status ? 'page' : undefined}
            className="sample-kpi"
          >
            <span className="sample-kpi-label">{view.label}</span>
            <span className="sample-kpi-row">
              <span className="sample-kpi-value">{stats ? view.value : '—'}</span>
              {stats && <span className="sample-kpi-share">{view.pct}%</span>}
            </span>
          </Link>
        )
      })}
    </nav>
  )
}
