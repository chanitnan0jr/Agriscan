import { render, screen } from '@testing-library/react'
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
})
