import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode, useState, type ReactNode } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { LocaleContext, type Locale } from '../i18n/locale'
import { DateField } from './DateField'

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
  await user.click(screen.getByRole('button', { name: 'Open calendar' }))
  return user
}
const day = (name: string | RegExp) => screen.getByRole('button', { name })
const focused = () => document.activeElement

it('opens an in-app calendar dialog on the selected date and closes it from the button', async () => {
  render(<Harness initial="2026-05-09" />)
  const button = screen.getByRole('button', { name: 'Open calendar' })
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
  expect(focused()).toBe(screen.getByRole('button', { name: 'Open calendar' }))
  await user.keyboard('{Escape}')
  expect(focused()).toBe(screen.getByRole('button', { name: 'Open calendar' }))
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
  expect(focused()).toBe(screen.getByRole('button', { name: 'Open calendar' }))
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
  await userEvent.click(screen.getByRole('button', { name: 'Open calendar' }))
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
  fireEvent.blur(screen.getByRole('button', { name: 'Open calendar' }))
  expect(onKeyDown).toHaveBeenCalledOnce()
  expect(onBlur).toHaveBeenCalledTimes(2)
})

it('disables the text input and calendar button', () => {
  render(inLocale('en', <DateField label="End date" name="to" value="" calendarLabel="Open calendar" disabled onChange={vi.fn()} />))
  expect(screen.getByLabelText('End date')).toBeDisabled()
  const button = screen.getByRole('button', { name: 'Open calendar' })
  expect(button).toBeDisabled()
  fireEvent.click(button)
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})
