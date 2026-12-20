import { useEffect, useId, useRef, type ReactNode } from 'react'

/**
 * Accessible modal confirmation (native <dialog>): labelled by its title, closed with Escape or Cancel,
 * focus starts on Cancel and returns to the opener. `open` is controlled; `pending` blocks every way out.
 */
export function ConfirmDialog({ open, title, description, confirmLabel, cancelLabel, pending = false, error, onConfirm, onCancel }: {
  open: boolean
  title: string
  description: ReactNode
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
    if (open) {
      dialog.current?.showModal()
      cancel.current?.focus()
    } else dialog.current?.close()
  }, [open])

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
    >
      <h2 id={titleId} className="ws-section-title">{title}</h2>
      <p id={descriptionId} className="ws-section-note">{description}</p>
      {error && <p role="alert" className="ws-alert ws-alert-title">{error}</p>}
      <div className="ws-dialog-actions">
        <button ref={cancel} type="button" className="ws-control" disabled={pending} onClick={onCancel}>{cancelLabel}</button>
        <button type="button" className="ws-control ws-danger" disabled={pending} aria-busy={pending} onClick={onConfirm}>{confirmLabel}</button>
      </div>
    </dialog>
  )
}
