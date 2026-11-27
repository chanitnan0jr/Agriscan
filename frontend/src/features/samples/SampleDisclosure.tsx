import { useEffect, useRef, useState, type ReactNode } from 'react'

export function SampleDisclosure({ label, children, className = '', icon }: {
  label: string
  children: ReactNode
  className?: string
  icon?: ReactNode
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
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [open])

  return (
    <details ref={details} className={`samples-disclosure ${className}`} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary ref={trigger} className="samples-control" aria-label={label}>
        {icon ?? <>{label}<span aria-hidden="true" className="samples-chevron" /></>}
      </summary>
      <div className="samples-popover">{children}</div>
    </details>
  )
}
