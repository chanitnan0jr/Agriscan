import { useEffect, useId, useLayoutEffect, useRef, useState, type FocusEvent, type FocusEventHandler, type KeyboardEvent, type KeyboardEventHandler } from 'react'
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react'
import { formatDate } from '../i18n/date'
import type { Locale } from '../i18n/locale'
import { useLocale } from '../i18n/locale'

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

/** Keeps digits only and inserts `/` after dd and mm; a deletion keeps only a slash the user left standing. */
function maskDate(raw: string, growing: boolean) {
  const digits = raw.replace(/\D/g, '').slice(0, 8)
  const text = [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)].filter(Boolean).join('/')
  const closesPart = digits.length === 2 || digits.length === 4
  return closesPart && (growing || raw.endsWith('/')) ? `${text}/` : text
}

const DAY_MS = 86_400_000
const GREGORIAN_LOCALE: Record<Locale, string> = { en: 'en-GB-u-ca-gregory', th: 'th-TH-u-ca-gregory' }
const CALENDAR_COPY = {
  en: { dialog: 'Choose date', previous: 'Previous month', next: 'Next month', weekdays: ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'] },
  th: { dialog: 'เลือกวันที่', previous: 'เดือนก่อนหน้า', next: 'เดือนถัดไป', weekdays: ['จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส', 'อา'] },
} as const satisfies Record<Locale, { dialog: string; previous: string; next: string; weekdays: readonly string[] }>

const DATE_FIELD_COPY = {
  en: { invalidDate: 'Enter a real date as dd/mm/yyyy.' },
  th: { invalidDate: 'กรอกวันที่จริงในรูปแบบ วว/ดด/ปปปป' },
} as const satisfies Record<Locale, { invalidDate: string }>

function formatters(locale: Locale) {
  const tag = GREGORIAN_LOCALE[locale]
  const month = new Intl.DateTimeFormat(tag, { timeZone: 'UTC', month: 'long', year: 'numeric' })
  const day = new Intl.DateTimeFormat(tag, { timeZone: 'UTC', dateStyle: 'full' })
  return { month, day }
}
const FORMATTERS: Record<Locale, ReturnType<typeof formatters>> = { en: formatters('en'), th: formatters('th') }

const isoOf = (ts: number) => new Date(ts).toISOString().slice(0, 10)
const tsOf = (iso: string) => Date.parse(`${iso}T00:00:00Z`)
const daysInMonth = (ts: number) => new Date(Date.UTC(new Date(ts).getUTCFullYear(), new Date(ts).getUTCMonth() + 1, 0)).getUTCDate()
const weekdayIndex = (ts: number) => (new Date(ts).getUTCDay() + 6) % 7

function addMonths(ts: number, months: number) {
  const date = new Date(ts)
  const first = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1)
  return first + (Math.min(date.getUTCDate(), daysInMonth(first)) - 1) * DAY_MS
}

/** Moves of the keyboard cursor, keyed by `KeyboardEvent.key`. */
const KEY_MOVES: Record<string, (ts: number) => number> = {
  ArrowLeft: (ts) => ts - DAY_MS,
  ArrowRight: (ts) => ts + DAY_MS,
  ArrowUp: (ts) => ts - 7 * DAY_MS,
  ArrowDown: (ts) => ts + 7 * DAY_MS,
  PageUp: (ts) => addMonths(ts, -1),
  PageDown: (ts) => addMonths(ts, 1),
  Home: (ts) => ts - weekdayIndex(ts) * DAY_MS,
  End: (ts) => ts + (6 - weekdayIndex(ts)) * DAY_MS,
}

/** Rows of 7 cells holding the day-of-month, or null padding, for the month containing `ts`. */
function monthWeeks(ts: number) {
  const first = ts - (new Date(ts).getUTCDate() - 1) * DAY_MS
  const cells: (number | null)[] = [...Array<null>(weekdayIndex(first)).fill(null), ...Array.from({ length: daysInMonth(ts) }, (_, index) => index + 1)]
  while (cells.length % 7 !== 0) cells.push(null)
  return Array.from({ length: cells.length / 7 }, (_, row) => cells.slice(row * 7, row * 7 + 7))
}

