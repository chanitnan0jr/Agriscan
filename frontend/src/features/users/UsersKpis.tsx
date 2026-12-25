import { fillTemplate, useLocale } from '../../shared/i18n/locale'
import { KpiRow, type KpiCard } from '../../shared/ui/KpiRow'
import { usersCopy } from './usersCopy'
import { useUserCounts, type UserCounts } from './useUserCounts'

type CardStyle = Pick<KpiCard, 'tone' | 'icon' | 'highlight'> & { readonly key: keyof UserCounts }

const person = 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z'

const cards: readonly CardStyle[] = [
  { key: 'total', tone: 'neutral', icon: `${person}M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75` },
  { key: 'active', tone: 'completed', icon: `${person}M16 11l2 2 4-4` },
  { key: 'inactive', tone: 'flagged', icon: `${person}M17 8l5 5m0-5-5 5` },
  { key: 'administrators', tone: 'in_progress', highlight: true, icon: 'M20 13c0 5-3.5 7.5-8 9-4.5-1.5-8-4-8-9V6c2.5 0 5.5-1.2 8-3 2.5 1.8 5.5 3 8 3v7Z' },
]

function share(count: number, total: number) {
  return total === 0 ? 0 : Math.round(count * 100 / total)
}

/** Four counts of the whole directory, whatever the filters below are. */
export function UsersKpis({ token }: { token: string }) {
  const { locale } = useLocale()
  const t = usersCopy[locale]
  const { counts, loading } = useUserCounts(token)
  const shown = cards.map(({ key, tone, icon, highlight }): KpiCard => {
    const { label, caption, badge } = t.kpis[key]
    const value = counts ? counts[key] : null
    const percent = counts ? share(counts[key], counts.total) : 0
    return { key, tone, icon, highlight, label, badge, value, caption: fillTemplate(caption, { p: String(percent) }) }
  })
  return <KpiRow label={t.kpiSummary} busy={loading} cards={shown} />
}
