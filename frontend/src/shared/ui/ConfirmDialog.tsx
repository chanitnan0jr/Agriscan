import { useEffect, useId, useRef, type ReactNode } from 'react'

/**
 * Accessible modal confirmation (native <dialog>): labelled by its title, closed with Escape or Cancel,
 * focus starts on Cancel and returns to the opener. `open` is controlled; `pending` blocks every way out.
 */
export function ConfirmDialog({ open, tone = 'danger', title, description, children, confirmLabel, cancelLabel, pending = false, error, onConfirm, onCancel }: {
  open: boolean
  /** `danger` (default) for destructive actions, `primary` for a routine confirmation. */
  tone?: 'danger' | 'primary'
  title: string
  description: ReactNode
  /** More to read before deciding; not part of what a screen reader announces with the dialog. */
  children?: ReactNode
  confirmLabel: string
  cancelLabel: string
  pending?: boolean
  error?: ReactNode
  onConfirm: () => void
  onCancel: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  const titleId = useId()
  const descriptionId = useId()

  useEffect(() => {
    if (open) dialog.current?.showModal()
    else dialog.current?.close()
  }, [open])

  // Also after a failed attempt: disabling the pressed button while pending dropped its focus.
  useEffect(() => {
    if (open && !pending) cancel.current?.focus()
  }, [open, pending])

  return (
    <dialog
      ref={dialog}
      className="ws-dialog"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onCancel={(event) => {
        event.preventDefault()
        if (!pending) onCancel()
      }}
      onClose={(event) => {
        // Browsers may close on a repeated Escape although cancel was prevented: put the dialog back, then treat it as Cancel.
        if (!open || event.currentTarget.open) return
        event.currentTarget.showModal()
        if (!pending) onCancel()
      }}
    >
      <h2 id={titleId} className="ws-section-title">{title}</h2>
      <p id={descriptionId} className="ws-section-note">{description}</p>
      {children}
      {error && <p role="alert" className="ws-alert ws-alert-title">{error}</p>}
      <div className="ws-dialog-actions">
        <button ref={cancel} type="button" className="ws-control" disabled={pending} onClick={onCancel}>{cancelLabel}</button>
        <button type="button" className={tone === 'danger' ? 'ws-control ws-danger' : 'ws-control ws-primary'} disabled={pending} aria-busy={pending} onClick={onConfirm}>{confirmLabel}</button>
      </div>
    </dialog>
  )
}
