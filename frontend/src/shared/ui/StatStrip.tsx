import { useId, type ReactNode } from 'react'

export type Stat = { readonly label: string; readonly value: ReactNode }

/** KPI row with an optional footnote (e.g. "counts on this page"). Missing values render as an em dash while loading. */
export function StatStrip({ stats, note }: { stats: readonly Stat[]; note?: string }) {
  const noteId = useId()
  return (
    <div className="ws-stats">
      <dl aria-describedby={note ? noteId : undefined}>
        {stats.map(({ label, value }) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value ?? '—'}</dd>
          </div>
        ))}
      </dl>
      {note && <p id={noteId}>{note}</p>}
    </div>
  )
}
