import { render, screen, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import { FormField } from './FormField'

it('labels the control and describes it with the hint and the error', () => {
  render(
    <FormField label="Name" requiredLabel="required" required hint="As printed" error="This field is required." className="wide">
      {(props) => <input {...props} />}
    </FormField>,
  )
  const input = screen.getByRole('textbox', { name: /^Name\s*\(required\)$/ })
  expect(input).toHaveAttribute('aria-invalid', 'true')
  expect(input).toHaveAttribute('aria-required', 'true')
  expect(input).toHaveAccessibleDescription('As printed This field is required.')
  expect(screen.getByText('*')).toHaveAttribute('aria-hidden', 'true')
  expect(input.parentElement).toHaveClass('ws-form-field', 'wide')
})

it('adds no state or description to an optional, valid field', () => {
  render(<FormField label="Note" requiredLabel="required">{(props) => <input {...props} />}</FormField>)
  const input = screen.getByRole('textbox', { name: 'Note' })
  expect(input).not.toHaveAttribute('aria-invalid')
  expect(input).not.toHaveAttribute('aria-required')
  expect(input).not.toHaveAttribute('aria-describedby')
  expect(input.parentElement).toHaveAttribute('class', 'ws-form-field')
  expect(input.parentElement?.firstElementChild?.tagName).toBe('LABEL')
})

it('keeps the label unwrapped and the markup unchanged when no aside is given', () => {
  render(<FormField label="Province" requiredLabel="required" required aside={undefined}>{(props) => <select {...props} />}</FormField>)
  const select = screen.getByLabelText(/^Province/)
  const label = screen.getByText('Province')
  expect(label.tagName).toBe('LABEL')
  expect(label.parentElement).toBe(select.parentElement)
  expect(label.parentElement?.firstElementChild).toBe(label)
  expect(label.parentElement).toHaveClass('ws-form-field')
})

it('puts aside on the label row outside the label so it never enters the control name', () => {
  render(
    <FormField label="Province" requiredLabel="required" required aside={<output className="ws-badge">Region: Central</output>}>
      {(props) => <select {...props}><option value="BKK">Bangkok</option></select>}
    </FormField>,
  )
  const select = screen.getByLabelText(/^Province/)
  expect(select).toHaveAccessibleName(/^Province\s*\(required\)$/)
  expect(select).not.toHaveAttribute('aria-describedby')
  const label = screen.getByText('Province')
  const row = label.parentElement
  expect(row).toHaveClass('ws-form-label-row')
  expect(row?.parentElement).toBe(select.parentElement)
  expect(within(row ?? select).getByRole('status')).toHaveTextContent('Region: Central')
  expect(label).not.toHaveTextContent('Region')
  expect(label.contains(screen.getByRole('status'))).toBe(false)
})
