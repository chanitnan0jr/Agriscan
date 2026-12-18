import { useId, useLayoutEffect, useRef, useState, type FocusEventHandler, type KeyboardEventHandler, type ReactNode } from 'react'
import { Calendar } from 'lucide-react'
import { formatDate } from '../i18n/date'

const PLACEHOLDER = 'dd/mm/yyyy'
const DISPLAY_DATE = /^(\d{2})\/(\d{2})\/(\d{4})$/

function isRealDate(year: number, month: number, day: number) {
  if (year < 1000 || month < 1 || month > 12 || day < 1) return false
  return day <= new Date(Date.UTC(year, month, 0)).getUTCDate()
}

function isoToDisplay(iso: string) {
  return iso === '' ? '' : formatDate(iso)
}

/** Returns the ISO date for a complete, real dd/mm/yyyy text, or null. */
function displayToIso(text: string) {
  const match = DISPLAY_DATE.exec(text)
  if (!match) return null
  const [, day = '', month = '', year = ''] = match
  return isRealDate(Number(year), Number(month), Number(day)) ? `${year}-${month}-${day}` : null
}

/** Keeps digits only and inserts `/` after dd and mm; a deletion never re-appends a trailing slash. */
function maskDate(raw: string, growing: boolean) {
  const digits = raw.replace(/\D/g, '').slice(0, 8)
  const text = [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)].filter(Boolean).join('/')
  const closesPart = digits.length === 2 || digits.length === 4
  return growing && closesPart ? `${text}/` : text
}

export function DateField({ label, name, value, calendarLabel, className, disabled, 'aria-invalid': ariaInvalid, 'aria-describedby': describedBy, onChange, onBlur, onKeyDown }: {
  label: ReactNode
  name: string
  /** ISO `YYYY-MM-DD` or `''`. */
  value: string
  calendarLabel: string
  className?: string
  disabled?: boolean
  'aria-invalid'?: boolean
  'aria-describedby'?: string | undefined
  onChange: (iso: string) => void
  /** Fires when focus leaves the text field or the calendar button (blur bubbles from both). */
  onBlur?: FocusEventHandler<HTMLElement>
  onKeyDown?: KeyboardEventHandler<HTMLInputElement>
}) {
  const id = useId()
  const textRef = useRef<HTMLInputElement>(null)
  const pickerRef = useRef<HTMLInputElement>(null)
  const [state, setState] = useState({ text: isoToDisplay(value), seen: value })
  let { text } = state
  if (state.seen !== value) {
    text = value === displayToIso(text) ? text : isoToDisplay(value)
    setState({ text, seen: value })
  }
  const invalid = text !== '' && displayToIso(text) === null

  useLayoutEffect(() => { textRef.current?.setCustomValidity(invalid ? PLACEHOLDER : '') }, [invalid])

  function type(raw: string) {
    const next = maskDate(raw, raw.length > text.length)
    setState({ text: next, seen: value })
    const iso = displayToIso(next)
    if (iso !== null && iso !== value) onChange(iso)
    else if (next === '' && value !== '') onChange('')
  }

  function openPicker() {
    try {
      pickerRef.current?.showPicker()
    } catch {
      textRef.current?.focus()
    }
  }

  return (
    <div className={className}>
      <label htmlFor={id}>{label}</label>
      <div className="ws-date" onBlur={onBlur}>
        <input ref={textRef} id={id} className="ws-field" type="text" name={name} value={text} inputMode="numeric"
          placeholder={PLACEHOLDER} autoComplete="off" maxLength={10} disabled={disabled}
          aria-invalid={ariaInvalid} aria-describedby={describedBy}
          onChange={(event) => type(event.currentTarget.value)} onKeyDown={onKeyDown} />
        <button type="button" className="ws-date-button" aria-label={calendarLabel} disabled={disabled} onClick={openPicker}>
          <Calendar aria-hidden="true" className="size-4" />
        </button>
        <input ref={pickerRef} type="date" className="ws-date-native" tabIndex={-1} aria-hidden="true"
          value={value} disabled={disabled} onChange={(event) => onChange(event.currentTarget.value)} />
      </div>
    </div>
  )
}
