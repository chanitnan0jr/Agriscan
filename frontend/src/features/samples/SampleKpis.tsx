import { useLocale } from '../../shared/i18n/locale'
import { sampleCopy, statusCopy } from './copy'
import type { SampleStatusCounts } from './samplesApi'

export type SampleKpiStats = { readonly total: number; readonly counts: SampleStatusCounts }

type Tone = 'neutral' | 'completed' | 'in_progress' | 'flagged'
type CardKey = 'total' | 'completed' | 'queue' | 'flagged'

const cards: readonly { key: CardKey; tone: Tone; icon: string }[] = [
  { key: 'total', tone: 'neutral', icon: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z' },
  { key: 'completed', tone: 'completed', icon: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm-3.5-9 2.5 2.5 4.5-5' },
  { key: 'queue', tone: 'in_progress', icon: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-13v4l2.5 2' },
  { key: 'flagged', tone: 'flagged', icon: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-13v4.5m0 3.5h.01' },
]

function share(count: number, total: number) {
  return total === 0 ? 0 : Math.round(count * 100 / total)
}

function KpiCard({ card, stats }: { card: (typeof cards)[number]; stats: SampleKpiStats | null }) {
  const { locale } = useLocale()
  const t = sampleCopy[locale]
  const { counts, total } = stats ?? { counts: null, total: 0 }
  const view = {
    total: { label: t.kpiTotal, value: total, caption: t.kpiTotalCaption, badge: t.kpiTotalBadge },
    completed: { label: statusCopy[locale].completed, value: counts?.completed ?? 0, caption: t.kpiCompletedCaption, badge: t.kpiCompletedBadge },
    queue: { label: t.statInQueue, value: counts ? counts.pending + counts.in_progress : 0, caption: t.kpiQueueCaption, badge: t.kpiQueueBadge },
    flagged: { label: statusCopy[locale].flagged, value: counts?.flagged ?? 0, caption: t.kpiFlaggedCaption, badge: t.kpiFlaggedBadge },
  }[card.key]
  return (
    <div className="sample-kpi" data-tone={card.tone}>
      <dt>
        <span className="sample-kpi-icon">
          <svg viewBox="0 0 24 24" className="size-[1.125rem]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d={card.icon} />
          </svg>
        </span>
        {view.label}
      </dt>
      <dd className="sample-kpi-value">{stats ? view.value : '—'}</dd>
      <dd className="sample-kpi-meta">
        <span>{stats ? view.caption.replace('{p}', String(share(view.value, total))) : null}</span>
        {stats ? <span className="ws-badge" data-tone={card.tone}>{view.badge}</span> : null}
      </dd>
    </div>
  )
}

/** Four status KPIs for the whole filtered set, laid out as one bordered row of cards. */
export function SampleKpis({ stats }: { stats: SampleKpiStats | null }) {
  const { locale } = useLocale()
  return (
    <section aria-label={sampleCopy[locale].kpiSummary} aria-busy={stats === null}>
      <dl className="sample-kpis">
        {cards.map((card) => <KpiCard key={card.key} card={card} stats={stats} />)}
      </dl>
    </section>
  )
}
