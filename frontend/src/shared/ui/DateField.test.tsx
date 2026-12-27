import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode, useState, type ReactNode } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { LocaleContext, type Locale } from '../i18n/locale'
import { DateField } from './DateField'
import { Disclosure } from './Disclosure'

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

const inLocale = (locale: Locale, children: ReactNode) => <LocaleContext value={{ locale, setLocale: () => undefined }}>{children}</LocaleContext>

function Harness({ initial = '', onChange = vi.fn(), locale = 'en' }: { initial?: string; onChange?: (iso: string) => void; locale?: Locale }) {
  const [value, setValue] = useState(initial)
  return inLocale(locale, <>
    <DateField label="Start date" name="from" value={value} calendarLabel="Open calendar" onChange={(iso) => { onChange(iso); setValue(iso) }} />
    <button type="button" onClick={() => setValue('2027-01-02')}>External</button>
    <button type="button" onClick={() => setValue('')}>Reset</button>
  </>)
}

it('shows an ISO value as dd/mm/yyyy under the visible label', () => {
  render(<Harness initial="2026-05-09" />)
  const field = screen.getByLabelText('Start date')
  expect(field).toHaveValue('09/05/2026')
  expect(field).toHaveAttribute('inputmode', 'numeric')
  expect(field).toHaveAttribute('placeholder', 'dd/mm/yyyy')
  expect(field).toHaveAttribute('maxlength', '10')
  expect(field).toHaveAttribute('autocomplete', 'off')
})

it('masks typing, reports ISO only for a complete real date and clears with an empty string', async () => {
  const onChange = vi.fn()
  const user = userEvent.setup()
  render(<Harness onChange={onChange} />)
  const field = screen.getByLabelText<HTMLInputElement>('Start date')
  await user.type(field, '1a2b0c52026')
  expect(field).toHaveValue('12/05/2026')
  expect(onChange).toHaveBeenCalledExactlyOnceWith('2026-05-12')
  expect(field).toBeValid()
  await user.clear(field)
  expect(onChange).toHaveBeenLastCalledWith('')
  expect(field).toBeValid()
})

it('does not re-add a slash while deleting and keeps typed text invalid until complete', async () => {
  const onChange = vi.fn()
  const user = userEvent.setup()
  render(<Harness onChange={onChange} />)
  const field = screen.getByLabelText<HTMLInputElement>('Start date')
  await user.type(field, '1205')
  expect(field).toHaveValue('12/05/')
  expect(field).toBeInvalid()
  await user.type(field, '{Backspace}{Backspace}')
  expect(field).toHaveValue('12/0')
  await user.type(field, '{Backspace}')
  expect(field).toHaveValue('12/')
  await user.type(field, '{Backspace}')
  expect(field).toHaveValue('12')
  await user.type(field, '3')
  expect(field).toHaveValue('12/3')
  expect(onChange).not.toHaveBeenCalled()
})

it.each(['31/02/2026', '29/02/2027', '12/13/2026', '00/05/2026', '01/01/0999'])('rejects the impossible date %s', async (text) => {
  const onChange = vi.fn()
  render(<Harness onChange={onChange} />)
  const field = screen.getByLabelText('Start date')
  fireEvent.change(field, { target: { value: text } })
  expect(field).toHaveValue(text)
  expect(field).toBeInvalid()
  expect(onChange).not.toHaveBeenCalled()
})

it('accepts 29 February on a leap year', () => {
  const onChange = vi.fn()
  render(<Harness onChange={onChange} />)
  fireEvent.change(screen.getByLabelText('Start date'), { target: { value: '29/02/2028' } })
  expect(onChange).toHaveBeenCalledExactlyOnceWith('2028-02-29')
})

it('re-syncs from the value prop but keeps the draft of a typed date', async () => {
  const user = userEvent.setup()
  render(<Harness initial="2026-05-09" />)
  const field = screen.getByLabelText('Start date')
  await user.click(screen.getByRole('button', { name: 'External' }))
  expect(field).toHaveValue('02/01/2027')
  await user.click(screen.getByRole('button', { name: 'Reset' }))
  expect(field).toHaveValue('')
})

const open = async (user = userEvent.setup()) => {
  await user.click(screen.getByRole('button', { name: 'Open calendar Start date' }))
  return user
}
const day = (name: string | RegExp) => screen.getByRole('button', { name })
const focused = () => document.activeElement

