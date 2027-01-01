import { useEffect, useRef, useState, type ReactNode, type ToggleEvent } from 'react'

export function Disclosure({ label, children, className = '', triggerClassName = '', icon, onOpenChange }: {
  label: string
  children: ReactNode
  className?: string
  triggerClassName?: string
  icon?: ReactNode
  onOpenChange?: (open: boolean) => void
}) {
  const details = useRef<HTMLDetailsElement>(null)
  const trigger = useRef<HTMLElement>(null)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (!open) return
    function outside(event: PointerEvent) {
      if (details.current && event.target instanceof Node && !details.current.contains(event.target)) details.current.open = false
    }
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape' && details.current?.open) {
        details.current.open = false
        trigger.current?.focus()
      }
    }
    function left(event: FocusEvent) {
      const root = details.current
      const next = event.relatedTarget
      if (!root?.open || !(event.target instanceof Node) || !root.contains(event.target)) return
      // A press on the text of a label moves the focus to what stands around the panel, <main> for one: that is not leaving it.
      if (!(next instanceof Node) || root.contains(next) || next.contains(root)) return
      root.open = false
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    document.addEventListener('focusout', left)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
      document.removeEventListener('focusout', left)
    }
  }, [open])

  function toggled(event: ToggleEvent<HTMLDetailsElement>) {
    setOpen(event.currentTarget.open)
    onOpenChange?.(event.currentTarget.open)
  }

  return (
    <details ref={details} className={`ws-disclosure ${className}`} onToggle={toggled}>
      <summary ref={trigger} className={`ws-control ${triggerClassName}`.trimEnd()} aria-label={label}>
        {icon ?? <>{label}<span aria-hidden="true" className="ws-chevron" /></>}
      </summary>
      <div className="ws-popover">{children}</div>
    </details>
  )
}
