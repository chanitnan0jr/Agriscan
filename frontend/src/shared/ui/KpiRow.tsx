export type KpiCard = {
  readonly key: string
  readonly label: string
  /** `null` while unknown: an em dash, with no caption or badge. */
  readonly value: number | null
  readonly caption: string
  readonly badge: string
  readonly tone: 'neutral' | 'completed' | 'in_progress' | 'flagged'
  /** SVG path data for the 24×24 icon before the label. */
  readonly icon: string
  /** Tints the card with its tone. */
  readonly highlight?: boolean | undefined
}

function Kpi({ card }: { card: KpiCard }) {
  const known = card.value !== null
  return (
    <div className="ws-kpi" data-tone={card.tone} data-highlight={card.highlight}>
      <dt>
        <span className="ws-kpi-icon">
          <svg viewBox="0 0 24 24" className="size-[1.125rem]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d={card.icon} />
          </svg>
        </span>
        {card.label}
      </dt>
      <dd className="ws-kpi-value">{card.value ?? '—'}</dd>
      <dd className="ws-kpi-meta">
        <span>{known ? card.caption : null}</span>
        {known ? <span className="ws-badge" data-tone={card.tone}>{card.badge}</span> : null}
      </dd>
    </div>
  )
}

/** Headline counts laid out as one bordered row of cards. */
export function KpiRow({ label, busy, cards }: { label: string; busy: boolean; cards: readonly KpiCard[] }) {
  return (
    <section aria-label={label} aria-busy={busy}>
      <dl className="ws-kpis">
        {cards.map((card) => <Kpi key={card.key} card={card} />)}
      </dl>
    </section>
  )
}
