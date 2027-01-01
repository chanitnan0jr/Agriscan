import { useRef } from 'react'
import { Disclosure } from './Disclosure'
import './MultiChoice.css'

function closePopover(from: HTMLElement) {
  const details = from.closest('details') as HTMLDetailsElement
  details.querySelector('summary')?.focus()
  details.removeAttribute('open')
}

/** One choice out of a short list: arrow keys apply with the popover open; a pointer pick, Enter or Escape closes it and focuses the trigger. */
export function SingleChoice({ name, label, triggerLabel, placeholder = label, allLabel, value, options, labels, triggerClassName = '', onChange }: {
  name: string
  label: string
  /** Start of the trigger's accessible name; the choice follows. */
  triggerLabel: string
  /** Trigger text while nothing is chosen. */
  placeholder?: string
  allLabel: string
  /** Empty while nothing is chosen. */
  value: string
  options: readonly string[]
  /** Words for values in the trigger and the list; values themselves stay raw. */
  labels?: Readonly<Record<string, string>>
  triggerClassName?: string
  onChange: (value: string) => void
}) {
  const textOf = (item: string) => labels?.[item] ?? item
  // The name holds the text that the trigger shows (WCAG 2.5.3).
  const unchosenName = triggerLabel.includes(placeholder) ? triggerLabel : `${triggerLabel}: ${placeholder}`
  const choices = value && !options.includes(value) ? [value, ...options] : options
  // Arrow keys and Space send a click too, but no pointerdown before it: only a pick with the pointer closes the popover.
  const pointer = useRef(false)
  return (
    <Disclosure label={value ? `${triggerLabel}: ${textOf(value)}` : unchosenName} className="ws-single-choice" triggerClassName={triggerClassName}
      icon={<><span className="ws-choice-value">{value ? textOf(value) : placeholder}</span><span aria-hidden="true" className="ws-chevron" /></>}>
      <fieldset className="ws-choice-list">
        <legend className="sr-only">{label}</legend>
        {['', ...choices].map((item) => (
          <label key={item} onPointerDown={() => { pointer.current = true }}>
            <input type="radio" name={name} value={item} checked={value === item} onChange={() => onChange(item)}
              onKeyDown={(event) => {
                pointer.current = false
                if (event.key !== 'Enter') return
                event.preventDefault()
                closePopover(event.currentTarget)
              }}
              onClick={(event) => {
                if (pointer.current) closePopover(event.currentTarget)
                pointer.current = false
              }} />
            {item ? textOf(item) : allLabel}
          </label>
        ))}
      </fieldset>
    </Disclosure>
  )
}
