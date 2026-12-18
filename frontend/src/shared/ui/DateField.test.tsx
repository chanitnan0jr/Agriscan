import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { DateField } from './DateField'

afterEach(() => vi.restoreAllMocks())

function Harness({ initial = '', onChange = vi.fn() }: { initial?: string; onChange?: (iso: string) => void }) {
  const [value, setValue] = useState(initial)
  return <>
    <DateField label="Start date" name="from" value={value} calendarLabel="Open calendar" onChange={(iso) => { onChange(iso); setValue(iso) }} />
    <button type="button" onClick={() => setValue('2027-01-02')}>External</button>
    <button type="button" onClick={() => setValue('')}>Reset</button>
  </>
}

const pickerOf = (view: HTMLElement) => view.querySelector<HTMLInputElement>('input[type="date"]') as HTMLInputElement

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
  expect(field).toHaveValue('12')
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

it('opens the native picker from the calendar button and applies a picked date', async () => {
  const onChange = vi.fn()
  const { container } = render(<Harness onChange={onChange} />)
  const picker = pickerOf(container)
  expect(picker).toHaveAttribute('tabindex', '-1')
  expect(picker).toHaveAttribute('aria-hidden', 'true')
  const show = vi.fn()
  picker.showPicker = show
  await userEvent.click(screen.getByRole('button', { name: 'Open calendar' }))
  expect(show).toHaveBeenCalledOnce()
  fireEvent.change(picker, { target: { value: '2026-07-04' } })
  expect(onChange).toHaveBeenCalledExactlyOnceWith('2026-07-04')
  expect(screen.getByLabelText('Start date')).toHaveValue('04/07/2026')
})

it.each([
  ['throws', () => { throw new DOMException('blocked', 'NotAllowedError') }],
  ['is missing', undefined],
])('focuses the text field when showPicker %s', async (_name, impl) => {
  const { container } = render(<Harness />)
  const picker = pickerOf(container) as HTMLInputElement & { showPicker?: () => void }
  picker.showPicker = impl as never
  await userEvent.click(screen.getByRole('button', { name: 'Open calendar' }))
  expect(screen.getByLabelText('Start date')).toHaveFocus()
})

it('passes name, aria and handlers through and disables both controls', () => {
  const onBlur = vi.fn()
  const onKeyDown = vi.fn()
  render(<DateField label="End date" name="to" value="" calendarLabel="Open calendar" aria-invalid aria-describedby="why"
    onChange={vi.fn()} onBlur={onBlur} onKeyDown={onKeyDown} />)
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
  render(<DateField label="End date" name="to" value="" calendarLabel="Open calendar" disabled onChange={vi.fn()} />)
  expect(screen.getByLabelText('End date')).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Open calendar' })).toBeDisabled()
})
