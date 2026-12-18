import type { ReactNode } from 'react'

/** Horizontally scrollable, keyboard-focusable frame for a table. */
export function PublicTableScroll({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return (
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Keyboard users can scroll wide tables.
    <section className="ws-table-scroll" tabIndex={0} aria-label={label}>
      <table className={className ? `ws-table ${className}` : 'ws-table'}>
        <caption className="sr-only">{label}</caption>
        {children}
      </table>
    </section>
  )
}
