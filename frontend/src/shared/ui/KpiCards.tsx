import type { LucideIcon } from 'lucide-react'
import { Link } from 'react-router'

export type KpiCardTone = 'brand' | 'completed' | 'in_progress' | 'flagged' | 'success' | 'neutral' | 'info' | 'warning' | 'danger'

export type KpiCardItem = {
  readonly key: string
  readonly label: string
  readonly value: number | null
  readonly share?: string | null
  readonly to: string
  readonly tone: KpiCardTone
  readonly active: boolean
  readonly Icon: LucideIcon
}

/** Four (or N) clickable elevated summary cards shared across workspace list pages. */
export function KpiCards({ label, busy, items }: { label: string; busy: boolean; items: readonly KpiCardItem[] }) {
  return (
    <nav aria-label={label} aria-busy={busy} className="ws-kpis">
      {items.map(({ key, label: itemLabel, value, share, to, tone, active, Icon }) => (
        <Link
          key={key}
          to={to}
          data-tone={tone}
          aria-current={active ? 'page' : undefined}
          className="ws-kpi"
        >
          <span className="ws-kpi-head">
            <span className="ws-kpi-label">{itemLabel}</span>
            <span className="ws-kpi-icon" aria-hidden="true">
              <Icon className="size-4" />
            </span>
          </span>
          <span className="ws-kpi-body">
            <span className="ws-kpi-value">{value ?? '—'}</span>
            {share && <span className="ws-kpi-pct">{share}</span>}
          </span>
        </Link>
      ))}
    </nav>
  )
}

