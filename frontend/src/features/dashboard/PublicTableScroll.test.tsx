import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { PublicTableScroll } from './PublicTableScroll'

it('wraps a captioned table in a focusable scroll region', () => {
  render(<PublicTableScroll label="Totals" className="extra"><tbody><tr><td>x</td></tr></tbody></PublicTableScroll>)
  const region = screen.getByRole('region', { name: 'Totals' })
  expect(region).toHaveAttribute('tabindex', '0')
  expect(screen.getByRole('table', { name: 'Totals' })).toHaveClass('ws-table', 'extra')
})

it('uses the plain table class without an extra class name', () => {
  render(<PublicTableScroll label="Plain"><tbody><tr><td>x</td></tr></tbody></PublicTableScroll>)
  expect(screen.getByRole('table', { name: 'Plain' }).className).toBe('ws-table')
})