it('opens an in-app calendar dialog on the selected date and closes it from the button', async () => {
  render(<Harness initial="2026-05-09" />)
  const button = screen.getByRole('button', { name: 'Open calendar Start date' })
  expect(button).toHaveAttribute('aria-expanded', 'false')
  expect(document.querySelector('input[type="date"]')).toBeNull()
  const user = await open()
  const dialog = screen.getByRole('dialog', { name: 'Choose date' })
  expect(dialog).toHaveAttribute('aria-modal', 'false')
  expect(button).toHaveAttribute('aria-expanded', 'true')
  expect(dialog).toHaveTextContent('May 2026')
  expect(focused()).toBe(day('Saturday, 9 May 2026'))
  expect(day('Saturday, 9 May 2026')).toHaveAttribute('tabindex', '0')
  expect(day('Sunday, 10 May 2026')).toHaveAttribute('tabindex', '-1')
  expect(screen.getByRole('gridcell', { selected: true })).toHaveTextContent('9')
  await user.click(button)
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

it('closes on Escape and returns focus to the calendar button', async () => {
  render(<Harness initial="2026-05-09" />)
  const user = await open()
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(focused()).toBe(screen.getByRole('button', { name: 'Open calendar Start date' }))
  await user.keyboard('{Escape}')
  expect(focused()).toBe(screen.getByRole('button', { name: 'Open calendar Start date' }))
})

it('closes the calendar and its enclosing date range on separate Escape presses', async () => {
  const user = userEvent.setup()
  const onBlur = vi.fn<(target: EventTarget, related: EventTarget | null) => void>()
  render(inLocale('en', <Disclosure label="Date range">
    <DateField label="From" name="from" value="2026-05-09" calendarLabel="Open calendar" onChange={vi.fn()}
      onBlur={(event) => onBlur(event.target, event.relatedTarget)} />
  </Disclosure>))
  const summary = screen.getByLabelText('Date range')
  const panel = summary.closest('details')
  await user.click(summary)
  expect(panel).toHaveAttribute('open')
  const button = screen.getByRole('button', { name: 'Open calendar From' })
  await user.click(button)
  const selectedDay = day('Saturday, 9 May 2026')
  expect(selectedDay).toHaveFocus()
  onBlur.mockClear()

  await user.keyboard('{Escape}')
  expect(panel).toHaveAttribute('open')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(button).toHaveAttribute('aria-expanded', 'false')
  expect(button).toHaveFocus()
  expect(onBlur).toHaveBeenCalledExactlyOnceWith(selectedDay, button)

  await user.keyboard('{Escape}')
  expect(panel).not.toHaveAttribute('open')
  expect(summary).toHaveFocus()
  expect(onBlur.mock.calls).toEqual([[selectedDay, button], [button, summary]])

  await user.click(summary)
  expect(panel).toHaveAttribute('open')
  expect(screen.getByRole('button', { name: 'Open calendar From' })).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

it.each(['inside', 'outside'])('closes the calendar when tabbing to a control %s the panel', async (placement) => {
  const user = userEvent.setup()
  const onBlur = vi.fn<(target: EventTarget, related: EventTarget | null) => void>()
  const onKeyDown = vi.fn<(key: string) => void>()
  const next = <button type="button" onKeyDown={(event) => onKeyDown(event.key)}>Next control</button>
  render(inLocale('en', <>
    <Disclosure label="Date range">
      <DateField label="From" name="from" value="2026-05-09" calendarLabel="Open calendar" onChange={vi.fn()}
        onBlur={(event) => onBlur(event.target, event.relatedTarget)} />
      {placement === 'inside' && next}
    </Disclosure>
    {placement === 'outside' && next}
  </>))
  const summary = screen.getByLabelText('Date range')
  const panel = summary.closest('details')
  await user.click(summary)
  await user.type(screen.getByRole('textbox', { name: 'From' }), '{Backspace}')
  const button = screen.getByRole('button', { name: 'Open calendar From' })
  await user.click(button)
  const selectedDay = day('Saturday, 9 May 2026')
  expect(selectedDay).toHaveFocus()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  onBlur.mockClear()

  const nextControl = screen.getByRole('button', { name: 'Next control' })
  await user.tab()
  expect(nextControl).toHaveFocus()
  if (placement === 'inside') expect(panel).toHaveAttribute('open')
  else expect(panel).not.toHaveAttribute('open')
  expect(button).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(onBlur).toHaveBeenCalledExactlyOnceWith(selectedDay, nextControl)
  expect(screen.getByRole('alert')).toHaveTextContent('Enter a real date as dd/mm/yyyy.')

  await user.keyboard('{Escape}')
  expect(onKeyDown.mock.calls).toContainEqual(['Escape'])
  expect(panel).not.toHaveAttribute('open')
  if (placement === 'inside') expect(summary).toHaveFocus()
  else expect(nextControl).toHaveFocus()
  expect(onBlur).toHaveBeenCalledExactlyOnceWith(selectedDay, nextControl)

  await user.click(summary)
  expect(panel).toHaveAttribute('open')
  expect(button).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

it('keeps only the second calendar open when opening it by keyboard', async () => {
  const user = userEvent.setup()
  render(inLocale('en', <Disclosure label="Date range">
    <DateField label="From" name="from" value="2026-05-09" calendarLabel="Open calendar" onChange={vi.fn()} />
    <DateField label="To" name="to" value="2026-06-12" calendarLabel="Open calendar" onChange={vi.fn()} />
  </Disclosure>))
  const summary = screen.getByLabelText('Date range')
  await user.click(summary)
  const from = screen.getByRole('button', { name: 'Open calendar From' })
  const to = screen.getByRole('button', { name: 'Open calendar To' })
  const toField = screen.getByRole('textbox', { name: 'To' })
  await user.tab()
  await user.tab()
  expect(from).toHaveFocus()
  await user.keyboard('{Enter}')
  expect(day('Saturday, 9 May 2026')).toHaveFocus()

  await user.tab()
  expect(toField).toHaveFocus()
  await user.tab()
  expect(to).toHaveFocus()
  await user.keyboard('{Enter}')
  expect(day('Friday, 12 June 2026')).toHaveFocus()
  expect(screen.getAllByRole('dialog')).toHaveLength(1)
  expect(from).toHaveAttribute('aria-expanded', 'false')
  expect(to).toHaveAttribute('aria-expanded', 'true')

  await user.keyboard('{Escape}')
  expect(to).toHaveFocus()
  expect(summary.closest('details')).toHaveAttribute('open')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

it('keeps the calendar open when focus leaves the window with no related target', async () => {
  const user = userEvent.setup()
  const onBlur = vi.fn<(target: EventTarget, related: EventTarget | null) => void>()
  render(inLocale('en', <DateField label="From" name="from" value="2026-05-09" calendarLabel="Open calendar" onChange={vi.fn()}
    onBlur={(event) => onBlur(event.target, event.relatedTarget)} />))
  const button = screen.getByRole('button', { name: 'Open calendar From' })
  await user.click(button)
  const selectedDay = day('Saturday, 9 May 2026')
  expect(selectedDay).toHaveFocus()
  onBlur.mockClear()

  fireEvent.focusOut(selectedDay, { relatedTarget: null })
  fireEvent.blur(window)
  expect(onBlur).toHaveBeenCalledExactlyOnceWith(selectedDay, null)
  expect(button).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByRole('dialog')).toBeVisible()

  await user.keyboard('{Escape}')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(button).toHaveFocus()
  expect(onBlur.mock.calls).toEqual([[selectedDay, null], [selectedDay, button]])
})

it('does not refocus the opener on an outside press after the calendar has lost focus', async () => {
  render(<Harness initial="2026-05-09" />)
  await open()
  const selectedDay = day('Saturday, 9 May 2026')
  expect(selectedDay).toHaveFocus()
  act(() => selectedDay.blur())
  expect(document.body).toHaveFocus()
  expect(screen.getByRole('dialog')).toBeVisible()

  fireEvent.pointerDown(document.body)
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(document.body).toHaveFocus()
})

it('closes on an outside click but stays open for a click inside', async () => {
  render(<Harness initial="2026-05-09" />)
  const user = await open()
  await user.click(screen.getByText('May 2026'))
  expect(screen.getByRole('dialog')).toBeInTheDocument()
  await user.click(screen.getByLabelText('Start date'))
  expect(screen.getByRole('dialog')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'External' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

it('picks a day: reports ISO, shows dd/mm/yyyy, closes and refocuses the button', async () => {
  const onChange = vi.fn()
  render(<Harness initial="2026-05-09" onChange={onChange} />)
  const user = await open()
  await user.click(day('Monday, 18 May 2026'))
  expect(onChange).toHaveBeenCalledExactlyOnceWith('2026-05-18')
  expect(screen.getByLabelText('Start date')).toHaveValue('18/05/2026')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(focused()).toBe(screen.getByRole('button', { name: 'Open calendar Start date' }))
})

it('navigates months with the header buttons without stealing focus and clamps the day', async () => {
  render(<Harness initial="2026-01-31" />)
  const user = await open()
  await user.click(screen.getByRole('button', { name: 'Next month' }))
  const dialog = screen.getByRole('dialog')
  expect(dialog).toHaveTextContent('February 2026')
  expect(day('Saturday, 28 February 2026')).toHaveAttribute('tabindex', '0')
  expect(focused()).toBe(screen.getByRole('button', { name: 'Next month' }))
  await user.click(screen.getByRole('button', { name: 'Previous month' }))
  await user.click(screen.getByRole('button', { name: 'Previous month' }))
  expect(dialog).toHaveTextContent('December 2025')
  expect(screen.queryAllByRole('gridcell', { selected: true })).toHaveLength(0)
})

it('marks today with aria-current and opens on today when empty', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-18T05:00:00Z'))
  render(<Harness />)
  await open(userEvent.setup({ advanceTimers: vi.advanceTimersByTime }))
  expect(screen.getByRole('dialog')).toHaveTextContent('December 2026')
  expect(day('Friday, 18 December 2026')).toHaveAttribute('aria-current', 'date')
  expect(day('Friday, 18 December 2026')).toHaveAttribute('tabindex', '0')
  expect(day('Thursday, 17 December 2026')).not.toHaveAttribute('aria-current')
  expect(screen.queryByRole('gridcell', { selected: true })).not.toBeInTheDocument()
})

it('uses the Bangkok calendar day for today near midnight UTC', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-31T20:00:00Z'))
  render(<Harness />)
  await open(userEvent.setup({ advanceTimers: vi.advanceTimersByTime }))
  expect(screen.getByRole('dialog')).toHaveTextContent('January 2027')
  expect(day('Friday, 1 January 2027')).toHaveAttribute('aria-current', 'date')
})

it.each([
  ['{ArrowRight}', '2026-05-10'],
  ['{ArrowLeft}', '2026-05-08'],
  ['{ArrowDown}', '2026-05-16'],
  ['{ArrowUp}', '2026-05-02'],
  ['{Home}', '2026-05-04'],
  ['{End}', '2026-05-10'],
  ['{PageDown}', '2026-06-09'],
  ['{PageUp}', '2026-04-09'],
])('moves the focused day with %s and picks it with Enter', async (keys, iso) => {
  const onChange = vi.fn()
  render(<Harness initial="2026-05-09" onChange={onChange} />)
  const user = await open()
  await user.keyboard(keys)
  expect(focused()).toHaveAttribute('tabindex', '0')
  await user.keyboard('{Enter}')
  expect(onChange).toHaveBeenCalledExactlyOnceWith(iso)
})

it('crosses month and year boundaries and handles leap years by keyboard', async () => {
  const onChange = vi.fn()
  render(<Harness initial="2028-02-29" onChange={onChange} />)
  const user = await open()
  await user.keyboard('{ArrowRight}')
  expect(screen.getByRole('dialog')).toHaveTextContent('March 2028')
  expect(focused()).toBe(day('Wednesday, 1 March 2028'))
  await user.keyboard('{ArrowLeft}')
  expect(focused()).toBe(day('Tuesday, 29 February 2028'))
  await user.keyboard('{PageDown}')
  expect(focused()).toBe(day('Wednesday, 29 March 2028'))
  await user.keyboard('{PageUp}{PageUp}{PageUp}')
  expect(screen.getByRole('dialog')).toHaveTextContent('December 2027')
  expect(focused()).toBe(day('Wednesday, 29 December 2027'))
  await user.keyboard('{ArrowDown}{ArrowDown}')
  expect(screen.getByRole('dialog')).toHaveTextContent('January 2028')
  await user.keyboard(' ')
  expect(onChange).toHaveBeenCalledExactlyOnceWith('2028-01-12')
})

it('clamps the day when paging into a shorter month, including non leap February', async () => {
  render(<Harness initial="2027-01-31" />)
  const user = await open()
  await user.keyboard('{PageDown}')
  expect(focused()).toBe(day('Sunday, 28 February 2027'))
})

it('ignores keys that do not move the calendar', async () => {
  render(<Harness initial="2026-05-09" />)
  const user = await open()
  await user.keyboard('x')
  expect(focused()).toBe(day('Saturday, 9 May 2026'))
})

it('shows English weekday headers Monday first and pads the month grid', async () => {
  render(<Harness initial="2026-05-09" />)
  await open()
  const headers = screen.getAllByRole('columnheader').map((cell) => cell.textContent)
  expect(headers).toEqual(['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'])
  expect(screen.getAllByRole('button', { name: /May 2026$/ })).toHaveLength(31)
  expect(screen.getByRole('button', { name: 'Friday, 1 May 2026' }).closest('tr')?.querySelectorAll('td')).toHaveLength(7)
})

it('shows Thai labels with the Gregorian year', async () => {
  render(<Harness initial="2026-05-09" locale="th" />)
  await userEvent.click(screen.getByRole('button', { name: 'Open calendar Start date' }))
  const dialog = screen.getByRole('dialog', { name: 'เลือกวันที่' })
  expect(dialog).toHaveTextContent('พฤษภาคม 2026')
  expect(dialog).not.toHaveTextContent('2569')
  expect(screen.getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual(['จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส', 'อา'])
  expect(screen.getByRole('button', { name: 'เดือนก่อนหน้า' })).toBeVisible()
  expect(screen.getByRole('button', { name: 'เดือนถัดไป' })).toBeVisible()
  expect(screen.getByRole('button', { name: /ที่ 9 พฤษภาคม ค.ศ. 2026/ })).toHaveAttribute('tabindex', '0')
})

it.each([
  ['right edge', { left: 250, right: 520 }, '-138px'],
  ['left edge', { left: -40, right: 230 }, '48px'],
  ['inside', { left: 20, right: 290 }, ''],
])('keeps the popover inside a 390px viewport at the %s', async (_name, rect, translate) => {
  vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(390)
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ ...rect, top: 0, bottom: 0, width: 270, height: 0, x: rect.left, y: 0, toJSON: () => ({}) })
  render(<Harness initial="2026-05-09" />)
  await open()
  expect(screen.getByRole('dialog').style.translate).toBe(translate)
})

it('measures the unshifted popover when effects run twice in StrictMode and clears the shift on close', async () => {
  vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(390)
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const left = 250 + (Number.parseFloat(this.style.translate) || 0)
    return { left, right: left + 270, top: 0, bottom: 0, width: 270, height: 0, x: left, y: 0, toJSON: () => ({}) }
  })
  render(<StrictMode><Harness initial="2026-05-09" /></StrictMode>)
  await open()
  const dialog = screen.getByRole('dialog')
  expect(dialog.style.translate).toBe('-138px')
  await userEvent.keyboard('{Escape}')
  expect(dialog.style.translate).toBe('')
})

it('keeps the typed date and text in sync after picking from the calendar', async () => {
  render(<Harness />)
  const user = userEvent.setup()
  await user.type(screen.getByLabelText('Start date'), '12052026')
  await open(user)
  expect(screen.getByRole('gridcell', { selected: true })).toHaveTextContent('12')
  await user.keyboard('{ArrowRight}{Enter}')
  expect(screen.getByLabelText('Start date')).toHaveValue('13/05/2026')
})

it('passes name, aria and handlers through and disables both controls', () => {
  const onBlur = vi.fn()
  const onKeyDown = vi.fn()
  render(inLocale('en', <DateField label="End date" name="to" value="" calendarLabel="Open calendar" aria-invalid aria-describedby="why"
    onChange={vi.fn()} onBlur={onBlur} onKeyDown={onKeyDown} />))
  const field = screen.getByLabelText('End date')
  expect(field).toHaveAttribute('name', 'to')
  expect(field).toHaveAttribute('aria-invalid', 'true')
  expect(field).toHaveAttribute('aria-describedby', 'why')
  fireEvent.keyDown(field, { key: 'Enter' })
  fireEvent.blur(field)
  fireEvent.blur(screen.getByRole('button', { name: 'Open calendar End date' }))
  expect(onKeyDown).toHaveBeenCalledOnce()
  expect(onBlur).toHaveBeenCalledTimes(2)
})

it('disables the text input and calendar button', () => {
  render(inLocale('en', <DateField label="End date" name="to" value="" calendarLabel="Open calendar" disabled onChange={vi.fn()} />))
  expect(screen.getByLabelText('End date')).toBeDisabled()
  const button = screen.getByRole('button', { name: 'Open calendar End date' })
  expect(button).toBeDisabled()
  fireEvent.click(button)
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

function BlurHarness({ ariaInvalid, describedBy, locale = 'en' }: {
  ariaInvalid?: boolean; describedBy?: string; locale?: Locale
}) {
  const [value, setValue] = useState('')
  return inLocale(locale, <div>
    {describedBy && <span id={describedBy}>Start hint</span>}
    <DateField label="From date" name="date_from" className="audit-filter" value={value} calendarLabel="Open calendar"
      {...(ariaInvalid === undefined ? {} : { 'aria-invalid': ariaInvalid })}
      {...(describedBy ? { 'aria-describedby': describedBy } : {})}
      onChange={(iso) => setValue(iso)} />
    <button type="button" onClick={() => setValue('2027-03-04')}>Set valid externally</button>
    <button type="button" onClick={() => setValue('')}>Clear externally</button>
  </div>)
}

it('says nothing while typing or on the calendar button, then shows one described alert after focus leaves', async () => {
  const user = userEvent.setup()
  render(<BlurHarness describedBy="date-hint" />)
  const field = screen.getByRole('textbox', { name: 'From date' })
  await user.click(field)
  await user.keyboard('31022026')
  expect(field).toHaveValue('31/02/2026')
  expect(field).not.toHaveAttribute('aria-invalid', 'true')
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()

  await user.tab()
  expect(screen.getByRole('button', { name: 'Open calendar From date' })).toHaveFocus()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()

  await user.tab()
  expect(screen.getByRole('button', { name: 'Set valid externally' })).toHaveFocus()
  expect(screen.getAllByRole('alert')).toHaveLength(1)
  expect(screen.getByRole('alert')).toHaveTextContent('Enter a real date as dd/mm/yyyy.')
  expect(screen.getAllByText('Enter a real date as dd/mm/yyyy.')).toHaveLength(1)
  expect(field).toHaveAttribute('aria-invalid', 'true')
  expect(field).toHaveAccessibleDescription('Start hint Enter a real date as dd/mm/yyyy.')
  expect(field.compareDocumentPosition(screen.getByRole('alert')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

it('clears the message on real or empty text and on external value changes, without needing a description prop', async () => {
  const user = userEvent.setup()
  render(<BlurHarness />)
  const field = screen.getByLabelText<HTMLInputElement>('From date')
  await user.click(field)
  await user.keyboard('120')
  expect(field).toHaveValue('12/0')
  await user.tab()
  await user.tab()
  expect(screen.getByRole('alert')).toHaveTextContent('Enter a real date as dd/mm/yyyy.')
  expect(field).toHaveAccessibleDescription('Enter a real date as dd/mm/yyyy.')

  await user.click(field)
  await user.clear(field)
  expect(field).toHaveValue('')
  expect(field).toHaveFocus()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(field).not.toHaveAttribute('aria-invalid', 'true')

  await user.keyboard('29022028')
  expect(field).toHaveValue('29/02/2028')
  expect(field).toHaveFocus()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()

  await user.clear(field)
  await user.keyboard('31022026')
  await user.tab()
  await user.tab()
  expect(screen.getByRole('alert')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Set valid externally' }))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(field).toHaveValue('04/03/2027')

  await user.click(field)
  await user.keyboard('{Backspace}')
  expect(field).toHaveValue('04/03/202')
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  await user.tab()
  await user.tab()
  expect(screen.getByRole('alert')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Clear externally' }))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(field).toHaveValue('')
})

it('announces the message in Thai and switches to English with the locale', async () => {
  const user = userEvent.setup()
  const view = render(<BlurHarness locale="th" />)
  const field = screen.getByLabelText('From date')
  await user.click(field)
  await user.keyboard('120')
  await user.tab()
  await user.tab()
  expect(screen.getByRole('alert')).toHaveTextContent('กรอกวันที่จริงในรูปแบบ วว/ดด/ปปปป')
  expect(field).toHaveAccessibleDescription('กรอกวันที่จริงในรูปแบบ วว/ดด/ปปปป')
  view.rerender(<BlurHarness locale="en" />)
  expect(screen.getByRole('alert')).toHaveTextContent('Enter a real date as dd/mm/yyyy.')
})

it.each([true, false])('shows no message of its own when the caller passes aria-invalid=%s', async (ariaInvalid) => {
  const user = userEvent.setup()
  render(<BlurHarness ariaInvalid={ariaInvalid} describedBy="date-hint" />)
  const field = screen.getByLabelText('From date')
  await user.click(field)
  await user.keyboard('120')
  await user.tab()
  await user.tab()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(screen.queryByText('Enter a real date as dd/mm/yyyy.')).not.toBeInTheDocument()
  expect(field).toHaveAttribute('aria-invalid', String(ariaInvalid))
  expect(field).toHaveAccessibleDescription('Start hint')
})

it('shows only the caller message when aria-invalid is true and leaves focus moves inside the control quiet', async () => {
  const user = userEvent.setup()
  render(inLocale('en', <>
    <DateField label="From date" name="date_from" value="" calendarLabel="Open calendar" aria-invalid aria-describedby="caller-msg"
      onChange={vi.fn()} />
    <p id="caller-msg" role="alert">Caller range error</p>
    <button type="button">Outside</button>
  </>))
  const field = screen.getByLabelText('From date')
  await user.click(field)
  await user.keyboard('120')
  await user.tab()
  await user.tab({ shift: true })
  expect(field).toHaveFocus()
  await user.tab()
  expect(screen.getByRole('button', { name: 'Open calendar From date' })).toHaveFocus()
  await user.tab()
  expect(screen.getByRole('button', { name: 'Outside' })).toHaveFocus()
  expect(screen.getAllByRole('alert')).toHaveLength(1)
  expect(screen.getByRole('alert')).toHaveTextContent('Caller range error')
  expect(field).toHaveAccessibleDescription('Caller range error')
})

it('clears the message when a day is chosen in the calendar after wrong text', async () => {
  const user = userEvent.setup()
  render(<BlurHarness />)
  const field = screen.getByLabelText<HTMLInputElement>('From date')
  await user.click(field)
  await user.keyboard('120')
  await user.tab()
  await user.tab()
  expect(screen.getByRole('alert')).toBeVisible()

  await user.click(screen.getByRole('button', { name: 'Open calendar From date' }))
  expect(screen.getByRole('dialog', { name: 'Choose date' })).toBeVisible()
  await user.keyboard('{Enter}')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(field.value).toMatch(/^\d{2}\/\d{2}\/\d{4}$/)
})

it('waits again with the message when the box was left empty or a wrong date was put right', async () => {
  const user = userEvent.setup()
  render(<BlurHarness />)
  const field = screen.getByLabelText('From date')
  const leave = async () => { await user.click(document.body) }
  await user.click(field)
  await leave()
  await user.type(field, '120')
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  await leave()
  expect(screen.getByRole('alert')).toBeVisible()

  await user.type(field, '52026')
  expect(field).toHaveValue('12/05/2026')
  await user.keyboard('{Backspace}')
  expect(field).toHaveValue('12/05/202')
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

it('keeps one message while the text is put right, until it is the applied date again', async () => {
  const user = userEvent.setup()
  render(inLocale('en', <DateField label="From date" name="date_from" value="2026-05-09" calendarLabel="Open calendar" onChange={vi.fn()} />))
  const field = screen.getByLabelText('From date')
  await user.type(field, '{Backspace}')
  await user.click(document.body)
  const message = screen.getByRole('alert')
  await user.type(field, '{Backspace}')
  expect(field).toHaveValue('09/05/20')
  expect(screen.getByRole('alert')).toBe(message)
  await user.type(field, '26')
  expect(field).toHaveValue('09/05/2026')
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

it('replaces a wrong text with the chosen day even when that day is the value already', async () => {
  const user = userEvent.setup()
  const onChange = vi.fn()
  render(inLocale('en', <DateField label="From date" name="date_from" value="2026-05-09" calendarLabel="Open calendar" onChange={onChange} />))
  const field = screen.getByLabelText('From date')
  await user.type(field, '{Backspace}')
  expect(field).toHaveValue('09/05/202')
  await user.click(document.body)
  expect(screen.getByRole('alert')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Open calendar From date' }))
  await user.click(screen.getByRole('button', { name: 'Saturday, 9 May 2026' }))
  expect(field).toHaveValue('09/05/2026')
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  await user.click(document.body)
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

it('stays quiet while someone presses beside the days of the open calendar', async () => {
  const user = userEvent.setup()
  render(<BlurHarness />)
  await user.type(screen.getByLabelText('From date'), '120')
  await user.click(screen.getByRole('button', { name: 'Open calendar From date' }))
  await user.click(screen.getByRole('columnheader', { name: 'Mo' }))
  expect(screen.getByRole('dialog', { name: 'Choose date' })).toHaveFocus()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  await user.click(document.body)
  expect(screen.getByRole('alert')).toBeVisible()
})

it('tells the caller that the control was left when a press beside it closes the calendar, and names the control that took the focus', async () => {
  const user = userEvent.setup()
  const onBlur = vi.fn()
  render(inLocale('en', <>
    <DateField label="From date" name="date_from" value="" calendarLabel="Open calendar" onChange={vi.fn()}
      onBlur={(event) => { if (!event.relatedTarget) onBlur() }} />
    <button type="button">Beside</button>
  </>))
  await user.click(screen.getByRole('button', { name: 'Open calendar From date' }))
  await user.click(document.body)
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(onBlur).toHaveBeenCalledOnce()

  await user.click(screen.getByRole('button', { name: 'Open calendar From date' }))
  act(() => screen.getByRole('button', { name: 'Beside' }).focus())
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Beside' })).toHaveFocus()
  expect(onBlur).toHaveBeenCalledOnce()
})

it('gives the focus back before a pop-up around it hears of the press beside', async () => {
  const user = userEvent.setup()
  let focused: Element | null = null
  const popup = () => { focused = document.activeElement }
  document.addEventListener('pointerdown', popup)
  render(<BlurHarness />)
  await user.click(screen.getByRole('button', { name: 'Open calendar From date' }))
  await user.click(document.body)
  document.removeEventListener('pointerdown', popup)
  expect(focused).toBe(screen.getByRole('button', { name: 'Open calendar From date' }))
})

it('includes both the calendar action and the field label in each button name', () => {
  render(inLocale('en', <>
    <DateField label="From date" name="date_from" value="" calendarLabel="Open calendar" onChange={vi.fn()} />
    <DateField label="Collected through" name="date_to" value="" calendarLabel="Open calendar" onChange={vi.fn()} />
  </>))
  expect(screen.getByRole('button', { name: 'Open calendar From date' })).toHaveAttribute('aria-haspopup', 'dialog')
  expect(screen.getByRole('button', { name: 'Open calendar Collected through' })).toHaveAttribute('aria-haspopup', 'dialog')
  expect(screen.getByText('Open calendar From date')).toHaveClass('sr-only')
  expect(screen.queryByRole('button', { name: 'Open calendar' })).not.toBeInTheDocument()
  expect(screen.getByRole('textbox', { name: 'From date' })).toHaveAttribute('name', 'date_from')
  expect(screen.getByRole('textbox', { name: 'Collected through' })).toHaveAttribute('name', 'date_to')
  expect(screen.getByLabelText('From date')).toBe(screen.getByRole('textbox', { name: 'From date' }))
  expect(screen.getByLabelText('Collected through')).toBe(screen.getByRole('textbox', { name: 'Collected through' }))
})

it('names the calendar button with the Thai action and Thai field label in Thai', () => {
  render(inLocale('th', <DateField label="วันที่เริ่ม" name="date_from" value="" calendarLabel="เปิดปฏิทิน" onChange={vi.fn()} />))
  expect(screen.getByRole('button', { name: 'เปิดปฏิทิน วันที่เริ่ม' })).toBeVisible()
  expect(screen.queryByRole('button', { name: 'เปิดปฏิทิน' })).not.toBeInTheDocument()
  expect(screen.getByRole('textbox', { name: 'วันที่เริ่ม' })).toBeVisible()
})
