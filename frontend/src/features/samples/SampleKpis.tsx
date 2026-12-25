import { useLocale } from '../../shared/i18n/locale'
import { KpiRow, type KpiCard } from '../../shared/ui/KpiRow'
import { sampleCopy, statusCopy } from './copy'
import type { SampleStatusCounts } from './samplesApi'

export type SampleKpiStats = { readonly total: number; readonly counts: SampleStatusCounts }

type CardKey = 'total' | 'completed' | 'queue' | 'flagged'

const cards: readonly (Pick<KpiCard, 'tone' | 'icon' | 'highlight'> & { key: CardKey })[] = [
  { key: 'total', tone: 'neutral', icon: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z' },
  { key: 'completed', tone: 'completed', icon: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm-3.5-9 2.5 2.5 4.5-5' },
  { key: 'queue', tone: 'in_progress', icon: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-13v4l2.5 2' },
  { key: 'flagged', tone: 'flagged', icon: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-13v4.5m0 3.5h.01', highlight: true },
]

function share(count: number, total: number) {
  return total === 0 ? 0 : Math.round(count * 100 / total)
}

/** Four status KPIs for the whole filtered set. */
export function SampleKpis({ stats }: { stats: SampleKpiStats | null }) {
  const { locale } = useLocale()
  const t = sampleCopy[locale]
  const { counts, total } = stats ?? { counts: null, total: 0 }
  const views = {
    total: { label: t.kpiTotal, value: total, caption: t.kpiTotalCaption, badge: t.kpiTotalBadge },
    completed: { label: statusCopy[locale].completed, value: counts?.completed ?? 0, caption: t.kpiCompletedCaption, badge: t.kpiCompletedBadge },
    queue: { label: t.statInQueue, value: counts ? counts.pending + counts.in_progress : 0, caption: t.kpiQueueCaption, badge: t.kpiQueueBadge },
    flagged: { label: statusCopy[locale].flagged, value: counts?.flagged ?? 0, caption: t.kpiFlaggedCaption, badge: t.kpiFlaggedBadge },
  }
  const shown = cards.map(({ key, tone, icon, highlight }): KpiCard => {
    const { label, value, caption, badge } = views[key]
    return { key, tone, icon, highlight, label, badge, value: stats ? value : null, caption: caption.replace('{p}', String(share(value, total))) }
  })
  return <KpiRow label={t.kpiSummary} busy={stats === null} cards={shown} />
}
