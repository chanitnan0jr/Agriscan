import { useState } from 'react'
import { Disclosure } from './Disclosure'
import './MultiChoice.css'

/** The API takes at most this many values per filter field. */
const maxChoices = 20
/** Longer lists get a search field. */
const searchFrom = 11

/** Checkboxes plus an All action; every tick applies at once and the popover stays open. */
export function MultiChoice({ name, label, triggerLabel, placeholder = label, allLabel, limitNote, searchLabel, noMatch, value, options, disabled = false, triggerClassName = '', onChange }: {
  name: string
  label: string
  /** Accessible name of the trigger. */
  triggerLabel: string
  /** Trigger text while nothing is chosen. */
  placeholder?: string
  allLabel: string
  limitNote: string
  searchLabel: string
  noMatch: string
  value: readonly string[]
  options: readonly string[]
  disabled?: boolean
  triggerClassName?: string
  /** Receives an update so the owner applies it to its latest value, not to the one last rendered. */
  onChange: (update: (current: readonly string[]) => string[]) => void
}) {
  const [search, setSearch] = useState('')
  const choices = [...value.filter((item) => !options.includes(item)), ...options]
  const wanted = choices.length < searchFrom ? '' : search.trim().toLowerCase()
  const shown = choices.filter((item) => item.toLowerCase().includes(wanted))
  const full = value.length >= maxChoices
  const toggle = (item: string, on: boolean) => onChange((current) => on ? [...current, item] : current.filter((chosen) => chosen !== item))
  const content = <>
    <span className="ws-choice-value">{value.length === 1 ? value[0] : value.length ? label : placeholder}</span>
    {value.length > 1 && <span className="ws-choice-count">{value.length}</span>}
    <span aria-hidden="true" className="ws-chevron" />
  </>
  if (disabled) {
    return <button type="button" disabled aria-label={triggerLabel} className={`ws-control ${triggerClassName}`.trimEnd()}>{content}</button>
  }
  return (
    <Disclosure label={triggerLabel} className="ws-multi-choice" triggerClassName={triggerClassName} icon={content}>
      {choices.length >= searchFrom && <input type="search" className="ws-field ws-choice-search" aria-label={searchLabel} placeholder={searchLabel}
        value={search} onChange={(event) => setSearch(event.currentTarget.value)} />}
      <fieldset className="ws-choice-list">
        <legend className="sr-only">{label}</legend>
        <label>
          <input type="checkbox" checked={value.length === 0} onChange={() => onChange(() => [])} />
          {allLabel}
        </label>
        {shown.map((item) => {
          const checked = value.includes(item)
          return (
            <label key={item}>
              <input type="checkbox" name={name} value={item} checked={checked} disabled={full && !checked}
                onChange={(event) => toggle(item, event.currentTarget.checked)} />
              {item}
            </label>
          )
        })}
      </fieldset>
      {wanted && shown.length === 0 && <output className="ws-choice-limit">{noMatch}</output>}
      {full && <output className="ws-choice-limit">{limitNote}</output>}
    </Disclosure>
  )
}
