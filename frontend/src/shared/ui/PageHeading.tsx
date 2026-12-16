import type { ReactNode } from 'react'

/** Workspace page title row: h1 (+ inline meta such as data scope) and description on the left, page actions on the right. */
export function PageHeading({ title, meta, description, actions, className }: {
  title: string
  meta?: ReactNode
  description?: ReactNode
  actions?: ReactNode
  className?: string
}) {
  return (
    <header className={className ? `ws-page-heading ${className}` : 'ws-page-heading'}>
      <div>
        {meta ? <div className="ws-title-row"><h1>{title}</h1>{meta}</div> : <h1>{title}</h1>}
        {description && <p>{description}</p>}
      </div>
      {actions && <div className="ws-header-actions">{actions}</div>}
    </header>
  )
}
