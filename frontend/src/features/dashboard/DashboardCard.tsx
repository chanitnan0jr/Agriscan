import type { ReactNode } from 'react'

/** Legacy-style section card: gold accent bar, maroon display title, subtitle and an optional right-hand slot. */
export function DashboardCard({ title, subtitle, actions, flush = false, children }: {
  title: string
  subtitle?: ReactNode
  actions?: ReactNode
  /** Drop the body padding when the content draws its own (for example a tile grid with inner borders). */
  flush?: boolean
  children: ReactNode
}) {
  return (
    <section aria-label={title} className="db-card">
      <header className="db-card-head">
        <div className="db-card-titles">
          <i aria-hidden="true" className="db-accent" />
          <div>
            <h2 className="db-card-title">{title}</h2>
            {subtitle && <p className="db-card-sub">{subtitle}</p>}
          </div>
        </div>
        {actions && <div className="db-card-actions">{actions}</div>}
      </header>
      <div className={flush ? undefined : 'db-card-body'}>{children}</div>
    </section>
  )
}
