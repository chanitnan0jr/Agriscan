import { FlaskConical, UserCheck, Users, UserX, type LucideIcon } from 'lucide-react'
import { useLocale } from '../../shared/i18n/locale'
import { KpiCards, type KpiCardTone } from '../../shared/ui/KpiCards'
import { usersCopy } from './usersCopy'
import { userKpiUrl, type UserKpiKey } from './usersCriteria'
import { useUserCounts } from './useUserCounts'

type Metric = {
  readonly key: UserKpiKey
  readonly tone: KpiCardTone
  readonly Icon: LucideIcon
}

const metrics: readonly Metric[] = [
  { key: 'total', tone: 'brand', Icon: Users },
  { key: 'active', tone: 'success', Icon: UserCheck },
  { key: 'inactive', tone: 'neutral', Icon: UserX },
  { key: 'researchers', tone: 'info', Icon: FlaskConical },
]

function formatShare(count: number, total: number): string {
  const pct = total === 0 ? 0 : (count * 100) / total
  return `${pct.toFixed(1)}%`
}

function activeCard(criteria: URLSearchParams): UserKpiKey | null {
  if (criteria.has('search')) return null
  const role = criteria.get('role')
  const status = criteria.get('status')
  if (!role && !status) return 'total'
  if (!role && (status === 'active' || status === 'inactive')) return status
  if (!status && role === 'researcher') return 'researchers'
  return null
}

/** Four clickable directory summary cards above the toolbar, independent of table filters. */
export function UsersKpis({ token, criteria }: { token: string; criteria: URLSearchParams }) {
  const { locale } = useLocale()
  const t = usersCopy[locale]
  const { counts, loading } = useUserCounts(token)
  const selected = activeCard(criteria)

  return (
    <KpiCards
      label={t.kpiSummary}
      busy={loading}
      items={metrics.map(({ key, tone, Icon }) => ({
        key,
        label: t.kpis[key],
        value: counts ? counts[key] : null,
        share: counts && key !== 'total' ? formatShare(counts[key], counts.total) : null,
        to: userKpiUrl(criteria, key),
        tone,
        active: selected === key,
        Icon,
      }))}
    />
  )
}
