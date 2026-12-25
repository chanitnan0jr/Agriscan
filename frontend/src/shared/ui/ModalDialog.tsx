import { useEffect, useId, useRef, type ReactNode } from 'react'
import { useModalDialog } from './useModalDialog'

/**
 * A task in a pop-up over its page: title, note, a close button, and content that scrolls inside. Mounted only while open; focus
 * starts on the title and returns to the opener. `onClose` hears the button and Escape, and the owner decides whether to unmount it.
 */
export function ModalDialog({ title, note, icon, closeLabel, wide = false, onClose, children }: {
  title: string
  note?: ReactNode
  /** SVG path data for the 24×24 icon before the title. */
  icon: string
  closeLabel: string
  wide?: boolean
  onClose: () => void
  children: ReactNode
}) {
  const dialog = useModalDialog(onClose)
  const heading = useRef<HTMLHeadingElement>(null)
  const id = useId()
  useEffect(() => heading.current?.focus(), [])
  return (
    <dialog {...dialog} className={wide ? 'ws-modal ws-modal-wide' : 'ws-modal'} aria-labelledby={`${id}-title`} aria-describedby={note ? `${id}-note` : undefined}>
      <header className="ws-modal-head">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={icon} /></svg>
        <h2 id={`${id}-title`} ref={heading} tabIndex={-1}>{title}</h2>
        <button type="button" className="ws-modal-close" aria-label={closeLabel} title={closeLabel} onClick={onClose}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
        </button>
        {note && <p id={`${id}-note`} className="ws-section-note">{note}</p>}
      </header>
      <div className="ws-modal-body">{children}</div>
    </dialog>
  )
}
