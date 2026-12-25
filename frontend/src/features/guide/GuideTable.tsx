import type { ReactNode } from 'react'

/** A wide table that scrolls sideways: its caption is visible in the guide and sr-only in the API reference. */
export function GuideTable({ label, head, showCaption = false, children }: {
  label: string; head: readonly string[]; showCaption?: boolean; children: ReactNode
}) {
  return (
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex, jsx-a11y/prefer-tag-over-role -- Keyboard users scroll wide tables; a section here would add one landmark per table.
    <div className="ws-table-scroll guide-scroll" role="group" tabIndex={0} aria-label={label}>
      <table className="ws-table guide-table">
        <caption className={showCaption ? undefined : 'sr-only'}>{label}</caption>
        <thead>
          <tr>{head.map((cell) => <th key={cell} scope="col">{cell}</th>)}</tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  )
}