/** CSS `translate` that slides the popover sideways just enough to stay inside the viewport. */
function viewportShift({ left, right }: DOMRect) {
  const width = document.documentElement.clientWidth
  const margin = 8
  const overflow = right > width - margin ? width - margin - right : 0
  const shift = left + overflow < margin ? margin - left : overflow
  return shift === 0 ? '' : `${shift}px`
}

function CalendarPopover({ selected, onPick }: { selected: string; onPick: (iso: string) => void }) {
  const { locale } = useLocale()
  const copy = CALENDAR_COPY[locale]
  const format = FORMATTERS[locale]
  const dialog = useRef<HTMLDialogElement>(null)
  const grid = useRef<HTMLTableElement>(null)
  const focusGrid = useRef(true)
  const [today] = useState(() => formatDate(new Date().toISOString()).split('/').reverse().join('-'))
  const [cursor, setCursor] = useState(() => tsOf(selected === '' ? today : selected))

  useLayoutEffect(() => {
    const element = dialog.current
    element?.style.setProperty('translate', viewportShift(element.getBoundingClientRect()))
    return () => { element?.style.removeProperty('translate') }
  }, [])
  useEffect(() => {
    if (focusGrid.current) grid.current?.querySelector<HTMLElement>('button[tabindex="0"]')?.focus()
  }, [cursor])

  function step(months: number) {
    focusGrid.current = false
    setCursor(addMonths(cursor, months))
  }

  function onKeyDown(event: KeyboardEvent<HTMLTableElement>) {
    const move = KEY_MOVES[event.key]
    if (!move) return
    event.preventDefault()
    focusGrid.current = true
    setCursor(move(cursor))
  }

  const monthStart = cursor - (new Date(cursor).getUTCDate() - 1) * DAY_MS
  return (
    // Focusable, so that a press on a heading or a gap in it leaves the focus in the control.
    <dialog ref={dialog} open tabIndex={-1} aria-modal="false" aria-label={copy.dialog} className="ws-popover ws-calendar">
      <div className="ws-calendar-head">
        <button type="button" className="ws-calendar-nav" aria-label={copy.previous} onClick={() => step(-1)}>
          <ChevronLeft aria-hidden="true" className="size-4" />
        </button>
        <p className="ws-calendar-title" aria-live="polite">{format.month.format(cursor)}</p>
        <button type="button" className="ws-calendar-nav" aria-label={copy.next} onClick={() => step(1)}>
          <ChevronRight aria-hidden="true" className="size-4" />
        </button>
      </div>
      {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-element-to-interactive-role -- W3C APG date picker grid */}
      <table ref={grid} role="grid" className="ws-calendar-grid" aria-label={format.month.format(cursor)} onKeyDown={onKeyDown}>
        <thead>
          <tr>{copy.weekdays.map((name) => <th key={name} scope="col">{name}</th>)}</tr>
        </thead>
        <tbody>
          {monthWeeks(cursor).map((week) => (
            <tr key={week.find(Boolean)}>
              {week.map((day, column) => (
                <DayCell key={copy.weekdays[column]} ts={day === null ? null : monthStart + (day - 1) * DAY_MS} cursor={cursor}
                  selected={selected} today={today} label={format.day} onPick={onPick} />
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </dialog>
  )
}

function DayCell({ ts, cursor, selected, today, label, onPick }: {
  ts: number | null; cursor: number; selected: string; today: string; label: Intl.DateTimeFormat; onPick: (iso: string) => void
}) {
  // oxlint-disable-next-line jsx-a11y/no-redundant-roles -- explicit so assistive tech and testing tools see a grid cell
  if (ts === null) return <td role="gridcell" aria-hidden="true" />
  const iso = isoOf(ts)
  return (
    // oxlint-disable-next-line jsx-a11y/no-redundant-roles -- explicit so assistive tech and testing tools see a grid cell
    <td role="gridcell" aria-selected={iso === selected}>
      <button type="button" className="ws-calendar-day" tabIndex={ts === cursor ? 0 : -1} aria-label={label.format(ts)}
        aria-current={iso === today ? 'date' : undefined} onClick={() => onPick(iso)}>
        {new Date(ts).getUTCDate()}
      </button>
    </td>
  )
}

export function DateField({ label, name, value, calendarLabel, className, disabled, 'aria-invalid': ariaInvalid, 'aria-describedby': describedBy, onChange, onBlur, onKeyDown }: {
  label: string
  name: string
  /** ISO `YYYY-MM-DD` or `''`. */
  value: string
  calendarLabel: string
  className?: string
  disabled?: boolean
  /** `true`: the caller shows its own message. `false`: it decides when to. Left out: the field itself says that a text is no date. */
  'aria-invalid'?: boolean | undefined
  'aria-describedby'?: string | undefined
  onChange: (iso: string) => void
  /** Fires when focus leaves the text field or the calendar button (blur bubbles from both). */
  onBlur?: FocusEventHandler<HTMLElement>
  onKeyDown?: KeyboardEventHandler<HTMLInputElement>
}) {
  const { locale } = useLocale()
  const id = useId()
  const errorId = `${id}-error`
  const textRef = useRef<HTMLInputElement>(null)
  const groupRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  // `left`: the text was no date when the focus went elsewhere. Not before, or the message would come while someone types.
  const [state, setState] = useState({ text: isoToDisplay(value), seen: value, left: false })
  let { text } = state
  if (state.seen !== value) {
    text = value === displayToIso(text) ? text : isoToDisplay(value)
    setState({ text, seen: value, left: false })
  }
  const invalid = text !== '' && displayToIso(text) === null
  const showError = state.left && ariaInvalid === undefined

  useLayoutEffect(() => { textRef.current?.setCustomValidity(invalid ? PLACEHOLDER : '') }, [invalid])

  function type(raw: string) {
    const next = maskDate(raw, raw.length > text.length)
    const iso = displayToIso(next)
    setState({ text: next, seen: value, left: state.left && next !== '' && iso === null })
    if (iso !== null && iso !== value) onChange(iso)
    else if (next === '' && value !== '') onChange('')
  }

  useEffect(() => {
    if (!open) return
    function outside(event: PointerEvent) {
      const group = groupRef.current
      if (!(event.target instanceof Node) || group?.contains(event.target)) return
      // React tells no one of a blur when it takes the focused day away: with the focus on the button, the press that follows does.
      if (group?.contains(document.activeElement)) buttonRef.current?.focus()
      setOpen(false)
    }
    function escape(event: globalThis.KeyboardEvent) {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      buttonRef.current?.focus()
      setOpen(false)
    }
    document.addEventListener('pointerdown', outside, true) // before a pop-up around the field closes: nothing in it can take the focus then
    document.addEventListener('keydown', escape, true) // close the calendar before an enclosing disclosure handles Escape
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('keydown', escape, true)
    }
  }, [open])

  function leave(event: FocusEvent<HTMLDivElement>) {
    if (!event.currentTarget.contains(event.relatedTarget)) {
      if (event.relatedTarget) setOpen(false)
      setState((current) => ({ ...current, left: invalid }))
    }
    onBlur?.(event)
  }

  function pick(iso: string) {
    // The chosen day can be the one applied already: then `value` stays, and only this replaces a wrong text.
    setState({ text: isoToDisplay(iso), seen: value, left: false })
    onChange(iso)
    setOpen(false)
    buttonRef.current?.focus()
  }

  return (
    <div className={className}>
      <label htmlFor={id}>{label}</label>
      <div ref={groupRef} className="ws-date" onBlur={leave}>
        <input ref={textRef} id={id} className="ws-field" type="text" name={name} value={text} inputMode="numeric"
          placeholder={PLACEHOLDER} autoComplete="off" maxLength={10} disabled={disabled}
          aria-invalid={showError || ariaInvalid} aria-describedby={showError ? `${describedBy ?? ''} ${errorId}`.trim() : describedBy}
          onChange={(event) => type(event.currentTarget.value)} onKeyDown={onKeyDown} />
        <button ref={buttonRef} type="button" className="ws-date-button" aria-haspopup="dialog"
          aria-expanded={open} disabled={disabled} onClick={() => setOpen(!open)}>
          <Calendar aria-hidden="true" className="size-4" />
          <span className="sr-only">{calendarLabel} {label}</span>
        </button>
        {open && <CalendarPopover selected={value} onPick={pick} />}
      </div>
      {showError && <p id={errorId} role="alert" className="ws-form-error">{DATE_FIELD_COPY[locale].invalidDate}</p>}
    </div>
  )
}
