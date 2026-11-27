import type { LucideIcon } from 'lucide-react'
import { twMerge as cn } from 'tailwind-merge'

type KPICard = { label: string; value: string; context: string; icon: LucideIcon; accent?: 'red' }

export default function KPICards({ cards, label }: { label: string; cards: readonly KPICard[] }) {
  return (
    <section aria-label={label} className="font-sans">
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3">
        {cards.map((card, idx) => {
          const hasRedAccent = card.accent === 'red'
          return (
            <div
              key={card.label}
              className={cn(
                "p-6 flex flex-col justify-between gap-4",
                // Mobile: single column, bottom border on all except last
                "border-b border-gfs-maroon/10 last:border-b-0",
                // Tablet (md): 2 columns
                "md:border-b-0",
                idx < 4 && "md:border-b md:border-gfs-maroon/10",
                idx % 2 === 0 && "md:border-r md:border-gfs-maroon/10",
                // Desktop (lg): 3 columns
                "lg:border-b-0",
                idx < 3 && "lg:border-b lg:border-gfs-maroon/10",
                idx % 3 !== 2 && "lg:border-r lg:border-gfs-maroon/10",
                idx % 3 === 2 && "lg:border-r-0",
                hasRedAccent && "bg-red-50/25 dark:bg-red-950/15"
              )}
            >
              {/* Header row: Label/Icon on Left, Value on Right */}
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className={cn(
                    "flex size-9 shrink-0 items-center justify-center rounded-xl",
                    hasRedAccent
                      ? "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300"
                      : "bg-gfs-maroon/10 text-gfs-maroon dark:bg-gfs-gold/15 dark:text-gfs-gold"
                  )}>
                    <card.icon className="size-4" />
                  </div>
                  <p className="text-xs font-bold text-gfs-text-muted uppercase tracking-wider">
                    {card.label}
                  </p>
                </div>
                <p className={cn(
                  "text-3xl font-extrabold tracking-tight shrink-0",
                  hasRedAccent
                    ? "text-red-700 dark:text-red-400"
                    : "text-gfs-maroon dark:text-gfs-gold"
                )}>
                  {card.value}
                </p>
              </div>

              {/* Context row */}
              <div className="flex items-center justify-between pt-1">
                <p className="text-xs text-gfs-text-muted font-medium">
                  {card.context}
                </p>
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}
